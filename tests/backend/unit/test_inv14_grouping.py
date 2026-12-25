from fractions import Fraction
from itertools import combinations, permutations
from math import comb
from random import Random
from unittest import TestCase

from gatherx.ml.grouping import Problem, Teams, genetic, hill_climb, random_search, snake


def oracle(problem: Problem, teams: Teams) -> Fraction:
    means = [Fraction(sum(problem.ratings[i] for i in team), len(team)) for team in teams]
    span = max(problem.ratings) - min(problem.ratings)
    balance = (max(means) - min(means)) / span if span else Fraction(0)
    pairs = {frozenset(pair) for pair in problem.teammate_pairs}
    repeated = sum(frozenset(pair) in pairs for team in teams for pair in combinations(team, 2))
    within_team = sum(comb(len(team), 2) for team in teams)
    return Fraction(7, 10) * balance + Fraction(3, 10) * Fraction(repeated, within_team or 1)


class GroupingTests(TestCase):
    def test_inv14_unequal_sizes_and_integer_objective_match_independent_enumeration(self) -> None:
        problem = Problem((10, 10, 20, 23, 30), 2, frozenset({(4, 0), (1, 2)}))
        self.assertEqual(problem.sizes, (3, 2))
        for assignment in permutations(range(5)):
            teams = (assignment[:3], assignment[3:])
            actual = problem.score(teams)
            self.assertEqual(
                Fraction(actual.objective, problem.objective_scale), oracle(problem, teams)
            )

    def test_inv14_swap_delta_matches_full_scoring_for_every_cross_team_swap(self) -> None:
        problem = Problem((10, 11, 20, 23, 30), 2, frozenset({(0, 2), (0, 3), (1, 3), (4, 0)}))
        for assignment in permutations(range(5)):
            teams = (assignment[:3], assignment[3:])
            totals = problem._totals(teams)
            for left in range(3):
                for right in range(3, 5):
                    swapped = list(assignment)
                    swapped[left], swapped[right] = swapped[right], swapped[left]
                    delta = problem._swap(totals, 0, 1, assignment[left], assignment[right])
                    self.assertEqual(
                        delta, problem._totals((tuple(swapped[:3]), tuple(swapped[3:])))
                    )

    def test_levels_as_1_2_3_or_20_25_30_give_the_same_teams(self) -> None:
        """The score divides by the highest minus the lowest rating (ADR 0030 decision 3)."""
        for n, k in ((4, 2), (7, 2), (10, 3), (13, 4), (22, 2), (30, 5)):
            for seed in (11, 23, 42):
                rng = Random(seed)
                levels = [rng.randint(1, 3) for _ in range(n)]
                pairs = list(combinations(range(n), 2))
                history = frozenset(rng.sample(pairs, len(pairs) // 4))
                small = Problem(tuple(levels), k, history)
                # Thousandths, as ratings are given online.
                large = Problem(tuple(15_000 + 5_000 * level for level in levels), k, history)
                self.assertEqual(snake(small).teams, snake(large).teams)
                found = hill_climb(small, seed, evaluation_budget=2_000)
                again = hill_climb(large, seed, evaluation_budget=2_000)
                self.assertEqual(found.best.teams, again.best.teams)
                self.assertEqual(
                    Fraction(found.best.score.objective, small.objective_scale),
                    Fraction(again.best.score.objective, large.objective_scale),
                )

    def test_inv14_ga_variants_keep_feasible_assignments_and_respect_the_same_budget(self) -> None:
        problem = Problem((20, 20, 19, 17, 33, 34, 36), 3, frozenset({(1, 5), (1, 6), (3, 2)}))
        baseline = snake(problem)
        for include_snake in (True, False):
            result = genetic(problem, 23, snake_seed=include_snake, evaluation_budget=165)
            self.assertEqual(
                result, genetic(problem, 23, snake_seed=include_snake, evaluation_budget=165)
            )
            self.assertEqual((result.evaluations, result.generations), (165, 2))
            self.assertEqual(result.best.score, problem.score(result.best.teams))
            self.assertEqual(
                Fraction(result.best.score.objective, problem.objective_scale),
                oracle(problem, result.best.teams),
            )
            self.assertEqual(result.convergence[0][0], 1)
            self.assertTrue(
                all(
                    after[1] < before[1]
                    for before, after in zip(result.convergence, result.convergence[1:])
                )
            )
            if include_snake:
                self.assertEqual(result.convergence[0], (1, baseline.score.objective))
                self.assertLessEqual(result.best.score.objective, baseline.score.objective)

    def test_inv14_unseeded_initial_population_excludes_the_snake_partition(self) -> None:
        problem = Problem((10, 17, 24, 41), 2, frozenset({(0, 3), (1, 2)}))
        outcome = genetic(problem, 11, snake_seed=False, generation_limit=0)
        self.assertNotEqual(
            {frozenset(team) for team in outcome.best.teams},
            {frozenset(team) for team in snake(problem).teams},
        )
        self.assertEqual(outcome.evaluations, 80)

    def test_inv14_fixed_seed_properties_over_a_range_of_rosters(self) -> None:
        rng = Random(101)
        for n in range(1, 25):
            for k in {1, (n + 1) // 2, n}:
                pairs = frozenset(pair for pair in combinations(range(n), 2) if rng.random() < 0.5)
                problem = Problem(tuple(rng.randrange(1, 6) for _ in range(n)), k, pairs)
                first, best = random_search(problem, 11, evaluations=12)
                self.assertLessEqual(best.score.objective, first.score.objective)
                self.assertEqual(first, random_search(problem, 11, evaluations=1)[0])
                for outcome in (first, best, snake(problem)):
                    self.assertEqual(outcome.score, problem.score(outcome.teams))

    def test_inv14_zero_terms_and_invalid_assignments(self) -> None:
        equal = Problem((20, 20, 20), 2, frozenset({(0, 1)}))
        score = equal.score(((0, 1), (2,)))
        self.assertEqual(score.spread, 0)
        self.assertEqual(Fraction(score.objective, equal.objective_scale), Fraction(3, 10))
        singleton = Problem((20,), 1)
        self.assertEqual(
            genetic(singleton, 11, snake_seed=False, generation_limit=1).best.score.objective, 0
        )
        with self.assertRaises(ValueError):
            equal.score(((1, 1), (2,)))
        with self.assertRaises(ValueError):
            equal.score(((1,), (0, 2)))
        with self.assertRaises(ValueError):
            Problem((0,), 2)
        with self.assertRaises(ValueError):
            Problem((0,), 1, frozenset({(0, 0)}))
