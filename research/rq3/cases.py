"""Prespecified synthetic cases and a timing subset for the RQ3 benchmark."""

from dataclasses import dataclass
from itertools import combinations, product
from random import Random

from gatherx.ml.grouping import Problem

SIZES = ((4, 2), (6, 2), (8, 2), (10, 2), (12, 3), (14, 3), (16, 4), (20, 4), (24, 4), (30, 5))
RATING_REGIMES = ("equal", "spread", "bimodal")
PAIR_DENSITIES = (0, 25, 60)
CASE_SEEDS = (1001, 1002, 1003, 1004)
ALGORITHM_SEEDS = (11, 23, 42, 71, 101)
SAMPLE_KEYS = (
    (4, 2, "equal", 0),
    (6, 2, "spread", 25),
    (8, 2, "bimodal", 60),
    (10, 2, "equal", 60),
    (12, 3, "spread", 0),
    (14, 3, "bimodal", 25),
    (16, 4, "spread", 25),
    (16, 4, "bimodal", 60),
    (20, 4, "equal", 0),
    (24, 4, "bimodal", 60),
    (30, 5, "spread", 25),
    (30, 5, "bimodal", 60),
)


@dataclass(frozen=True, slots=True)
class Case:
    n: int
    k: int
    regime: str
    density: int
    seed: int

    @property
    def id(self) -> str:
        return f"n{self.n:02d}-k{self.k}-{self.regime}-d{self.density:02d}-s{self.seed}"

    def problem(self) -> Problem:
        rng = Random(f"rq3-grouping-v1/{self.id}")
        if self.regime == "equal":
            ratings = (2500,) * self.n
        elif self.regime == "spread":
            ratings = tuple(rng.randint(1500, 3500) for _ in range(self.n))
        else:
            low = [rng.randint(1600, 2200) for _ in range(self.n // 2)]
            high = [rng.randint(2900, 3500) for _ in range(self.n - len(low))]
            ratings = tuple(rng.sample(low + high, self.n))
        pairs = list(combinations(range(self.n), 2))
        history = frozenset(rng.sample(pairs, round(len(pairs) * self.density / 100)))
        return Problem(ratings, self.k, history)


def all_cases() -> list[Case]:
    return [
        Case(n, k, regime, density, seed)
        for (n, k), regime, density, seed in product(
            SIZES, RATING_REGIMES, PAIR_DENSITIES, CASE_SEEDS
        )
    ]


def timing_cases() -> list[Case]:
    return [Case(n, k, regime, density, CASE_SEEDS[0]) for n, k, regime, density in SAMPLE_KEYS]
