"""Normalise as-of evidence into the six §11.1 relevance signals.

The §11.1 weights and λ are fixed. Only the three scale parameters in `Rules` are chosen, on the
development and validation folds, before the test fold is evaluated.
"""

import math
from dataclasses import asdict, dataclass

from research.rq1.config import DISTANCE_SCALES_KM, SOCIAL_SATURATIONS, URGENCY_HOURS
from research.rq1.replay import Evidence

from gatherx.ml.recommend.ranker import Candidate
from gatherx.ml.recommend.weighted import Signals

PIN_WEIGHTS = {1: 1.0, 2: 0.7, 3: 0.4}


@dataclass(frozen=True)
class Rules:
    distance_scale_km: float
    social_saturation: int
    urgency_hours: float

    def as_dict(self) -> dict[str, float | int]:
        return asdict(self)


def grid() -> list[Rules]:
    return [
        Rules(distance, social, urgency)
        for distance in DISTANCE_SCALES_KM
        for social in SOCIAL_SATURATIONS
        for urgency in URGENCY_HOURS
    ]


def normalise(evidence: Evidence, candidate: Candidate, rules: Rules) -> Signals:
    pin = PIN_WEIGHTS.get(evidence.pin_position or 0, 0.0)
    interest = pin if evidence.history_share is None else 0.5 * pin + 0.5 * evidence.history_share
    skill = None
    if evidence.self_skill is not None:
        width = candidate.skill_max - candidate.skill_min
        middle = (candidate.skill_min + candidate.skill_max) / 2
        skill = max(0.0, 1 - abs(evidence.self_skill - middle) / (width / 2 + 1))
    return Signals(
        interest=interest,
        skill=skill,
        distance=math.exp(-evidence.distance_km / rules.distance_scale_km),
        time=evidence.time_share,
        social=None
        if evidence.peers is None
        else min(1.0, evidence.peers / rules.social_saturation),
        urgency=math.exp(-evidence.lead_hours / rules.urgency_hours),
    )
