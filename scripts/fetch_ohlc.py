"""Daily NSE EOD OHLC static JSON generator for Chartink Backtest Analyzer.

Fetches active NSE equity symbols, pulls split-adjusted daily OHLC via a swappable
DataProvider (YahooDataProvider by default), supports incremental 7d updates with
automatic 5y re-fetch on stock splits, enforces a 90% valid-symbol safety gate,
and writes compact /data/ohlc/{SLUG}.json files + /data/manifest.json.
"""

from __future__ import annotations

import argparse
import csv
import io
import json
import logging
import math
import re
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import requests

# Allow running both as `python scripts/fetch_ohlc.py` and `import scripts.fetch_ohlc`
SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from providers.base import Candle, DataProvider, SymbolSeries  # noqa: E402
from providers.yahoo_provider import YahooDataProvider, round_nse_price  # noqa: E402

logger = logging.getLogger("fetch_ohlc")

NSE_EQUITY_CSV_URL = "https://archives.nseindia.com/content/equities/EQUITY_L.csv"
DEFAULT_ALIASES_PATH = REPO_ROOT / "src" / "data" / "nseAliases.json"
DEFAULT_SEED_PATH = SCRIPT_DIR / "nse_seed_symbols.json"
DEFAULT_OUTPUT_DIR = REPO_ROOT / "public" / "data"
SAFETY_GATE_MIN_RATIO = 0.90
LOOKBACK_YEARS = 5

IST_TZ = timezone(timedelta(hours=5, minutes=30))
_NON_SLUG_RE = re.compile(r"[^A-Z0-9_-]")
_VALID_SYMBOL_RE = re.compile(r"^[A-Z0-9&_-]+$")


def symbol_to_file_slug(symbol: str) -> str:
    """Deterministically convert canonical NSE symbol to static filename slug.

    Must stay 100% identical to TypeScript `symbolToFileSlug()` in src/engine/symbolNormalizer.ts:
      - '&' -> '_AND_'
      - Preserve [A-Z0-9_-]; replace any other character with '_'
    """
    normalized = symbol.strip().upper()
    if not normalized:
        return ""
    return _NON_SLUG_RE.sub("_", normalized.replace("&", "_AND_"))


def load_json_file(path: Path, default: Any) -> Any:
    if not path.exists():
        return default
    with path.open("r", encoding="utf-8") as fh:
        return json.load(fh)


def load_aliases(aliases_path: Path = DEFAULT_ALIASES_PATH) -> dict[str, str]:
    raw = load_json_file(aliases_path, {})
    return {
        str(k).strip().upper(): str(v).strip().upper()
        for k, v in raw.items()
        if str(k).strip() and str(v).strip()
    }


def load_seed_symbols(seed_path: Path = DEFAULT_SEED_PATH) -> list[str]:
    raw = load_json_file(seed_path, [])
    seen: set[str] = set()
    ordered: list[str] = []
    for item in raw:
        sym = str(item).strip().upper()
        if sym and sym not in seen:
            seen.add(sym)
            ordered.append(sym)
    return ordered


def fetch_nse_equity_symbols(timeout_seconds: float = 15.0) -> list[str]:
    """Fetch active NSE EQ-series symbols from NSE archives EQUITY_L.csv."""
    headers = {
        "User-Agent": (
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
            "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
        ),
        "Accept": "text/csv,text/plain,*/*",
    }
    resp = requests.get(NSE_EQUITY_CSV_URL, headers=headers, timeout=timeout_seconds)
    resp.raise_for_status()

    reader = csv.DictReader(io.StringIO(resp.text))
    if not reader.fieldnames:
        return []

    field_map = {name.strip().upper(): name for name in reader.fieldnames if name}
    symbol_col = field_map.get("SYMBOL")
    series_col = field_map.get("SERIES")
    if not symbol_col:
        return []

    symbols: list[str] = []
    seen: set[str] = set()
    for row in reader:
        sym = (row.get(symbol_col) or "").strip().upper()
        series = (row.get(series_col) or "EQ").strip().upper() if series_col else "EQ"
        if not sym or sym in seen:
            continue
        if series not in {"EQ", "BE", "BZ", "SM", "ST"}:
            continue
        if not _VALID_SYMBOL_RE.match(sym):
            continue
        seen.add(sym)
        symbols.append(sym)

    return symbols


