from itertools import permutations
from math import isclose
from unittest import TestCase
from unittest.mock import patch

import numpy as np

from gatherx.ml.grouping import Problem
from research.rq3.benchmark import run_case
from research.rq3.cases import Case, all_cases, timing_cases
from research.rq3.exact import EXACT_MAX_PLAYERS, solve
from research.rq3.report import wilcoxon_effect


class BenchmarkTests(TestCase):
    def test_prespecified_cases_and_timing_subset(self) -> None:
        cases = all_cases()
        self.assertEqual(len({case.id for case in cases}), 360)
        self.assertEqual(sum(case.n <= EXACT_MAX_PLAYERS for case in cases), 252)
        sample = timing_cases()
        self.assertEqual(len(set(sample)), 12)
        self.assertTrue(set(sample) <= set(cases))
        self.assertEqual(sum(case.n <= EXACT_MAX_PLAYERS for case in sample), 8)
        self.assertEqual(sample[5].problem(), sample[5].problem())

    def test_integer_cp_sat_objective_matches_unequal_team_enumeration(self) -> None:
        problem = Problem((15, 16, 28, 33, 34), 2, frozenset({(0, 1), (2, 3), (0, 4)}))
        optimum = min(
            problem.score((order[:3], order[3:])).objective for order in permutations(range(5))
        )
        reference = solve(problem)
        self.assertEqual(reference.status, "OPTIMAL")
        self.assertEqual(reference.bound, optimum)
        self.assertIsNotNone(reference.solution)
        self.assertEqual(reference.solution.score.objective, optimum)

    def test_wilcoxon_direction_and_ties(self) -> None:
        test = wilcoxon_effect(np.array([0.0, 1.0, 2.0, -2.0, 4.0]))
        self.assertEqual(test["ties"], 1)
        self.assertEqual(test["nonzero"], 4)
        self.assertEqual(test["w"], 2.5)
        self.assertTrue(isclose(test["rank_biserial"], 0.5))
        self.assertIsNone(wilcoxon_effect(np.zeros(5))["p"])

    def test_optimal_bound_uses_the_integer_certificate(self) -> None:
        # The solver's floating bound for this case is 615.9999999999995.
        reference = solve(Case(4, 2, "bimodal", 0, 1004).problem())
        self.assertEqual(reference.status, "OPTIMAL")
        self.assertEqual(reference.bound, 616)

    def test_run_case_keeps_both_variants_and_equal_random_budget(self) -> None:
        with patch("research.rq3.benchmark.EVALUATION_CAP", 90):
            result = run_case(timing_cases()[0])
        methods = [row["method"] for row in result["runs"]]
        self.assertEqual(methods.count("cp_sat"), 1)
        for method in ("ga_snake", "ga_unseeded", "random_budget"):
            evaluations = [row["evaluations"] for row in result["runs"] if row["method"] == method]
            self.assertEqual(evaluations, [90] * 5)
