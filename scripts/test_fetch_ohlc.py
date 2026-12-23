"""Unit tests for the Phase 2 daily NSE EOD Python pipeline."""

from __future__ import annotations

import json
import math
import sys
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path

import pandas as pd

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

import fetch_ohlc  # noqa: E402
from providers.base import DataProvider, SymbolSeries  # noqa: E402
from providers.yahoo_provider import (  # noqa: E402
    extract_symbol_series_from_dataframe,
    round_nse_price,
)


class FakeProvider(DataProvider):
    """Deterministic in-memory provider recording every fetch_batch call."""

    def __init__(self, responses: dict[tuple[str, str], SymbolSeries]) -> None:
        self.responses = responses
        self.calls: list[tuple[list[str], str]] = []

    def fetch_batch(self, symbols: list[str], period: str) -> dict[str, SymbolSeries]:
        self.calls.append((list(symbols), period))
        result: dict[str, SymbolSeries] = {}
        for sym in symbols:
            if (sym, period) in self.responses:
                result[sym] = self.responses[(sym, period)]
            else:
                result[sym] = SymbolSeries(symbol=sym, provider_symbol=f"{sym}.NS", candles=[])
        return result


class TestSymbolSlugAndSanitization(unittest.TestCase):
    def test_symbol_to_file_slug_matches_typescript_rules(self) -> None:
        cases = {
            "RELIANCE": "RELIANCE",
            " reliance ": "RELIANCE",
            "M&M": "M_AND_M",
            "M&MFIN": "M_AND_MFIN",
            "J&KBANK": "J_AND_KBANK",
            "BAJAJ-AUTO": "BAJAJ-AUTO",
            "A&B.C": "A_AND_B_C",
            "": "",
        }
        for raw, expected in cases.items():
            self.assertEqual(fetch_ohlc.symbol_to_file_slug(raw), expected)

    def test_extract_dataframe_uses_split_adjusted_ohlc_never_adj_close_and_sanitizes(self) -> None:
        index = pd.DatetimeIndex(
            [
                pd.Timestamp("2025-07-03 18:30:00", tz="UTC"),  # 2025-07-04 00:00 IST
                pd.Timestamp("2025-07-06 18:30:00", tz="UTC"),  # 2025-07-07 00:00 IST (bad NaN)
                pd.Timestamp("2025-07-07 18:30:00", tz="UTC"),  # 2025-07-08 00:00 IST (bad zero)
                pd.Timestamp("2025-07-08 18:30:00", tz="UTC"),  # 2025-07-09 00:00 IST (split day)
            ]
        )
        df = pd.DataFrame(
            {
                "Open": [100.126, math.nan, 0.0, 5.12346],
                "High": [105.0, 102.0, 100.0, 5.5],
                "Low": [99.0, 98.0, -1.0, 4.9],
                "Close": [104.555, 100.0, 50.0, 5.25],
                "Adj Close": [80.0, 80.0, 80.0, 4.0],  # Must be completely ignored
                "Stock Splits": [0.0, 0.0, 0.0, 2.0],
            },
            index=index,
        )

        series = extract_symbol_series_from_dataframe("TEST", "TEST.NS", df)
        self.assertEqual(series.symbol, "TEST")
        self.assertEqual(series.provider_symbol, "TEST.NS")
        self.assertTrue(series.has_split_event)
        self.assertEqual(series.split_dates, ["2025-07-09"])
        self.assertEqual(len(series.candles), 2)
        self.assertEqual(series.candles[0], ["2025-07-04", 100.13, 105.0, 99.0, 104.56])
        self.assertEqual(series.candles[1], ["2025-07-09", 5.1235, 5.5, 4.9, 5.25])
        self.assertEqual(round_nse_price(123.456), 123.46)
        self.assertEqual(round_nse_price(3.14159), 3.1416)

    def test_sanitize_and_merge_candles(self) -> None:
        existing = [
            ["2021-01-01", 100.0, 105.0, 99.0, 102.0],
            ["2025-07-04", 200.0, 205.0, 198.0, 201.0],
        ]
        incoming = [
            ["2025-07-04", 200.0, 206.0, 198.0, 202.0],  # revised bar overwrites
            ["2025-07-07", 202.0, 210.0, 200.0, 208.0],  # new bar appended
            ["2025-07-08", 0.0, 210.0, 200.0, 208.0],  # invalid zero bar dropped
        ]
        merged = fetch_ohlc.merge_candles(existing, incoming)
        self.assertEqual(
            merged,
            [
                ["2021-01-01", 100.0, 105.0, 99.0, 102.0],
                ["2025-07-04", 200.0, 206.0, 198.0, 202.0],
                ["2025-07-07", 202.0, 210.0, 200.0, 208.0],
            ],
        )