def build_symbol_universe(
    aliases: dict[str, str],
    seed_symbols: list[str],
    explicit_symbols: list[str] | None = None,
    limit: int | None = None,
    use_live_nse_list: bool = True,
) -> list[str]:
    """Resolve the ordered list of canonical NSE symbols to fetch."""
    if explicit_symbols:
        seen: set[str] = set()
        result: list[str] = []
        for raw in explicit_symbols:
            sym = raw.strip().upper()
            if not sym:
                continue
            sym = aliases.get(sym, sym)
            if sym not in seen:
                seen.add(sym)
                result.append(sym)
        return result[:limit] if limit is not None else result

    live_symbols: list[str] = []
    if use_live_nse_list:
        try:
            live_symbols = fetch_nse_equity_symbols()
            logger.info("Loaded %d active symbols from NSE EQUITY_L.csv", len(live_symbols))
        except Exception as exc:
            logger.warning("Failed to fetch live NSE EQUITY_L.csv (%s); using seed list fallback", exc)

    # Prioritize curated seed symbols + canonical alias targets first so --limit N
    # always includes core/sample stocks (RELIANCE, M&M, ETERNAL, etc.).
    prioritized: list[str] = []
    seen_set: set[str] = set()

    for sym in [*seed_symbols, *aliases.values()]:
        clean = sym.strip().upper()
        if clean and clean not in seen_set:
            seen_set.add(clean)
            prioritized.append(clean)

    remaining = sorted(
        {s.strip().upper() for s in live_symbols if s.strip() and s.strip().upper() not in seen_set}
    )
    combined = prioritized + remaining

    if limit is not None:
        return combined[: max(0, limit)]

    return sorted(combined)


def sanitize_candles(candles: list[Candle]) -> list[Candle]:
    """Filter out malformed/non-positive bars, deduplicate by date, and sort ascending."""
    by_date: dict[str, Candle] = {}
    for bar in candles:
        if not isinstance(bar, (list, tuple)) or len(bar) < 5:
            continue
        date_str = str(bar[0]).strip()
        if len(date_str) != 10:
            continue
        try:
            o = float(bar[1])
            h = float(bar[2])
            l = float(bar[3])
            c = float(bar[4])
        except (TypeError, ValueError):
            continue
        if not (
            math.isfinite(o)
            and math.isfinite(h)
            and math.isfinite(l)
            and math.isfinite(c)
            and o > 0
            and h > 0
            and l > 0
            and c > 0
        ):
            continue
        by_date[date_str] = [
            date_str,
            round_nse_price(o),
            round_nse_price(h),
            round_nse_price(l),
            round_nse_price(c),
        ]

    return [by_date[d] for d in sorted(by_date.keys())]


def merge_candles(existing: list[Candle], incoming: list[Candle]) -> list[Candle]:
    """Merge existing historical candles with newly fetched incremental candles."""
    by_date: dict[str, Candle] = {}
    for bar in sanitize_candles(existing):
        by_date[str(bar[0])] = bar
    for bar in sanitize_candles(incoming):
        by_date[str(bar[0])] = bar
    return [by_date[d] for d in sorted(by_date.keys())]


def read_existing_ohlc(ohlc_path: Path) -> tuple[str, list[Candle]] | None:
    """Load an existing per-symbol OHLC JSON file if present and structurally valid."""
    if not ohlc_path.exists():
        return None
    try:
        with ohlc_path.open("r", encoding="utf-8") as fh:
            payload = json.load(fh)
        candles = sanitize_candles(payload.get("c", []))
        if not candles:
            return None
        provider_sym = str(payload.get("y") or f"{payload.get('s', '')}.NS")
        return provider_sym, candles
    except Exception as exc:
        logger.warning("Ignoring corrupt existing OHLC file %s: %s", ohlc_path, exc)
        return None


