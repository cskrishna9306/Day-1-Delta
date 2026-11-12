# Import standard packages
import json
import re
import sys
import time
from datetime import date

# Import third-party packages
import pandas as pd
import requests

# Import custom packages
from src.config import Config

# Blank-check companies list on IPO calendars but don't have a meaningful "pop".
SPAC_PATTERN = re.compile(r"\b(?:acquisition|merger|blank check)\b", re.IGNORECASE)
# SPACs usually list as units (share + warrant): a fifth-letter "U" on Nasdaq, or
# ".U" on NYSE. Many unit names don't say "Acquisition", so match the ticker too.
UNIT_PATTERN = re.compile(r"[A-Z]{4}U|[A-Z]{1,4}\.U")


class Nasdaq:
    """
    Build the IPO universe, with offer prices, from Nasdaq's IPO calendar.
    """

    def __init__(self, config: Config):
        """
        Initialize the Nasdaq object with the settings and response cache.
        """
        self.config = config
        self.cache_dir = config.cache_dir / "nasdaq"

    @staticmethod
    def months(start: str, end: str) -> list[str]:
        """
        Routine responsible for listing every month between two months, inclusive.

        Args:
            start (str): First month as YYYY-MM.
            end (str): Last month as YYYY-MM.

        Returns:
            list[str]: Months as YYYY-MM strings.
        """
        return [
            period.strftime("%Y-%m") for period in pd.period_range(start, end, freq="M")
        ]

    def fetch_month(self, month: str, refresh: bool = False) -> list[dict]:
        """
        Routine responsible for fetching the IPOs priced in a single month.

        Args:
            month (str): Month as YYYY-MM.
            refresh (bool): Ignore the cached response.

        Returns:
            list[dict]: Raw priced-IPO rows from the calendar.

        Raises:
            requests.HTTPError: If Nasdaq rejects the request.
        """
        cache = self.cache_dir / f"{month}.json"
        # The current month is still filling in, so never trust its cache.
        is_current = month == date.today().strftime("%Y-%m")
        if cache.exists() and not refresh and not is_current:
            return json.loads(cache.read_text())

        response = requests.get(
            self.config.nasdaq_url,
            params={"date": month},
            headers={
                "User-Agent": self.config.user_agent,
                "Accept": "application/json",
            },
            timeout=30,
        )
        response.raise_for_status()
        priced = (response.json().get("data") or {}).get("priced") or {}
        rows = priced.get("rows") or []
        cache.parent.mkdir(parents=True, exist_ok=True)
        cache.write_text(json.dumps(rows))
        time.sleep(0.5)
        return rows

    def universe(
        self, start: str, end: str, include_spacs: bool = False, refresh: bool = False
    ) -> pd.DataFrame:
        """
        Routine responsible for building the filtered IPO universe.

        Args:
            start (str): First month as YYYY-MM.
            end (str): Last month as YYYY-MM.
            include_spacs (bool): Keep blank-check companies.
            refresh (bool): Ignore cached responses.

        Returns:
            pd.DataFrame: One row per IPO with its offer price and pricing date.
        """
        rows = []
        for month in self.months(start, end):
            rows.extend(self.fetch_month(month, refresh))
        print(f"Nasdaq calendar: {len(rows)} priced IPOs from {start} to {end}")

        ipos = pd.DataFrame(
            {
                "symbol": [row.get("proposedTickerSymbol") for row in rows],
                "company": [row.get("companyName") for row in rows],
                "exchange": [row.get("proposedExchange") for row in rows],
                "offer_price": [
                    self.number(row.get("proposedSharePrice")) for row in rows
                ],
                "shares_offered": [
                    self.number(row.get("sharesOffered")) for row in rows
                ],
                "deal_size": [
                    self.number(row.get("dollarValueOfSharesOffered")) for row in rows
                ],
                "priced_date": pd.to_datetime(
                    [row.get("pricedDate") for row in rows],
                    format="%m/%d/%Y",
                    errors="coerce",
                ),
            }
        )
        ipos = ipos.dropna(subset=["symbol", "offer_price", "priced_date"])
        ipos = ipos[ipos["symbol"].str.fullmatch(r"[A-Z.]{1,6}")]
        if not include_spacs:
            ipos = ipos[~ipos["company"].fillna("").str.contains(SPAC_PATTERN)]
            ipos = ipos[~ipos["symbol"].str.fullmatch(UNIT_PATTERN)]
        ipos = ipos[ipos["deal_size"].fillna(0) >= self.config.min_deal_size]
        # A ticker can be priced twice (e.g. a re-listing); keep the latest pricing.
        ipos = ipos.sort_values("priced_date").drop_duplicates("symbol", keep="last")
        print(f"IPO universe: {len(ipos)} of {len(rows)} IPOs kept after filters")
        return ipos.reset_index(drop=True)

    @staticmethod
    def number(value: str | None) -> float | None:
        """
        Routine responsible for parsing Nasdaq's formatted numbers like "$1,234".

        Args:
            value (str | None): The formatted number.

        Returns:
            float | None: The parsed number, or None if it is blank or malformed.
        """
        if not value:
            return None
        try:
            return float(str(value).replace("$", "").replace(",", ""))
        except ValueError:
            print(f"Warning: Unparseable Nasdaq number {value!r}", file=sys.stderr)
            return None
