import unittest

import pandas as pd

from src.pops import elapsed_minutes
from src.sources.yahoo import ET


class ElapsedMinutesTests(unittest.TestCase):
    def test_afternoon_listing_spills_into_next_session(self):
        """
        A 12:30 listing trades 210 minutes on day one, then resumes at 09:30.
        """
        timestamps = pd.DatetimeIndex(
            ["2025-06-05 12:30", "2025-06-05 15:30", "2025-06-06 09:30"]
        ).tz_localize(ET)

        elapsed = elapsed_minutes(timestamps, 60)

        self.assertEqual(elapsed.tolist(), [60.0, 210.0, 270.0])

    def test_partial_last_bar_stops_at_close(self):
        """
        A bar starting at 15:55 with a 60-minute interval still ends at 16:00.
        """
        timestamps = pd.DatetimeIndex(["2025-06-05 15:00", "2025-06-05 15:55"])

        elapsed = elapsed_minutes(timestamps.tz_localize(ET), 60)

        self.assertEqual(elapsed.tolist(), [60.0, 60.0])


if __name__ == "__main__":
    unittest.main()
