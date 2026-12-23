"""Abstract base interface for swappable historical OHLC market data providers."""

from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import TypeAlias

Candle: TypeAlias = list[str | float]


@dataclass
class SymbolSeries:
    """Normalized daily split-adjusted OHLC series for a single NSE symbol."""

    symbol: str
    provider_symbol: str
    candles: list[Candle] = field(default_factory=list)
    has_split_event: bool = False
    split_dates: list[str] = field(default_factory=list)


class DataProvider(ABC):
    """Abstract market data provider interface."""

    @abstractmethod
    def fetch_batch(self, symbols: list[str], period: str) -> dict[str, SymbolSeries]:
        """Fetch daily split-adjusted OHLC bars for a list of canonical NSE symbols.

        Args:
            symbols: Canonical uppercase NSE symbols (e.g. ['RELIANCE', 'M&M']).
            period: Lookback period string (e.g. '5y' or '7d').

        Returns:
            Mapping from canonical NSE symbol to SymbolSeries.
        """
