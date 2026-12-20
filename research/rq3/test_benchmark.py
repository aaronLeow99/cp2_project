from itertools import permutations
from math import isclose
from unittest import TestCase
from unittest.mock import patch

import numpy as np

from gatherx.ml.grouping import Problem
from research.rq3.audit import budget_summary, exact_gaps, summarize_gaps
from research.rq3.benchmark import run_case
from research.rq3.cases import Case, all_cases, timing_cases
from research.rq3.exact import EXACT_MAX_PLAYERS, solve
from research.rq3.report import paired_case, wilcoxon_effect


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
        self.assertGreater(test["normal_p"], 0)
        self.assertFalse(test["permutation_floor_reached"])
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
        budgets = {row["method"]: row for row in budget_summary([result], 90, 200)}
        self.assertEqual(budgets["ga_unseeded"]["evaluation_cap_stops"], 5)
        self.assertEqual(budgets["ga_unseeded"]["additional_setup_objective_calls_per_run"], 1)
        self.assertEqual(budgets["cp_sat"]["candidate_evaluations_histogram"], "unlogged:1")

    def test_gap_summary_keeps_zero_optimum_misses_and_separate_seed_units(self) -> None:
        case = timing_cases()[0]
        result = {
            "objective_scale": 100,
            "runs": [
                {"method": "cp_sat", "status": "OPTIMAL", "objective": 0},
                *(
                    {"method": method, "seed": seed, "objective": score}
                    for method in ("ga_snake", "ga_unseeded")
                    for seed, score in ((11, 0), (23, 5), (42, 10))
                ),
            ],
        }
        rows = summarize_gaps(exact_gaps([result], [case]))
        all_rows = [row for row in rows if row["method"] == "ga_snake" and row["players"] == "all"]
        pooled = next(row for row in all_rows if row["seed"] == "all_seeds")
        self.assertEqual((pooled["units"], pooled["optimal_hits"], pooled["misses"]), (3, 1, 2))
        self.assertEqual(pooled["relative_undefined_zero_optimum"], 2)
        self.assertIsNone(pooled["relative_gap_pct_median"])
        middle = next(row for row in all_rows if row["level"] == "instance_median")
        self.assertEqual(middle["absolute_gap_median"], 0.05)

    def test_paired_components_use_the_same_median_objective_assignment(self) -> None:
        result = {
            "case": "example",
            "objective_scale": 100,
            "balance_denominator": 10,
            "pair_count": 10,
            "runs": [
                {"method": "snake", "objective": 40, "spread": 5, "repeated": 3},
                {"method": "ga_snake", "seed": 11, "objective": 15, "spread": 2, "repeated": 1},
                {"method": "ga_snake", "seed": 23, "objective": 20, "spread": 1, "repeated": 3},
                {"method": "ga_snake", "seed": 42, "objective": 20, "spread": 2, "repeated": 2},
            ],
        }
        pair = paired_case(result, "ga_snake")
        self.assertEqual(pair["representative_seed"], 23)
        self.assertEqual(pair["relative_improvement_pct"], 50)
        self.assertEqual(pair["balance_improvement"], 0.4)
        self.assertEqual(pair["repetition_improvement"], 0.0)
