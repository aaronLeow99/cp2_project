"""OR-Tools reference solver for the same integer-scaled grouping score."""

from dataclasses import dataclass
from math import floor

from ortools.sat.python import cp_model

from gatherx.ml.grouping import Grouping, Problem

SOLVER_SEED = 42
SOLVER_TIMEOUT_SECONDS = 10.0
EXACT_MAX_PLAYERS = 16


@dataclass(frozen=True, slots=True)
class Reference:
    status: str
    bound: int | None
    solution: Grouping | None


def solve(problem: Problem) -> Reference:
    n = len(problem.ratings)
    if n > EXACT_MAX_PLAYERS:
        raise ValueError("Reference instances are limited to 16 players")
    model = cp_model.CpModel()
    assigned = [
        [model.new_bool_var(f"p{i}_t{t}") for t in range(problem.team_count)] for i in range(n)
    ]
    for player in assigned:
        model.add_exactly_one(player)

    rated_means = []
    min_rating, max_rating = min(problem.ratings), max(problem.ratings)
    mean_scale = problem.sizes[0] * problem.mean_factors[0]
    for team, (size, factor) in enumerate(zip(problem.sizes, problem.mean_factors)):
        members = [entry[team] for entry in assigned]
        model.add(sum(members) == size)
        mean = model.new_int_var(min_rating * mean_scale, max_rating * mean_scale, f"mean{team}")
        model.add(
            mean
            == factor * sum(rating * member for rating, member in zip(problem.ratings, members))
        )
        rated_means.append(mean)
    weakest = model.new_int_var(min_rating * mean_scale, max_rating * mean_scale, "weakest")
    strongest = model.new_int_var(min_rating * mean_scale, max_rating * mean_scale, "strongest")
    model.add_min_equality(weakest, rated_means)
    model.add_max_equality(strongest, rated_means)

    repeats = []
    for i, j in sorted({tuple(sorted(pair)) for pair in problem.teammate_pairs}):
        for team in range(problem.team_count):
            together = model.new_bool_var(f"p{i}_p{j}_t{team}")
            model.add_min_equality(together, [assigned[i][team], assigned[j][team]])
            repeats.append(together)
    objective = model.new_int_var(0, problem.objective_scale, "objective")
    model.add(
        objective
        == problem.balance_weight * (strongest - weakest) + problem.repeat_weight * sum(repeats)
    )
    model.minimize(objective)
    solver = cp_model.CpSolver()
    solver.parameters.num_workers = 1
    solver.parameters.random_seed = SOLVER_SEED
    solver.parameters.max_time_in_seconds = SOLVER_TIMEOUT_SECONDS
    status = solver.solve(model)
    label = solver.status_name(status)
    if status in (cp_model.MODEL_INVALID, cp_model.INFEASIBLE):
        raise RuntimeError(f"Valid grouping instance returned {label}")
    # A timeout exposes a floating-point lower bound. Round down conservatively.
    bound = max(0, floor(solver.best_objective_bound))
    if status == cp_model.UNKNOWN:
        return Reference(label, bound, None)
    if status not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        raise RuntimeError(f"Unexpected reference solver status {label}")
    teams = tuple(
        tuple(i for i, entry in enumerate(assigned) if solver.boolean_value(entry[team]))
        for team in range(problem.team_count)
    )
    score = problem.score(teams)
    if score.objective != solver.value(objective):
        raise RuntimeError("CP-SAT and the common objective disagree")
    if status == cp_model.OPTIMAL:
        # The integer variable is exact. The floating-point bound can sit one ULP below it.
        bound = score.objective
    elif bound > score.objective:
        raise RuntimeError("CP-SAT lower bound exceeds its feasible objective")
    return Reference(label, bound, Grouping(teams, score))
