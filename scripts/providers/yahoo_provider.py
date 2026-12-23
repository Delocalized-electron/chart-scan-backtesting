"""Yahoo Finance (yfinance) DataProvider implementation for split-adjusted NSE OHLC."""

from __future__ import annotations

import logging
import math
import time
from typing import Any

import pandas as pd
import yfinance as yf

from .base import Candle, DataProvider, SymbolSeries

logger = logging.getLogger(__name__)

IST_TIMEZONE = "Asia/Kolkata"


def round_nse_price(value: float) -> float:
    """Round prices to 2 dp (NSE tick-safe), or 4 dp for tiny sub-₹10 penny stocks."""
    return round(value, 4) if value < 10.0 else round(value, 2)


def _is_valid_price(value: Any) -> bool:
    if value is None:
        return False
    try:
        num = float(value)
    except (TypeError, ValueError):
        return False
    return math.isfinite(num) and num > 0.0


def _timestamp_to_ist_iso(ts: Any) -> str | None:
    if ts is None or pd.isna(ts):
        return None
    stamp = pd.Timestamp(ts)
    if stamp.tzinfo is not None:
        stamp = stamp.tz_convert(IST_TIMEZONE)
    return stamp.strftime("%Y-%m-%d")


def extract_symbol_series_from_dataframe(
    symbol: str,
    provider_symbol: str,
    df: pd.DataFrame,
) -> SymbolSeries:
    """Convert a single-ticker yfinance DataFrame into a sanitized SymbolSeries.

    Strictly uses Open, High, Low, Close (split-adjusted only; never Adj Close).
    """
    if df is None or df.empty:
        return SymbolSeries(symbol=symbol, provider_symbol=provider_symbol)

    required_cols = {"Open", "High", "Low", "Close"}
    if not required_cols.issubset(set(df.columns)):
        return SymbolSeries(symbol=symbol, provider_symbol=provider_symbol)

    has_splits_col = "Stock Splits" in df.columns
    split_dates: list[str] = []
    by_date: dict[str, Candle] = {}

    for idx, row in df.iterrows():
        date_str = _timestamp_to_ist_iso(idx)
        if not date_str:
            continue

        if has_splits_col:
            raw_split = row["Stock Splits"]
            if raw_split is not None and not pd.isna(raw_split):
                try:
                    split_val = float(raw_split)
                except (TypeError, ValueError):
                    split_val = 0.0
                if math.isfinite(split_val) and split_val != 0.0:
                    split_dates.append(date_str)

        o = row["Open"]
        h = row["High"]
        l = row["Low"]
        c = row["Close"]

        if not (_is_valid_price(o) and _is_valid_price(h) and _is_valid_price(l) and _is_valid_price(c)):
            continue

        by_date[date_str] = [
            date_str,
            round_nse_price(float(o)),
            round_nse_price(float(h)),
            round_nse_price(float(l)),
            round_nse_price(float(c)),
        ]

    sorted_candles = [by_date[d] for d in sorted(by_date.keys())]
    unique_split_dates = sorted(set(split_dates))

    return SymbolSeries(
        symbol=symbol,
        provider_symbol=provider_symbol,
        candles=sorted_candles,
        has_split_event=len(unique_split_dates) > 0,
        split_dates=unique_split_dates,
    )


def _slice_ticker_frame(raw_df: pd.DataFrame, yahoo_ticker: str, batch_size: int) -> pd.DataFrame:
    if raw_df is None or raw_df.empty:
        return pd.DataFrame()

    if isinstance(raw_df.columns, pd.MultiIndex):
        level0 = raw_df.columns.get_level_values(0)
        if yahoo_ticker in level0:
            sub = raw_df[yahoo_ticker]
            return sub if isinstance(sub, pd.DataFrame) else pd.DataFrame()

        level1 = raw_df.columns.get_level_values(1)
        if yahoo_ticker in level1:
            sub = raw_df.xs(yahoo_ticker, axis=1, level=1)
            return sub if isinstance(sub, pd.DataFrame) else pd.DataFrame()

        return pd.DataFrame()

    if batch_size == 1:
        return raw_df

    return pd.DataFrame()


class YahooDataProvider(DataProvider):
    """Fetches daily split-adjusted NSE OHLC candles from Yahoo Finance in throttled chunks."""

    def __init__(
        self,
        chunk_size: int = 50,
        pause_seconds: float = 1.5,
        max_retries: int = 2,
    ) -> None:
        self.chunk_size = max(1, chunk_size)
        self.pause_seconds = max(0.0, pause_seconds)
        self.max_retries = max(1, max_retries)

    def _download_chunk(self, yahoo_tickers: list[str], period: str) -> pd.DataFrame:
        last_error: Exception | None = None
        for attempt in range(1, self.max_retries + 1):
            try:
                df = yf.download(
                    tickers=yahoo_tickers if len(yahoo_tickers) > 1 else yahoo_tickers[0],
                    period=period,
                    interval="1d",
                    auto_adjust=False,
                    actions=True,
                    group_by="ticker",
                    progress=False,
                    threads=True,
                )
                return df if isinstance(df, pd.DataFrame) else pd.DataFrame()
            except Exception as exc:  # pragma: no cover - network exception path
                last_error = exc
                logger.warning(
                    "yfinance chunk download failed (attempt %d/%d): %s",
                    attempt,
                    self.max_retries,
                    exc,
                )
                if attempt < self.max_retries:
                    time.sleep(min(3.0, self.pause_seconds * attempt + 0.5))

        logger.error("Exhausted retries for chunk starting with %s: %s", yahoo_tickers[0], last_error)
        return pd.DataFrame()

    def fetch_batch(self, symbols: list[str], period: str) -> dict[str, SymbolSeries]:
        results: dict[str, SymbolSeries] = {}
        if not symbols:
            return results

        total_chunks = math.ceil(len(symbols) / self.chunk_size)
        for chunk_idx in range(total_chunks):
            start = chunk_idx * self.chunk_size
            chunk = symbols[start : start + self.chunk_size]
            yahoo_tickers = [f"{sym}.NS" for sym in chunk]

            raw_df = self._download_chunk(yahoo_tickers, period)
            for sym, yahoo_ticker in zip(chunk, yahoo_tickers):
                ticker_df = _slice_ticker_frame(raw_df, yahoo_ticker, len(chunk))
                results[sym] = extract_symbol_series_from_dataframe(sym, yahoo_ticker, ticker_df)

            if chunk_idx < total_chunks - 1 and self.pause_seconds > 0:
                time.sleep(self.pause_seconds)

        return results
