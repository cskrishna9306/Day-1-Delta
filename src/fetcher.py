# Import standard packages
from datetime import date, time, timedelta

# Import third-party packages
import pandas as pd

# Import custom packages
from src.config import Config
from src.sources.alphavantage import AlphaVantage, QuotaExceededError
from src.sources.yahoo import Yahoo

MARKET_OPEN = time(9, 30)
MARKET_CLOSE = time(16, 0)

# The first trade must come within this many days of pricing; otherwise the
# ticker on Yahoo most likely belongs to a different, later company.
MAX_PRICED_TO_TRADE_DAYS = 7


class Fetcher:
    """
    Fetch and store the daily and intraday prices around each IPO.
    """

    def __init__(
        self, config: Config, alphavantage: AlphaVantage | None, refresh: bool
    ):
        """
        Initialize the Fetcher object with the settings and optional sources.
        """
        self.alphavantage = alphavantage
        self.refresh = refresh
        self.daily_dir = config.data_dir / "daily"
        self.intraday_dir = config.data_dir / "intraday"
        self.daily_dir.mkdir(parents=True, exist_ok=True)
        self.intraday_dir.mkdir(parents=True, exist_ok=True)

    def fetch(self, ipo: pd.Series) -> dict:
        """
        Routine responsible for fetching one IPO's prices and writing them to disk.

        Args:
            ipo (pd.Series): One row of the IPO universe.

        Returns:
            dict: The fetch outcome, recorded in fetch_status.csv.
        """
        symbol = ipo["symbol"]
        priced = ipo["priced_date"].date()
        status = {
            "symbol": symbol,
            "priced_date": priced,
            "offer_price": ipo["offer_price"],
        }
        daily_path = self.daily_dir / f"{symbol}.csv"
        intraday_path = self.intraday_dir / f"{symbol}.csv"
        if not self.refresh and daily_path.exists() and intraday_path.exists():
            return {**status, "status": "cached"}

        # Two weeks before pricing exposes a ticker previously used by another
        # company; five weeks after covers the first week plus slack.
        yahoo = Yahoo(symbol)
        daily = yahoo.history(
            priced - timedelta(days=14), priced + timedelta(days=35), "1d"
        )
        daily = daily[daily["volume"] > 0]
        if daily.empty:
            return {**status, "status": "no_daily_data"}

        listed = daily[daily.index.date >= priced]
        if listed.empty:
            return {**status, "status": "no_bars_after_pricing"}
        first_trade = listed.index[0].date()
        if (first_trade - priced).days > MAX_PRICED_TO_TRADE_DAYS:
            return {
                **status,
                "status": "first_trade_too_late",
                "first_trade_date": first_trade,
            }

        daily.index.name = "date"
        daily.assign(first_trade_date=first_trade).to_csv(daily_path)
        status.update(
            first_trade_date=first_trade,
            day1_open=round(listed["open"].iloc[0], 4),
            # Several bars before pricing usually mean the ticker was someone else's.
            ticker_reuse_suspect=(daily.index.date < priced).sum() >= 3,
        )

        # An IPO opening around 1pm only trades ~3 hours on day one, so the first
        # five trading hours spill into day two.
        trade_days = list(listed.index.date[:2])
        try:
            intraday, error = self.intraday(yahoo, trade_days, ipo["offer_price"])
        except QuotaExceededError as quota:
            intraday, error = None, f"Alpha Vantage quota: {quota}"
        if intraday is None:
            return {**status, "status": "daily_only", "note": error}

        intraday.index.name = "timestamp"
        intraday.to_csv(intraday_path)
        source = f"{intraday['source'].iloc[0]} {intraday['interval'].iloc[0]}"
        return {**status, "status": "ok", "intraday_source": source}

    def intraday(
        self, yahoo: Yahoo, trade_days: list[date], offer_price: float
    ) -> tuple[pd.DataFrame | None, str | None]:
        """
        Routine responsible for fetching intraday bars from the finest source.

        Args:
            yahoo (Yahoo): Yahoo source for the IPO's ticker.
            trade_days (list[date]): The first trading days to cover.
            offer_price (float): The IPO offer price, to spot placeholder bars.

        Returns:
            tuple[pd.DataFrame | None, str | None]: The bars, or None and the reason.

        Raises:
            QuotaExceededError: If Alpha Vantage's request budget is used up.
        """
        first, last = trade_days[0], trade_days[-1]
        age = (date.today() - first).days
        end = last + timedelta(days=1)

        if age <= Yahoo.MAX_AGE_1M:
            source, interval = "yahoo", "1m"
            bars = yahoo.history(first, end, "1m")
        elif age <= Yahoo.MAX_AGE_5M:
            source, interval = "yahoo", "5m"
            bars = yahoo.history(first, end, "5m")
        elif age <= Yahoo.MAX_AGE_60M:
            source, interval = "yahoo", "60m"
            bars = yahoo.history(first, end, "60m")
        elif self.alphavantage is not None:
            source, interval = "alphavantage", "5m"
            months = sorted({day.strftime("%Y-%m") for day in trade_days})
            bars = pd.concat(
                [self.alphavantage.month(yahoo.symbol, month) for month in months]
            )
        else:
            return None, "Older than Yahoo's 730-day window; set ALPHAVANTAGE_API_KEY."

        bars = self.session(bars, trade_days, offer_price)
        if bars.empty:
            return None, f"{source} {interval} returned no bars."
        return bars.assign(source=source, interval=interval), None

    @staticmethod
    def session(
        bars: pd.DataFrame, trade_days: list[date], offer_price: float
    ) -> pd.DataFrame:
        """
        Routine responsible for keeping only real regular-session trades.

        Yahoo emits a zero-volume placeholder at 09:30 on IPO day, flat at the
        offer price, before the stock actually opens (often hours later). Only
        that exact shape is dropped: Yahoo also reports some real opening bars
        with zero volume, and those still carry the opening prices.

        Args:
            bars (pd.DataFrame): Intraday bars indexed by Eastern-time timestamps.
            trade_days (list[date]): The trading days to keep.
            offer_price (float): The IPO offer price.

        Returns:
            pd.DataFrame: Regular-session bars on the given days.
        """
        clock = bars.index.time
        in_session = (clock >= MARKET_OPEN) & (clock < MARKET_CLOSE)
        on_days = pd.Index(bars.index.date).isin(trade_days)
        flat_at_offer = (
            bars[["open", "high", "low", "close"]].eq(offer_price).all(axis=1)
        )
        placeholder = (bars["volume"] == 0) & flat_at_offer
        return bars[in_session & on_days & ~placeholder]