def write_json_compact(path: Path, data: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = path.with_suffix(path.suffix + ".tmp")
    with tmp_path.open("w", encoding="utf-8", newline="\n") as fh:
        json.dump(data, fh, separators=(",", ":"), ensure_ascii=False)
    tmp_path.replace(path)


def write_json_pretty(path: Path, data: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = path.with_suffix(path.suffix + ".tmp")
    with tmp_path.open("w", encoding="utf-8", newline="\n") as fh:
        json.dump(data, fh, indent=2, ensure_ascii=False)
        fh.write("\n")
    tmp_path.replace(path)


def run_pipeline(
    provider: DataProvider,
    symbols: list[str],
    output_dir: Path,
    aliases: dict[str, str],
    full_refresh: bool = False,
    min_valid_ratio: float = SAFETY_GATE_MIN_RATIO,
    now_utc: datetime | None = None,
) -> dict[str, Any]:
    """Execute the full or incremental EOD pipeline and emit manifest + OHLC JSONs.

    Raises:
        RuntimeError: When valid symbols drop below the safety gate threshold.
    """
    if not symbols:
        raise RuntimeError("No symbols provided to fetch_ohlc pipeline.")

    ohlc_dir = output_dir / "ohlc"
    ohlc_dir.mkdir(parents=True, exist_ok=True)

    existing_by_symbol: dict[str, tuple[str, list[Candle]]] = {}
    full_fetch_list: list[str] = []
    incremental_list: list[str] = []

    for sym in symbols:
        slug = symbol_to_file_slug(sym)
        existing = None if full_refresh else read_existing_ohlc(ohlc_dir / f"{slug}.json")
        if existing is None:
            full_fetch_list.append(sym)
        else:
            existing_by_symbol[sym] = existing
            incremental_list.append(sym)

    logger.info(
        "Pipeline plan: total=%d, full_5y=%d, incremental_7d=%d",
        len(symbols),
        len(full_fetch_list),
        len(incremental_list),
    )

    final_series: dict[str, SymbolSeries] = {}
    split_refetch_list: list[str] = []

    if incremental_list:
        inc_results = provider.fetch_batch(incremental_list, period="7d")
        for sym in incremental_list:
            existing_provider_sym, existing_candles = existing_by_symbol[sym]
            fetched = inc_results.get(sym)
            if fetched and fetched.has_split_event:
                logger.info(
                    "Detected split event on %s (%s); queuing full 5y re-fetch",
                    sym,
                    ", ".join(fetched.split_dates),
                )
                split_refetch_list.append(sym)
                continue

            incoming_candles = fetched.candles if fetched else []
            merged = merge_candles(existing_candles, incoming_candles)
            if merged:
                final_series[sym] = SymbolSeries(
                    symbol=sym,
                    provider_symbol=(fetched.provider_symbol if fetched else existing_provider_sym),
                    candles=merged,
                )

    combined_full_fetch = full_fetch_list + split_refetch_list
    if combined_full_fetch:
        full_results = provider.fetch_batch(combined_full_fetch, period=f"{LOOKBACK_YEARS}y")
        for sym in combined_full_fetch:
            fetched = full_results.get(sym)
            if not fetched:
                continue
            cleaned = sanitize_candles(fetched.candles)
            if cleaned:
                final_series[sym] = SymbolSeries(
                    symbol=sym,
                    provider_symbol=fetched.provider_symbol,
                    candles=cleaned,
                    has_split_event=fetched.has_split_event,
                    split_dates=fetched.split_dates,
                )

    # Safety Gate: abort BEFORE writing/overwriting manifest.json or OHLC files if coverage < 90%
    valid_count = len(final_series)
    min_required = math.ceil(len(symbols) * min_valid_ratio)
    if valid_count < min_required:
        raise RuntimeError(
            f"Safety gate failed: only {valid_count}/{len(symbols)} valid symbols "
            f"(minimum required: {min_required}, threshold: {min_valid_ratio:.0%}). "
            "Aborting without updating manifest.json."
        )

    # Persist per-symbol JSONs
    sorted_valid_symbols = sorted(final_series.keys())
    slug_overrides: dict[str, str] = {}
    last_trading_date = ""

    for sym in sorted_valid_symbols:
        series = final_series[sym]
        slug = symbol_to_file_slug(sym)
        if slug != sym:
            slug_overrides[sym] = slug

        latest_bar_date = str(series.candles[-1][0])
        if latest_bar_date > last_trading_date:
            last_trading_date = latest_bar_date

        payload = {
            "s": sym,
            "y": series.provider_symbol,
            "u": latest_bar_date,
            "c": series.candles,
        }
        write_json_compact(ohlc_dir / f"{slug}.json", payload)

    utc_now = now_utc or datetime.now(timezone.utc)
    ist_now = utc_now.astimezone(IST_TZ)

    manifest = {
        "schemaVersion": 1,
        "dataVersion": utc_now.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "updatedAtIst": ist_now.strftime("%Y-%m-%d %H:%M IST"),
        "lastTradingDate": last_trading_date,
        "lookbackYears": LOOKBACK_YEARS,
        "symbolCount": len(sorted_valid_symbols),
        "aliases": aliases,
        "slugOverrides": slug_overrides,
        "symbols": sorted_valid_symbols,
    }
    write_json_pretty(output_dir / "manifest.json", manifest)

    logger.info(
        "Wrote %d OHLC files and manifest.json (lastTradingDate=%s, splitRefetches=%d)",
        len(sorted_valid_symbols),
        last_trading_date,
        len(split_refetch_list),
    )

    return {
        "manifest": manifest,
        "requestedCount": len(symbols),
        "validCount": valid_count,
        "fullFetched": len(full_fetch_list),
        "incrementalFetched": len(incremental_list),
        "splitRefetched": len(split_refetch_list),
    }


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Generate daily split-adjusted NSE EOD static OHLC JSONs and manifest.json.",
    )
    parser.add_argument(
        "--limit",
        type=int,
        default=None,
        help="Limit number of symbols fetched (useful for local smoke testing).",
    )
    parser.add_argument(
        "--symbols",
        type=str,
        default=None,
        help="Comma-separated list of explicit NSE symbols to fetch (e.g. RELIANCE,M&M,ETERNAL).",
    )
    parser.add_argument(
        "--full",
        action="store_true",
        help="Force full 5-year re-fetch for all symbols (bypass incremental 7d merge).",
    )
    parser.add_argument(
        "--output-dir",
        type=Path,
        default=DEFAULT_OUTPUT_DIR,
        help="Output directory for manifest.json and ohlc/*.json (default: public/data).",
    )
    parser.add_argument(
        "--chunk-size",
        type=int,
        default=50,
        help="Number of tickers per yfinance batch download (default: 50).",
    )
    parser.add_argument(
        "--pause",
        type=float,
        default=1.5,
        help="Pause in seconds between batch chunks (default: 1.5).",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    )
    args = parse_args(argv)
    aliases = load_aliases()
    seed_symbols = load_seed_symbols()
    explicit_symbols = (
        [s.strip() for s in args.symbols.split(",") if s.strip()] if args.symbols else None
    )

    symbols = build_symbol_universe(
        aliases=aliases,
        seed_symbols=seed_symbols,
        explicit_symbols=explicit_symbols,
        limit=args.limit,
    )
    provider = YahooDataProvider(chunk_size=args.chunk_size, pause_seconds=args.pause)

    try:
        summary = run_pipeline(
            provider=provider,
            symbols=symbols,
            output_dir=args.output_dir,
            aliases=aliases,
            full_refresh=args.full,
        )
        logger.info(
            "Success: %d/%d valid symbols written to %s",
            summary["validCount"],
            summary["requestedCount"],
            args.output_dir,
        )
        return 0
    except Exception as exc:
        logger.error("EOD pipeline failed: %s", exc)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
