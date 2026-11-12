# Import standard packages
import logging
from datetime import date

# Import third-party packages
import pandas as pd
import yfinance as yf

ET = "America/New_York"
COLUMNS = ["open", "high", "low", "close", "volume"]

# yfinance logs an error per delisted ticker; the fetcher records those itself.
logging.getLogger("yfinance").setLevel(logging.CRITICAL)


class Yahoo:
    """
    Fetch split-unadjusted price bars for one ticker from Yahoo Finance.
    """

    # Intraday lookback limits in days, with a small safety margin.
    MAX_AGE_1M = 28
    MAX_AGE_5M = 58
    MAX_AGE_60M = 728

    def __init__(self, symbol: str):
        """
        Initialize the Yahoo object with the ticker symbol.
        """
        self.symbol = symbol
        self.ticker = yf.Ticker(symbol)
        self._splits: pd.Series | None = None

    @property
    def splits(self) -> pd.Series:
        """
        Routine responsible for lazily loading the ticker's full split history.

        Returns:
            pd.Series: Split ratios indexed by split date (empty if none or unknown).
        """
        if self._splits is None:
            try:
                self._splits = self.ticker.splits
            except Exception:
                # yfinance raises a variety of errors for delisted tickers.
                self._splits = pd.Series(dtype=float)
        return self._splits

    def history(self, start: date, end: date, interval: str) -> pd.DataFrame:
        """
        Routine responsible for fetching bars comparable to the IPO offer price.

        Args:
            start (date): First day to fetch.
            end (date): Day after the last day to fetch.
            interval (str): Yahoo bar interval, e.g. "1d", "60m" or "5m".

        Returns:
            pd.DataFrame: OHLCV bars indexed by Eastern-time timestamps.
        """
        # auto_adjust=False keeps dividends out; Yahoo still applies splits.
        bars = self.ticker.history(
            start=start,
            end=end,
            interval=interval,
            auto_adjust=False,
            actions=False,
            raise_errors=False,
        )
        return self.unadjust(normalize(bars), self.splits)

    @staticmethod
    def unadjust(bars: pd.DataFrame, splits: pd.Series) -> pd.DataFrame:
        """
        Routine responsible for undoing Yahoo's split adjustment.

        Yahoo divides pre-split prices by every later split ratio, so an IPO that
        later reverse-split would no longer match its offer price.

        Args:
            bars (pd.DataFrame): Split-adjusted OHLCV bars.
            splits (pd.Series): Split ratios indexed by split date.

        Returns:
            pd.DataFrame: Bars in the prices that actually traded at the time.
        """
        if splits is None or splits.empty or bars.empty:
            return bars
        bars = bars.copy()
        bar_days = bars.index.tz_convert(ET).normalize()
        split_days = splits.index.tz_convert(ET).normalize()
        factor = pd.Series(1.0, index=bars.index)
        for split_day, ratio in zip(split_days, splits.to_numpy()):
            if ratio > 0:
                factor[bar_days < split_day] *= ratio
        for column in ["open", "high", "low", "close"]:
            bars[column] = bars[column] * factor
        bars["volume"] = (bars["volume"] / factor).round()
        return bars


def normalize(bars: pd.DataFrame | None) -> pd.DataFrame:
    """
    Routine responsible for coercing bars to lowercase OHLCV in Eastern time.

    Args:
        bars (pd.DataFrame | None): Bars from any source, possibly empty.

    Returns:
        pd.DataFrame: OHLCV bars indexed by Eastern-time timestamps.
    """
    if bars is None or bars.empty:
        return pd.DataFrame(columns=COLUMNS, index=pd.DatetimeIndex([], tz=ET))
    bars = bars.rename(columns=str.lower)[COLUMNS]
    if bars.index.tz is None:
        bars.index = bars.index.tz_localize(ET)
    else:
        bars.index = bars.index.tz_convert(ET)
    return bars
