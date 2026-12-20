"""Independent checks for the new search and sensitivity score."""

from itertools import combinations
from random import Random
from unittest import TestCase

from gatherx.ml.grouping import Problem, hill_climb, random_search, snake
from hypothesis import given, settings
from hypothesis import strategies as st

from research.rq3.followup_stats import holm


class BaselineTests(TestCase):
    @settings(max_examples=50, deadline=None)
    @given(
        ratings=st.tuples(*(st.integers(10, 40) for _ in range(4))),
        pairs=st.frozensets(st.sampled_from(list(combinations(range(4), 2)))),
        weight=st.sampled_from((5, 7, 9)),
        seed=st.integers(0, 1000),
    )
    def test_hill_climb_matches_four_player_oracle(self, ratings, pairs, weight, seed):
        problem = Problem(ratings, 2, pairs, balance_tenths=weight)
        oracle = []
        for left in combinations(range(4), 2):
            right = tuple(i for i in range(4) if i not in left)
            spread = abs(sum(ratings[i] for i in left) - sum(ratings[i] for i in right))
            repeated = sum(pair in pairs for pair in (left, right))
            objective = (
                weight * spread / (10 * problem.balance_denominator)
                + (10 - weight) * repeated / 20
            )
            self.assertAlmostEqual(
                problem.score((left, right)).objective / problem.objective_scale,
                objective,
            )
            oracle.append(objective)
        result = hill_climb(problem, seed, evaluation_budget=15)
        self.assertEqual(result, hill_climb(problem, seed, evaluation_budget=15))
        self.assertEqual(result.best.score, problem.score(result.best.teams))
        self.assertAlmostEqual(
            result.best.score.objective / problem.objective_scale, min(oracle)
        )
        self.assertEqual(result.evaluations, 15)
        self.assertGreater(result.restarts, 0)
        self.assertEqual(result.convergence[0], (1, snake(problem).score.objective))
        for (previous_eval, previous_score), (current_eval, current_score) in zip(
            result.convergence, result.convergence[1:]
        ):
            self.assertLess(previous_eval, current_eval)
            self.assertGreater(previous_score, current_score)

    def test_hill_climb_handles_single_team_and_single_evaluation(self):
        one_team = Problem((10, 20, 30), 1)
        self.assertEqual(hill_climb(one_team, 23, evaluation_budget=10).evaluations, 1)
        two_teams = Problem((10, 20, 30), 2)
        self.assertEqual(
            hill_climb(two_teams, 23, evaluation_budget=1).best, snake(two_teams)
        )
        with self.assertRaises(ValueError):
            hill_climb(two_teams, 23, evaluation_budget=0)

    def test_random_trace_matches_full_independent_scoring(self):
        problem = Problem((100, 150, 120, 140, 160), 2, frozenset({(1, 3)}))
        trace = []
        first, best = random_search(problem, 23, 30, trace=trace)
        rng = Random(23)
        oracle = []
        for evaluation in range(1, 31):
            genome = rng.sample(range(5), 5)
            score = problem.score((tuple(genome[:3]), tuple(genome[3:])))
            if not oracle or score.objective < oracle[-1][1]:
                oracle.append((evaluation, score.objective))
        self.assertEqual(trace, oracle)
        self.assertEqual(trace[0][1], first.score.objective)
        self.assertEqual(trace[-1][1], best.score.objective)

    def test_holm_combines_all_weights_and_reserves_empty_contrasts(self):
        self.assertEqual(
            holm([0.03, 0.01, None, 0.03, 0.9]),
            [0.12, 0.05, None, 0.12, 1.0],
        )
