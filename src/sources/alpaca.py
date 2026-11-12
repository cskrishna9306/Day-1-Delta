# Import standard packages
import json
import time
from datetime import date, datetime, timedelta, timezone

# Import third-party packages
import pandas as pd
import requests

# Import custom packages
from src.config import Config
from src.sources.yahoo import ET, normalize


class Alpaca:
    """
    Fetch historical 1-minute bars from Alpaca's consolidated (SIP) feed.

    The free plan serves SIP history back to 2016, which covers every IPO's first
    trading days at 1-minute resolution. SIP includes the listing exchange's
    opening auction, so the first bar carries the IPO's real first trade.
    """

    # Stay under the free plan's 200 requests per minute.
    MIN_INTERVAL_SECONDS = 0.35
    MAX_RETRIES = 5

    def __init__(self, config: Config):
        """
        Initialize the Alpaca object with the credentials and response cache.
        """
        self.url = config.alpaca_url
        self.headers = {
            "APCA-API-KEY-ID": config.alpaca_key,
            "APCA-API-SECRET-KEY": config.alpaca_secret,
        }
        self.cache_dir = config.cache_dir / "alpaca"
        self.cache_dir.mkdir(parents=True, exist_ok=True)
        self.last_call = 0.0

    def minutes(self, symbol: str, trade_days: list[date]) -> pd.DataFrame:
        """
        Routine responsible for fetching unadjusted 1-minute bars for the given days.

        Args:
            symbol (str): Ticker symbol.
            trade_days (list[date]): The first trading days to cover.

        Returns:
            pd.DataFrame: 1-minute OHLCV bars indexed by Eastern-time timestamps,
                including extended hours (the fetcher keeps the regular session).

        Raises:
            requests.HTTPError: If Alpaca rejects the request.
        """
        first, last = trade_days[0], trade_days[-1]
        cache = self.cache_dir / f"{symbol}_{first}_{last}.json"
        if cache.exists():
            rows = json.loads(cache.read_text())
        else:
            rows = self.request(symbol, first, last)
            cache.write_text(json.dumps(rows))
        if not rows:
            return normalize(None)

        bars = pd.DataFrame(rows).rename(
            columns={"o": "open", "h": "high", "l": "low", "c": "close", "v": "volume"}
        )
        bars.index = pd.to_datetime(bars.pop("t"), utc=True).dt.tz_convert(ET)
        return normalize(bars)

    def request(self, symbol: str, first: date, last: date) -> list[dict]:
        """
        Routine responsible for calling the bars endpoint, following pagination.

        Args:
            symbol (str): Ticker symbol.
            first (date): First trading day.
            last (date): Last trading day.

        Returns:
            list[dict]: Raw bars as returned by Alpaca.
        """
        start = datetime.combine(first, datetime.min.time(), timezone.utc)
        end = datetime.combine(
            last + timedelta(days=1), datetime.min.time(), timezone.utc
        )
        params = {
            "timeframe": "1Min",
            "start": start.isoformat(),
            "end": end.isoformat(),
            # Raw prices stay comparable to the offer price, like the Yahoo bars.
            "adjustment": "raw",
            "feed": "sip",
            "limit": 10000,
            # Resolve the symbol as of the IPO, in case the company later renamed.
            "asof": first.isoformat(),
        }
        rows: list[dict] = []
        while True:
            payload = self.get(f"{self.url}/stocks/{symbol}/bars", params)
            rows.extend(payload.get("bars") or [])
            token = payload.get("next_page_token")
            if not token:
                return rows
            params["page_token"] = token

    def get(self, url: str, params: dict) -> dict:
        """
        Routine responsible for one rate-limited GET, retrying when throttled.
        """
        for attempt in range(self.MAX_RETRIES):
            wait = self.MIN_INTERVAL_SECONDS - (time.monotonic() - self.last_call)
            if wait > 0:
                time.sleep(wait)
            self.last_call = time.monotonic()
            response = requests.get(
                url, headers=self.headers, params=params, timeout=30
            )
            if response.status_code == 429:
                time.sleep(2**attempt)
                continue
            response.raise_for_status()
            return response.json()
        response.raise_for_status()
        return response.json()
