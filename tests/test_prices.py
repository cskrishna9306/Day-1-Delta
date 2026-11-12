import unittest
from datetime import date

import pandas as pd

from src.fetcher import Fetcher
from src.sources.yahoo import ET, Yahoo


def bars(
    timestamps: list[str], closes: list[float], volumes: list[int]
) -> pd.DataFrame:
    """
    Build OHLCV bars where every price equals the close.
    """
    index = pd.DatetimeIndex(timestamps).tz_localize(ET)
    return pd.DataFrame(
        {
            "open": closes,
            "high": closes,
            "low": closes,
            "close": closes,
            "volume": volumes,
        },
        index=index,
    )


class UnadjustTests(unittest.TestCase):
    def test_reverse_split_restores_traded_price(self):
        """
        A later 1-for-10 reverse split inflates Yahoo's history tenfold; undo it.
        """
        adjusted = bars(["2023-01-05", "2023-06-01"], [100.0, 5.0], [1_000, 50_000])
        splits = pd.Series(
            [0.1], index=pd.DatetimeIndex(["2023-03-01"]).tz_localize(ET)
        )

        raw = Yahoo.unadjust(adjusted, splits)

        self.assertAlmostEqual(raw["close"].iloc[0], 10.0)
        self.assertEqual(raw["volume"].iloc[0], 10_000)
        self.assertAlmostEqual(raw["close"].iloc[1], 5.0)

    def test_splits_compound(self):
        """
        Two forward splits after the IPO multiply together.
        """
        adjusted = bars(["2022-01-03"], [10.0], [400])
        splits = pd.Series(
            [2.0, 2.0],
            index=pd.DatetimeIndex(["2023-01-03", "2024-01-03"]).tz_localize(ET),
        )

        self.assertAlmostEqual(Yahoo.unadjust(adjusted, splits)["close"].iloc[0], 40.0)

    def test_no_splits_is_unchanged(self):
        """
        Without splits the bars pass through untouched.
        """
        adjusted = bars(["2022-01-03"], [10.0], [400])

        pd.testing.assert_frame_equal(
            Yahoo.unadjust(adjusted, pd.Series(dtype=float)), adjusted
        )


class SessionTests(unittest.TestCase):
    def test_drops_placeholder_and_out_of_session_bars(self):
        """
        Keep only bars with volume, inside 09:30-16:00, on the requested days.
        """
        intraday = bars(
            [
                "2025-06-05 09:30",  # Zero-volume placeholder at the offer price
                "2025-06-05 12:30",  # First real trade
                "2025-06-05 16:00",  # After the close
                "2025-06-06 09:30",  # Day two
                "2025-06-09 09:30",  # Not a requested day
            ],
            [31.0, 69.0, 83.0, 98.0, 100.0],
            [0, 24_000, 500, 17_000, 9_000],
        )

        kept = Fetcher.session(intraday, [date(2025, 6, 5), date(2025, 6, 6)], 31.0)

        self.assertEqual(kept["close"].tolist(), [69.0, 98.0])

    def test_keeps_zero_volume_bar_with_real_prices(self):
        """
        Yahoo reports some real opening bars with zero volume; keep those.
        """
        intraday = bars(["2025-09-11 09:30", "2025-09-11 10:30"], [44.8, 45.5], [0, 1])

        kept = Fetcher.session(intraday, [date(2025, 9, 11)], 40.0)

        self.assertEqual(len(kept), 2)


if __name__ == "__main__":
    unittest.main()
