"""Checks for the experiment on three discrete levels."""

from unittest import TestCase

from research.rq3.levels import all_jobs, run, summarize


class LevelTests(TestCase):
    def test_the_grid_has_360_different_cases(self):
        self.assertEqual((len(all_jobs()), len(set(all_jobs()))), (360, 360))

    def test_a_case_is_compared_once_by_the_median_of_its_seeds(self):
        rows = [
            {"case": case, "method": method, "f": f, "status": status}
            for case, snake, local, best in (
                ("better", 0.4, (0.1, 0.1, 0.1, 0.9, 0.9), 0.1),
                ("same", 0.2, (0.1, 0.2, 0.2, 0.2, 0.3), 0.1),
                ("worse", 0.2, (0.1, 0.1, 0.3, 0.3, 0.3), 0.1),
            )
            for method, values, status in (
                ("snake", (snake,), ""),
                ("random", local, ""),
                ("random_budget", local, ""),
                ("ga_snake", local, ""),
                ("local_search", local, ""),
                ("cp_sat", (best,), "OPTIMAL"),
            )
            for f in values
        ]
        local = summarize(rows)["methods"]["local_search"]
        self.assertEqual(
            (local["better_than_snake"], local["same_as_snake"], local["worse_than_snake"]),
            (1, 1, 1),
        )
        self.assertEqual(local["optimum_reached"], 1)

    def test_a_small_case_reaches_the_certified_optimum(self):
        rows = run((6, 2, "even", 25, 2001))
        self.assertEqual(len(rows), 22)
        result = summarize(rows)
        self.assertEqual(result["cases_with_certified_optimum"], 1)
        self.assertEqual(result["methods"]["local_search"]["optimum_reached"], 1)
