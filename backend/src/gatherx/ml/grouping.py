"""Pure, seeded grouping for the integer-scaled objective in system_design §13."""

from dataclasses import dataclass, field
from itertools import accumulate, combinations, cycle
from math import comb, lcm
from random import Random

type Teams = tuple[tuple[int, ...], ...]
type Genome = tuple[int, ...]


@dataclass(frozen=True, slots=True)
class Score:
    spread: int
    repeated: int
    objective: int


@dataclass(frozen=True, slots=True)
class Grouping:
    teams: Teams
    score: Score


@dataclass(frozen=True, slots=True)
class _Totals:
    masks: tuple[int, ...]
    ratings: tuple[int, ...]
    repeated: int


@dataclass(frozen=True, slots=True)
class Problem:
    """Participants are indices into ratings, given in a common fixed-point unit."""

    ratings: tuple[int, ...]
    team_count: int
    teammate_pairs: frozenset[tuple[int, int]] = frozenset()
    balance_tenths: int = field(default=7, kw_only=True)
    sizes: tuple[int, ...] = field(init=False)
    mean_factors: tuple[int, ...] = field(init=False)
    balance_denominator: int = field(init=False)
    pair_count: int = field(init=False)
    objective_scale: int = field(init=False)
    balance_weight: int = field(init=False)
    repeat_weight: int = field(init=False)
    _boundaries: tuple[int, ...] = field(init=False, repr=False)
    _position_teams: tuple[int, ...] = field(init=False, repr=False)
    _teammate_masks: tuple[int, ...] = field(init=False, repr=False)

    def __post_init__(self) -> None:
        n = len(self.ratings)
        if not 1 <= self.team_count <= n:
            raise ValueError("Team count must be between one and the participant count")
        if any(type(rating) is not int for rating in self.ratings):
            raise ValueError("Ratings must be fixed-point integers in a common unit")
        if type(self.balance_tenths) is not int or not 0 <= self.balance_tenths <= 10:
            raise ValueError("The balance weight must be an integer from zero to ten tenths")
        small, extra = divmod(n, self.team_count)
        sizes = (small + 1,) * extra + (small,) * (self.team_count - extra)
        mean_scale = lcm(*sizes)
        balance_denominator = max(1, mean_scale * (max(self.ratings) - min(self.ratings)))
        pair_count = sum(comb(size, 2) for size in sizes)
        scale = 10 * lcm(balance_denominator, max(1, pair_count))
        teammate_masks = [0] * n
        for a, b in self.teammate_pairs:
            if not (0 <= a < n and 0 <= b < n and a != b):
                raise ValueError("Teammate pairs must name distinct participant indices")
            teammate_masks[a] |= 1 << b
            teammate_masks[b] |= 1 << a
        object.__setattr__(self, "sizes", sizes)
        object.__setattr__(self, "mean_factors", tuple(mean_scale // size for size in sizes))
        object.__setattr__(self, "balance_denominator", balance_denominator)
        object.__setattr__(self, "pair_count", pair_count)
        object.__setattr__(self, "objective_scale", scale)
        object.__setattr__(
            self, "balance_weight", self.balance_tenths * (scale // (10 * balance_denominator))
        )
        object.__setattr__(
            self, "repeat_weight", (10 - self.balance_tenths) * (scale // (10 * max(1, pair_count)))
        )
        object.__setattr__(self, "_boundaries", (0, *accumulate(sizes)))
        object.__setattr__(
            self, "_position_teams", tuple(i for i, size in enumerate(sizes) for _ in range(size))
        )
        object.__setattr__(self, "_teammate_masks", tuple(teammate_masks))

    def score(self, teams: Teams) -> Score:
        if tuple(map(len, teams)) != self.sizes:
            raise ValueError("Assignment does not match the required team sizes")
        if sorted(player for team in teams for player in team) != list(range(len(self.ratings))):
            raise ValueError("Assignment must include each participant exactly once")
        return self._score(self._totals(teams))

    def _decode(self, genome: Genome) -> Teams:
        bounds = self._boundaries
        return tuple(genome[start:end] for start, end in zip(bounds, bounds[1:]))

    def _totals(self, teams: Teams) -> _Totals:
        masks, ratings = [], []
        repeated = 0
        for team in teams:
            mask = total = 0
            for player in team:
                repeated += (self._teammate_masks[player] & mask).bit_count()
                mask |= 1 << player
                total += self.ratings[player]
            masks.append(mask)
            ratings.append(total)
        return _Totals(tuple(masks), tuple(ratings), repeated)

    def _score(self, totals: _Totals) -> Score:
        means = [total * factor for total, factor in zip(totals.ratings, self.mean_factors)]
        spread = max(means) - min(means)
        return Score(
            spread,
            totals.repeated,
            spread * self.balance_weight + totals.repeated * self.repeat_weight,
        )

    def _swap(self, totals: _Totals, a: int, b: int, i: int, j: int) -> _Totals:
        """Update only the two teams and edges incident to the swapped participants."""
        masks = list(totals.masks)
        ratings = list(totals.ratings)
        a_remaining = masks[a] ^ (1 << i)
        b_remaining = masks[b] ^ (1 << j)
        i_edges, j_edges = self._teammate_masks[i], self._teammate_masks[j]
        repeated = totals.repeated
        repeated += (j_edges & a_remaining).bit_count() + (i_edges & b_remaining).bit_count()
        repeated -= (i_edges & a_remaining).bit_count() + (j_edges & b_remaining).bit_count()
        masks[a], masks[b] = a_remaining | (1 << j), b_remaining | (1 << i)
        difference = self.ratings[j] - self.ratings[i]
        ratings[a] += difference
        ratings[b] -= difference
        return _Totals(tuple(masks), tuple(ratings), repeated)


def snake(problem: Problem) -> Grouping:
    teams: list[list[int]] = [[] for _ in problem.sizes]
    order = sorted(range(len(problem.ratings)), key=lambda i: (-problem.ratings[i], i))
    ascending = range(problem.team_count)
    seats = cycle((*ascending, *reversed(ascending)))
    for player in order:
        team = next(team for team in seats if len(teams[team]) < problem.sizes[team])
        teams[team].append(player)
    assignment = tuple(tuple(team) for team in teams)
    return Grouping(assignment, problem.score(assignment))


def random_search(
    problem: Problem, seed: int, evaluations: int, *, trace: list[tuple[int, int]] | None = None
) -> tuple[Grouping, Grouping]:
    """Return the first random partition and the best from the same seeded stream."""
    if evaluations < 1:
        raise ValueError("Random search needs at least one evaluation")
    rng = Random(seed)
    players = range(len(problem.ratings))

    def draw() -> Grouping:
        teams = problem._decode(tuple(rng.sample(players, len(players))))
        return Grouping(teams, problem._score(problem._totals(teams)))

    first = best = draw()
    if trace is not None:
        trace.append((1, first.score.objective))
    for evaluation in range(2, evaluations + 1):
        candidate = draw()
        if candidate.score.objective < best.score.objective:
            best = candidate
            if trace is not None:
                trace.append((evaluation, best.score.objective))
    return first, best


@dataclass(frozen=True, slots=True)
class GeneticResult:
    best: Grouping
    evaluations: int
    generations: int
    convergence: tuple[tuple[int, int], ...]


@dataclass(frozen=True, slots=True)
class _Candidate:
    genome: Genome
    totals: _Totals
    score: Score


@dataclass(frozen=True, slots=True)
class HillClimbResult:
    best: Grouping
    evaluations: int
    restarts: int
    convergence: tuple[tuple[int, int], ...]


def hill_climb(problem: Problem, seed: int, *, evaluation_budget: int) -> HillClimbResult:
    """Climb from snake with cross-team swaps and restart from the best seen."""
    if evaluation_budget < 1:
        raise ValueError("Hill climbing needs at least one evaluation")
    baseline = snake(problem)
    genome = tuple(player for team in baseline.teams for player in team)
    best = current = _Candidate(genome, problem._totals(baseline.teams), baseline.score)
    team_at = problem._position_teams
    neighbors = [(i, j) for i, j in combinations(range(len(genome)), 2) if team_at[i] != team_at[j]]
    rng = Random(seed)
    trace = [(1, baseline.score.objective)]
    evaluations, restarts = 1, 0

    def swap(genome: list[int], totals: _Totals, i: int, j: int) -> _Totals:
        totals = problem._swap(totals, team_at[i], team_at[j], genome[i], genome[j])
        genome[i], genome[j] = genome[j], genome[i]
        return totals

    while neighbors and evaluations < evaluation_budget:
        for i, j in neighbors:
            changed = list(current.genome)
            totals = swap(changed, current.totals, i, j)
            score = problem._score(totals)
            evaluations += 1
            if score.objective < current.score.objective:
                current = _Candidate(tuple(changed), totals, score)
                break
            if evaluations == evaluation_budget:
                break
        else:
            changed, totals = list(best.genome), best.totals
            for i, j in rng.sample(neighbors, min(2, len(neighbors))):
                totals = swap(changed, totals, i, j)
            current = _Candidate(tuple(changed), totals, problem._score(totals))
            evaluations += 1
            restarts += 1
        if current.score.objective < best.score.objective:
            best = current
            trace.append((evaluations, best.score.objective))
    return HillClimbResult(
        Grouping(problem._decode(best.genome), best.score), evaluations, restarts, tuple(trace)
    )


def _cross(left: Genome, right: Genome, rng: Random) -> Genome:
    start, end = sorted(rng.sample(range(len(left) + 1), 2))
    middle = left[start:end]
    keep = set(middle)
    fill = tuple(player for player in right[end:] + right[:end] if player not in keep)
    return fill[len(left) - end :] + middle + fill[: len(left) - end]


def genetic(
    problem: Problem,
    seed: int,
    *,
    snake_seed: bool,
    evaluation_budget: int = 16_000,
    generation_limit: int = 200,
) -> GeneticResult:
    population_size, elite_count = 80, 2
    if evaluation_budget < population_size or generation_limit < 0:
        raise ValueError(
            "Budget must fit the initial population and generation limit must be valid"
        )

    rng = Random(seed)
    players = range(len(problem.ratings))
    base = snake(problem).teams
    snake_totals = problem._totals(base)
    snake_partition = sorted(snake_totals.masks)
    has_alternative = 1 < problem.team_count < len(players)
    population = []
    trace: list[tuple[int, int]] = []
    best: _Candidate | None = None
    evaluations = 0

    def evaluated(genome: Genome, totals: _Totals) -> _Candidate:
        nonlocal best, evaluations
        candidate = _Candidate(genome, totals, problem._score(totals))
        evaluations += 1
        if best is None or candidate.score.objective < best.score.objective:
            best = candidate
            trace.append((evaluations, candidate.score.objective))
        return candidate

    for index in range(population_size):
        while True:
            genome = tuple(rng.sample(players, len(players)))
            totals = problem._totals(problem._decode(genome))
            if not has_alternative or sorted(totals.masks) != snake_partition:
                break
        if index == 0 and snake_seed:
            genome = tuple(player for team in base for player in team)
            totals = snake_totals
        population.append(evaluated(genome, totals))

    def objective(candidate: _Candidate) -> int:
        return candidate.score.objective

    generation = 0
    while evaluations < evaluation_budget and generation < generation_limit:
        next_population = sorted(population, key=objective)[:elite_count]
        for _ in range(min(population_size - elite_count, evaluation_budget - evaluations)):
            parent = min(rng.sample(population, 3), key=objective)
            genome, totals = parent.genome, parent.totals
            if rng.random() < 0.90:
                other = min(rng.sample(population, 3), key=objective)
                genome = _cross(genome, other.genome, rng)
                totals = problem._totals(problem._decode(genome))
            if problem.team_count > 1 and rng.random() < 0.15:
                i = rng.randrange(len(players))
                a = problem._position_teams[i]
                j = rng.randrange(len(players) - problem.sizes[a])
                if j >= problem._boundaries[a]:
                    j += problem.sizes[a]
                b = problem._position_teams[j]
                totals = problem._swap(totals, a, b, genome[i], genome[j])
                changed = list(genome)
                changed[i], changed[j] = changed[j], changed[i]
                genome = tuple(changed)
            next_population.append(evaluated(genome, totals))
        generation += 1
        population = next_population

    assert best is not None
    return GeneticResult(
        Grouping(problem._decode(best.genome), best.score), evaluations, generation, tuple(trace)
    )