class TestPipelineIncrementalSplitAndSafetyGate(unittest.TestCase):
    def test_incremental_merge_preserves_history_and_triggers_5y_refetch_on_split(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            out_dir = Path(tmp)
            ohlc_dir = out_dir / "ohlc"
            ohlc_dir.mkdir(parents=True, exist_ok=True)

            # Seed prior 5-year JSON files for RELIANCE and M&M
            fetch_ohlc.write_json_compact(
                ohlc_dir / "RELIANCE.json",
                {
                    "s": "RELIANCE",
                    "y": "RELIANCE.NS",
                    "u": "2025-07-04",
                    "c": [
                        ["2021-07-01", 1000.0, 1020.0, 990.0, 1010.0],
                        ["2025-07-04", 1500.0, 1520.0, 1495.0, 1515.0],
                    ],
                },
            )
            fetch_ohlc.write_json_compact(
                ohlc_dir / "M_AND_M.json",
                {
                    "s": "M&M",
                    "y": "M&M.NS",
                    "u": "2025-07-04",
                    "c": [
                        ["2021-07-01", 800.0, 810.0, 790.0, 805.0],
                        ["2025-07-04", 3100.0, 3150.0, 3080.0, 3120.0],
                    ],
                },
            )

            provider = FakeProvider(
                {
                    ("RELIANCE", "7d"): SymbolSeries(
                        symbol="RELIANCE",
                        provider_symbol="RELIANCE.NS",
                        candles=[["2025-07-07", 1518.0, 1535.0, 1510.0, 1530.0]],
                    ),
                    ("M&M", "7d"): SymbolSeries(
                        symbol="M&M",
                        provider_symbol="M&M.NS",
                        candles=[["2025-07-07", 1560.0, 1580.0, 1550.0, 1575.0]],
                        has_split_event=True,
                        split_dates=["2025-07-07"],
                    ),
                    ("M&M", "5y"): SymbolSeries(
                        symbol="M&M",
                        provider_symbol="M&M.NS",
                        candles=[
                            ["2021-07-01", 400.0, 405.0, 395.0, 402.5],
                            ["2025-07-04", 1550.0, 1575.0, 1540.0, 1560.0],
                            ["2025-07-07", 1560.0, 1580.0, 1550.0, 1575.0],
                        ],
                        has_split_event=True,
                        split_dates=["2025-07-07"],
                    ),
                }
            )

            fixed_now = datetime(2025, 7, 7, 11, 15, 0, tzinfo=timezone.utc)
            summary = fetch_ohlc.run_pipeline(
                provider=provider,
                symbols=["RELIANCE", "M&M"],
                output_dir=out_dir,
                aliases={"ZOMATO": "ETERNAL"},
                full_refresh=False,
                now_utc=fixed_now,
            )

            # Verify incremental 7d ran first, then automatic 5y re-fetch ONLY for M&M
            self.assertEqual(provider.calls, [(["RELIANCE", "M&M"], "7d"), (["M&M"], "5y")])
            self.assertEqual(summary["incrementalFetched"], 2)
            self.assertEqual(summary["splitRefetched"], 1)

            rel_data = json.loads((ohlc_dir / "RELIANCE.json").read_text(encoding="utf-8"))
            self.assertEqual(len(rel_data["c"]), 3)  # Old 2021 bar preserved + new 2025-07-07 bar
            self.assertEqual(rel_data["c"][0][0], "2021-07-01")
            self.assertEqual(rel_data["u"], "2025-07-07")

            mm_data = json.loads((ohlc_dir / "M_AND_M.json").read_text(encoding="utf-8"))
            self.assertEqual(mm_data["c"][0][1], 400.0)  # Replaced with split-adjusted 5y history

            manifest = json.loads((out_dir / "manifest.json").read_text(encoding="utf-8"))
            self.assertEqual(manifest["schemaVersion"], 1)
            self.assertEqual(manifest["lastTradingDate"], "2025-07-07")
            self.assertEqual(manifest["updatedAtIst"], "2025-07-07 16:45 IST")
            self.assertEqual(manifest["slugOverrides"], {"M&M": "M_AND_M"})
            self.assertEqual(manifest["symbols"], ["M&M", "RELIANCE"])

    def test_safety_gate_aborts_below_90_percent_and_preserves_existing_manifest(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            out_dir = Path(tmp)
            manifest_path = out_dir / "manifest.json"
            original_manifest = {"schemaVersion": 1, "lastTradingDate": "2025-07-04", "symbols": ["OLD"]}
            manifest_path.write_text(json.dumps(original_manifest), encoding="utf-8")

            symbols = [f"SYM{i}" for i in range(10)]
            # Only 8/10 valid -> 80% < 90% threshold
            responses = {
                (f"SYM{i}", "5y"): SymbolSeries(
                    symbol=f"SYM{i}",
                    provider_symbol=f"SYM{i}.NS",
                    candles=[["2025-07-07", 100.0, 105.0, 99.0, 103.0]],
                )
                for i in range(8)
            }
            provider = FakeProvider(responses)

            with self.assertRaises(RuntimeError) as ctx:
                fetch_ohlc.run_pipeline(
                    provider=provider,
                    symbols=symbols,
                    output_dir=out_dir,
                    aliases={},
                    full_refresh=True,
                )

            self.assertIn("Safety gate failed", str(ctx.exception))
            # Existing manifest must remain untouched
            self.assertEqual(json.loads(manifest_path.read_text(encoding="utf-8")), original_manifest)

            # Adding 9th valid symbol (9/10 = 90%) passes the gate
            responses[("SYM8", "5y")] = SymbolSeries(
                symbol="SYM8",
                provider_symbol="SYM8.NS",
                candles=[["2025-07-07", 100.0, 105.0, 99.0, 103.0]],
            )
            summary = fetch_ohlc.run_pipeline(
                provider=provider,
                symbols=symbols,
                output_dir=out_dir,
                aliases={},
                full_refresh=True,
            )
            self.assertEqual(summary["validCount"], 9)
            self.assertEqual(json.loads(manifest_path.read_text(encoding="utf-8"))["symbolCount"], 9)

    def test_build_symbol_universe_limit_prioritizes_seed_and_sample_symbols(self) -> None:
        aliases = fetch_ohlc.load_aliases()
        seeds = fetch_ohlc.load_seed_symbols()
        limited = fetch_ohlc.build_symbol_universe(
            aliases=aliases,
            seed_symbols=seeds,
            limit=25,
            use_live_nse_list=False,
        )
        self.assertEqual(len(limited), 25)
        for required in ("RELIANCE", "M&M", "ETERNAL", "BAJAJ-AUTO", "UNITDSPR", "TCS"):
            self.assertIn(required, limited)


if __name__ == "__main__":
    unittest.main()
