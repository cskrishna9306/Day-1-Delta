import unittest

import pandas as pd

from src.pops import Pops
from src.sources.sectors import same_company


class SameCompanyTests(unittest.TestCase):
    def test_suffixes_and_punctuation_are_ignored(self):
        """
        The calendar's legal name matches Yahoo's shorter display name.
        """
        self.assertTrue(
            same_company("Circle Internet Group, Inc.", "Circle Internet Group")
        )
        self.assertTrue(same_company("Arm Holdings plc", "Arm Holdings plc"))

    def test_reused_ticker_does_not_match(self):
        """
        A ticker taken over by another company must not lend it its sector.
        """
        self.assertFalse(same_company("Lumber & Loom Inc.", "Quillmont Robotics Corp."))

    def test_missing_profile_does_not_match(self):
        """
        A delisted ticker with no profile name gets no sector.
        """
        self.assertFalse(same_company("Example Co", None))


class SectorStatsTests(unittest.TestCase):
    def test_stats_are_grouped_per_sector(self):
        """
        Each sector summarizes only its own IPOs, with the same fields as overall stats.
        """
        pops = pd.DataFrame(
            {
                "sector": ["Technology", "Technology", "Healthcare"],
                **{h: [10.0, 30.0, -5.0] for h in ["pop_open", "pop_1d", "pop_1w"]},
                **{
                    h: [None] * 3
                    for h in ["pop_1m", "pop_5m", "pop_30m", "pop_1h", "pop_5h"]
                },
            }
        )

        tech = Pops.stats(pops[pops["sector"] == "Technology"])

        self.assertEqual(tech["pop_1d"]["count"], 2)
        self.assertEqual(tech["pop_1d"]["median"], 20.0)
        self.assertEqual(tech["pop_1h"]["count"], 0)
        self.assertIsNone(tech["pop_1h"]["median"])


if __name__ == "__main__":
    unittest.main()
