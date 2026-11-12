# Import standard packages
import json
from datetime import datetime, timedelta, timezone

# Import third-party packages
import numpy as np
import pandas as pd

# Import custom packages
from src.config import Config
from src.fetcher import MARKET_CLOSE, MARKET_OPEN
from src.sources.yahoo import ET

# Every pop is the return from the IPO offer price, in percent.
HORIZONS = {
    "pop_open": "Opening trade",
    "pop_1m": "First minute",
    "pop_5m": "First 5 minutes",
    "pop_30m": "First 30 minutes",
    "pop_1h": "First hour",
    "pop_5h": "First 5 hours",
    "pop_1d": "First day",
    "pop_1w": "First week",
}
# Trading minutes after the first trade for each intraday horizon.
INTRADAY_HORIZONS = {
    "pop_1m": 1,
    "pop_5m": 5,
    "pop_30m": 30,
    "pop_1h": 60,
    "pop_5h": 300,
}
SESSION_MINUTES = 390

# Sector stats group IPOs without a matched company profile under this name.
UNKNOWN_SECTOR = "Unknown"

# Yahoo's hourly bars sometimes omit the bar holding the opening trade. The daily
# open is the reliable first-trade price, so intraday data that disagrees with it
# by more than this is not trusted for the hourly horizons.
OPEN_MISMATCH_TOLERANCE = 0.02


class Pops:
    """
    Precompute each IPO's pops and their summary statistics for the static site.
    """

    def __init__(self, config: Config):
        """
        Initialize the Pops object with the data directory.
        """
        self.data_dir = config.data_dir

    def build(self) -> dict:
        """
        Routine responsible for writing pops.json from fetched prices.

        Returns:
            dict: The payload written to pops.json.
        """
        ipos = pd.read_csv(self.data_dir / "ipos.csv", parse_dates=["priced_date"])
        rows = [self.measure(ipo) for _, ipo in ipos.iterrows()]
        pops = pd.DataFrame([row for row in rows if row is not None])
        if pops.empty:
            raise ValueError("No fetched IPO prices found; run the fetch first.")
        pops = pops.sort_values("first_trade_date", ascending=False)
        pops = self.with_sectors(pops)
        trusted = pops[~pops["ticker_reuse_suspect"]]

        payload = {
            "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "horizons": HORIZONS,
            "stats": self.stats(trusted),
            "sector_stats": {
                sector: self.stats(group)
                for sector, group in trusted.groupby(
                    trusted["sector"].fillna(UNKNOWN_SECTOR)
                )
            },
            "ipos": pops.astype(object).where(pops.notna(), None).to_dict("records"),
        }
        # Dates serialize as ISO strings; allow_nan=False guarantees strict JSON.
        output = json.dumps(payload, default=str, allow_nan=False, indent=2)
        (self.data_dir / "pops.json").write_text(output)
        print(f"Precomputed pops for {len(pops)} IPOs into pops.json")
        return payload

    def measure(self, ipo: pd.Series) -> dict | None:
        """
        Routine responsible for measuring one IPO's pop at every horizon.

        Args:
            ipo (pd.Series): One row of the IPO universe.

        Returns:
            dict | None: The IPO's pops in percent, or None if it has no prices.
        """
        daily_path = self.data_dir / "daily" / f"{ipo['symbol']}.csv"
        if not daily_path.exists():
            return None
        daily = read_bars(daily_path, "date")
        first_trade = pd.Timestamp(daily["first_trade_date"].iloc[0]).date()
        listed = daily[daily.index.date >= first_trade]
        offer = ipo["offer_price"]

        row = {
            "symbol": ipo["symbol"],
            "company": ipo["company"],
            "exchange": ipo["exchange"],
            "offer_price": offer,
            "deal_size": ipo["deal_size"],
            "priced_date": ipo["priced_date"].date(),
            "first_trade_date": first_trade,
            "day1_open": listed["open"].iloc[0],
            "day1_close": listed["close"].iloc[0],
            "pop_open": pct(listed["open"].iloc[0], offer),
            **dict.fromkeys(INTRADAY_HORIZONS),
            "pop_1d": pct(listed["close"].iloc[0], offer),
            # Five trading days, counting the IPO day itself.
            "pop_1w": pct(listed["close"].iloc[4], offer) if len(listed) >= 5 else None,
            "intraday_source": None,
            # Bars before pricing usually mean the ticker belonged to someone else.
            "ticker_reuse_suspect": bool(
                (daily.index.date < ipo["priced_date"].date()).sum() >= 3
            ),
            "intraday_open_mismatch": False,
        }

        intraday_path = self.data_dir / "intraday" / f"{ipo['symbol']}.csv"
        if not intraday_path.exists():
            return row
        intraday = read_bars(intraday_path, "timestamp")
        row["intraday_source"] = (
            f"{intraday['source'].iloc[0]} {intraday['interval'].iloc[0]}"
        )
        gap = intraday["open"].iloc[0] / row["day1_open"] - 1
        if abs(gap) > OPEN_MISMATCH_TOLERANCE:
            row["intraday_open_mismatch"] = True
            return row

        minutes = int(intraday["interval"].iloc[0].removesuffix("m"))
        elapsed = elapsed_minutes(intraday.index, minutes)
        for horizon, limit in INTRADAY_HORIZONS.items():
            # Skip horizons finer than the bars (a 60m bar can't give a 5m price)
            # and horizons the data doesn't reach, e.g. an IPO listed today.
            if minutes <= limit <= elapsed.max():
                row[horizon] = pct(intraday["close"][elapsed <= limit].iloc[-1], offer)
        return row

    def with_sectors(self, pops: pd.DataFrame) -> pd.DataFrame:
        """
        Routine responsible for attaching each IPO's sector and industry.

        Args:
            pops (pd.DataFrame): Per-IPO pops.

        Returns:
            pd.DataFrame: The pops with sector and industry columns (null if unknown).
        """
        path = self.data_dir / "sectors.json"
        sectors = json.loads(path.read_text()) if path.exists() else {}
        if not sectors:
            print("No sectors.json yet: run the fetch to look up sectors.")
        pops = pops.copy()
        pops["sector"] = pops["symbol"].map(lambda s: sectors.get(s, {}).get("sector"))
        pops["industry"] = pops["symbol"].map(
            lambda s: sectors.get(s, {}).get("industry")
        )
        return pops

    @staticmethod
    def stats(pops: pd.DataFrame) -> dict:
        """
        Routine responsible for summarizing every horizon across IPOs.

        Args:
            pops (pd.DataFrame): Per-IPO pops in percent.

        Returns:
            dict: Count, mean, median and P95 of each horizon.
        """
        summary = {}
        for horizon in HORIZONS:
            values = pops[horizon].dropna().astype(float)
            summary[horizon] = {
                "count": len(values),
                "mean": round(values.mean(), 2) if len(values) else None,
                "median": round(values.median(), 2) if len(values) else None,
                "p95": round(np.percentile(values, 95), 2) if len(values) else None,
            }
        return summary


