"""Ratings from match results: OpenSkill's Plackett-Luce model with its defaults (§13.4)."""

from collections.abc import Sequence
from typing import NamedTuple

from openskill.models import PlackettLuce


class Rating(NamedTuple):
    mu: float
    sigma: float


def rate(teams: Sequence[Sequence[Rating]], places: Sequence[int]) -> list[list[Rating]]:
    """Everybody's rating after one result. A lower place is better, and teams may share one."""
    model = PlackettLuce()
    rated = model.rate(
        [[model.rating(mu, sigma) for mu, sigma in team] for team in teams],
        ranks=[float(place) for place in places],
    )
    return [[Rating(player.mu, player.sigma) for player in team] for team in rated]
