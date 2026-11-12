# Import standard packages
import json
import logging
import re

# Import third-party packages
import yfinance as yf

# Import custom packages
from src.config import Config

# yfinance logs an error per delisted ticker; missing profiles are recorded as null.
logging.getLogger("yfinance").setLevel(logging.CRITICAL)

# Words that don't identify a company, ignored when matching names.
NAME_NOISE = {
    "inc",
    "corp",
    "corporation",
    "co",
    "company",
    "ltd",
    "limited",
    "plc",
    "llc",
    "lp",
    "sa",
    "nv",
    "ag",
    "se",
    "holdings",
    "holding",
    "group",
    "the",
    "class",
    "ordinary",
    "shares",
    "common",
    "stock",
    "adr",
    "ads",
    "american",
    "depositary",
}


class Sectors:
    """
    Look up each IPO's sector and industry from Yahoo Finance company profiles.

    Sectors follow Yahoo's GICS-like scheme (Technology, Healthcare, Financial
    Services, ...). Tickers are often reused after a delisting or acquisition, so a
    profile only counts when its company name matches the IPO's.
    """

    def __init__(self, config: Config):
        """
        Initialize the Sectors object with the cache and output locations.
        """
        self.cache_dir = config.cache_dir / "profiles"
        self.cache_dir.mkdir(parents=True, exist_ok=True)
        self.output = config.data_dir / "sectors.json"

    def fetch(self, ipos: list[dict], refresh: bool = False) -> dict:
        """
        Routine responsible for writing sectors.json for the given IPOs.

        Args:
            ipos (list[dict]): IPOs with "symbol" and "company" keys.
            refresh (bool): Ignore cached profiles.

        Returns:
            dict: Sector, industry and match status keyed by symbol.
        """
        sectors = {}
        for ipo in ipos:
            profile = self.profile(ipo["symbol"], refresh)
            matched = same_company(ipo["company"], profile.get("name"))
            sectors[ipo["symbol"]] = {
                "sector": profile.get("sector") if matched else None,
                "industry": profile.get("industry") if matched else None,
                "profile_name": profile.get("name"),
            }
        self.output.write_text(json.dumps(sectors, indent=2, sort_keys=True))
        known = sum(1 for row in sectors.values() if row["sector"])
        print(f"Sectors: {known} of {len(sectors)} IPOs matched a company profile")
        return sectors

    def profile(self, symbol: str, refresh: bool) -> dict:
        """
        Routine responsible for fetching one ticker's profile, using the cache.

        Args:
            symbol (str): Ticker symbol.
            refresh (bool): Ignore the cached profile.

        Returns:
            dict: The profile's name, sector and industry (empty if unavailable).
        """
        cache = self.cache_dir / f"{symbol}.json"
        if cache.exists() and not refresh:
            return json.loads(cache.read_text())
        try:
            info = yf.Ticker(symbol).info or {}
        except Exception:
            # yfinance raises a variety of errors for delisted tickers.
            info = {}
        profile = {
            "name": info.get("longName") or info.get("shortName"),
            "sector": info.get("sector") or None,
            "industry": info.get("industry") or None,
        }
        cache.write_text(json.dumps(profile))
        return profile


def name_tokens(name: str | None) -> list[str]:
    """
    Routine responsible for reducing a company name to its identifying words.
    """
    words = re.findall(r"[a-z0-9]+", (name or "").lower())
    return [word for word in words if word not in NAME_NOISE]


def same_company(ipo_name: str | None, profile_name: str | None) -> bool:
    """
    Routine responsible for checking that a ticker's profile is the IPO's company.

    The first identifying word must agree, e.g. "Circle Internet Group, Inc." and
    "Circle Internet Group" match, while a reused ticker's new owner does not.

    Args:
        ipo_name (str | None): Company name from the IPO calendar.
        profile_name (str | None): Company name from the Yahoo profile.

    Returns:
        bool: Whether the two names plausibly refer to the same company.
    """
    ipo, profile = name_tokens(ipo_name), name_tokens(profile_name)
    if not ipo or not profile:
        return False
    # Yahoo sometimes drops a leading article or prefix, so allow either order.
    return ipo[0] == profile[0] or ipo[0] in profile[:2] or profile[0] in ipo[:2]