def read_bars(path, index: str) -> pd.DataFrame:
    """
    Routine responsible for reading stored bars with an Eastern-time index.

    Args:
        path (Path): CSV written by the fetcher.
        index (str): Name of the timestamp column.

    Returns:
        pd.DataFrame: Bars indexed by Eastern-time timestamps.
    """
    bars = pd.read_csv(path, index_col=index)
    bars.index = pd.to_datetime(bars.index, utc=True).tz_convert(ET)
    return bars


def elapsed_minutes(timestamps: pd.DatetimeIndex, interval: int) -> pd.Series:
    """
    Routine responsible for timing each bar's end in trading minutes since listing.

    The clock starts at the first bar and only runs during regular sessions, so a
    1pm listing reaches its fifth trading hour during the next session.

    Args:
        timestamps (pd.DatetimeIndex): Bar start times in Eastern time.
        interval (int): Bar length in minutes.

    Returns:
        pd.Series: Elapsed trading minutes at the end of each bar.
    """
    start = timestamps[0]
    days = sorted(set(timestamps.date))
    first_close = datetime.combine(days[0], MARKET_CLOSE, start.tzinfo)
    first_session = (first_close - start).total_seconds() / 60

    elapsed = []
    for timestamp in timestamps:
        day_index = days.index(timestamp.date())
        close = datetime.combine(timestamp.date(), MARKET_CLOSE, timestamp.tzinfo)
        end = min(timestamp + timedelta(minutes=interval), close)
        if day_index == 0:
            elapsed.append((end - start).total_seconds() / 60)
        else:
            opening = datetime.combine(timestamp.date(), MARKET_OPEN, timestamp.tzinfo)
            earlier = first_session + SESSION_MINUTES * (day_index - 1)
            elapsed.append(earlier + (end - opening).total_seconds() / 60)
    return pd.Series(elapsed, index=timestamps)


def pct(price: float, offer: float) -> float:
    """
    Routine responsible for the percent return from the offer price.
    """
    return round((price / offer - 1) * 100, 2)
