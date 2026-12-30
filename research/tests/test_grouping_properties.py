"""Hypothesis checks in the independent research test group."""

from fractions import Fraction
from itertools import combinations
from random import Random
from unittest import TestCase

from hypothesis import given, settings
from hypothesis import strategies as st
from hypothesis.strategies import DrawFn

from gatherx.ml.grouping import Problem, _cross, genetic, random_search, snake


@st.composite
def problems(draw: DrawFn) -> Problem:
    n = draw(st.integers(min_value=2, max_value=12))
    k = draw(st.integers(min_value=2, max_value=n))
    ratings = draw(st.lists(st.integers(min_value=-5, max_value=40), min_size=n, max_size=n))
    pairs = draw(st.sets(st.sampled_from(list(combinations(range(n), 2))), max_size=20))
    return Problem(tuple(ratings), k, frozenset(pairs))


class GroupingProperties(TestCase):
    @settings(max_examples=100, derandomize=True, database=None, deadline=None)
    @given(problem=problems(), seed=st.integers(min_value=0, max_value=2**32 - 1))
    def test_inv14_all_methods_assign_exactly_once(self, problem: Problem, seed: int) -> None:
        snake_result = snake(problem)
        first, best_random = random_search(problem, seed, 10)
        seeded = genetic(problem, seed, snake_seed=True, evaluation_budget=160)
        unseeded = genetic(problem, seed, snake_seed=False, evaluation_budget=160)
        self.assertEqual((seeded.evaluations, unseeded.evaluations), (160, 160))
        self.assertLessEqual(seeded.best.score.objective, snake_result.score.objective)
        self.assertLessEqual(best_random.score.objective, first.score.objective)
        for result in (snake_result, first, best_random, seeded.best, unseeded.best):
            self.assertEqual(tuple(map(len, result.teams)), problem.sizes)
            self.assertEqual(
                sorted(player for team in result.teams for player in team),
                list(range(len(problem.ratings))),
            )
            self.assertEqual(problem.score(result.teams), result.score)

    @settings(max_examples=100, derandomize=True, database=None, deadline=None)
    @given(problem=problems(), seed=st.integers(min_value=0, max_value=2**32 - 1))
    def test_order_crossover_and_delta_scoring(self, problem: Problem, seed: int) -> None:
        rng = Random(seed)
        players = list(range(len(problem.ratings)))
        left = tuple(rng.sample(players, len(players)))
        right = tuple(rng.sample(players, len(players)))
        genome = _cross(left, right, rng)
        self.assertEqual(sorted(genome), players)
        teams = problem._decode(genome)
        a, b = rng.sample(range(problem.team_count), 2)
        i, j = rng.choice(teams[a]), rng.choice(teams[b])
        mutated = list(teams)
        mutated[a] = tuple(j if value == i else value for value in teams[a])
        mutated[b] = tuple(i if value == j else value for value in teams[b])
        after = tuple(mutated)
        delta = problem._swap(problem._totals(teams), a, b, i, j)
        self.assertEqual(problem._score(delta), problem.score(after))
        means = [
            Fraction(sum(problem.ratings[index] for index in team), len(team)) for team in after
        ]
        span = max(problem.ratings) - min(problem.ratings)
        balance = (max(means) - min(means)) / span if span else 0
        repeated = sum(
            tuple(sorted(pair)) in problem.teammate_pairs
            for team in after
            for pair in combinations(team, 2)
        )
        expected = Fraction(7, 10) * balance + Fraction(3, 10) * Fraction(
            repeated, problem.pair_count or 1
        )
        self.assertEqual(
            Fraction(problem._score(delta).objective, problem.objective_scale), expected
        )
