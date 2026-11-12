# Import standard packages
import json
import time

# Import third-party packages
import pandas as pd
import requests

# Import custom packages
from src.config import Config
from src.sources.yahoo import normalize


class QuotaExceededError(RuntimeError):
    """
    Raised when Alpha Vantage refuses a request because of its rate limits.
    """


class AlphaVantage:
    """
    Fetch historical 5-minute bars, a month at a time, from Alpha Vantage.
    """

    # Keep under the lowest tier's ~5 requests per minute.
    MIN_INTERVAL_SECONDS = 13

    def __init__(self, config: Config):
        """
        Initialize the AlphaVantage object with the settings and response cache.
        """
        self.config = config
        self.cache_dir = config.cache_dir / "alphavantage"
        self.last_call = 0.0
        self.exhausted = False

    def month(self, symbol: str, month: str) -> pd.DataFrame:
        """
        Routine responsible for fetching a month of unadjusted regular-hours bars.

        Args:
            symbol (str): Ticker symbol.
            month (str): Month as YYYY-MM.

        Returns:
            pd.DataFrame: 5-minute OHLCV bars indexed by Eastern-time timestamps.

        Raises:
            QuotaExceededError: If the request budget is used up.
            requests.HTTPError: If Alpha Vantage rejects the request.
        """
        cache = self.cache_dir / f"{symbol}_{month}.json"
        if cache.exists():
            payload = json.loads(cache.read_text())
        else:
            payload = self.request(symbol, month)
            # Cache "unknown symbol" errors too; retrying them only burns quota.
            cache.parent.mkdir(parents=True, exist_ok=True)
            cache.write_text(json.dumps(payload))

        series = payload.get("Time Series (5min)") or {}
        if not series:
            return normalize(None)
        bars = pd.DataFrame.from_dict(series, orient="index").astype(float)
        bars.columns = ["open", "high", "low", "close", "volume"]
        bars.index = pd.to_datetime(bars.index)
        return normalize(bars).sort_index()

    def request(self, symbol: str, month: str) -> dict:
        """
        Routine responsible for a single rate-limited Alpha Vantage request.

        Args:
            symbol (str): Ticker symbol.
            month (str): Month as YYYY-MM.

        Returns:
            dict: The decoded JSON response.

        Raises:
            QuotaExceededError: If the request budget is used up.
            requests.HTTPError: If Alpha Vantage rejects the request.
        """
        if self.exhausted:
            raise QuotaExceededError("Alpha Vantage quota already exhausted this run.")
        wait = self.MIN_INTERVAL_SECONDS - (time.time() - self.last_call)
        if wait > 0:
            time.sleep(wait)
        response = requests.get(
            self.config.alphavantage_url,
            params={
                "function": "TIME_SERIES_INTRADAY",
                "symbol": symbol,
                "interval": "5min",
                "month": month,
                "outputsize": "full",
                "extended_hours": "false",
                # Unadjusted, so prices are comparable to the offer price.
                "adjusted": "false",
                "apikey": self.config.alphavantage_key,
            },
            timeout=60,
        )
        self.last_call = time.time()
        response.raise_for_status()
        payload = response.json()
        # Rate-limit messages arrive as HTTP 200 with one of these keys.
        message = payload.get("Information") or payload.get("Note")
        if message:
            self.exhausted = True
            raise QuotaExceededError(message)
        return payload
