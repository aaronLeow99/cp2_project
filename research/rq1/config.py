"""Frozen T-6.08 protocol constants. Change them only before the freeze stage runs."""

from dataclasses import asdict, dataclass
from datetime import UTC, datetime, timedelta, timezone

PROTOCOL_VERSION = "t-6.08-rq1-v1"
SEEDS = (6081, 6082, 6083)
K = 10
LABEL_WINDOW = timedelta(hours=24)
CANDIDATE_CAP = 200
MALAYSIA = timezone(timedelta(hours=8))

# Whole Malaysia calendar days. Day 0 is the first request day.
REQUEST_DAYS = 120
FOLD_NAMES = ("development", "validation", "test")
FOLD_PCT = (60, 20, 20)
WARMUP_DAYS = 28
FOLLOW_UP_DAYS = 2
FIRST_DAY = datetime(2026, 1, 5, tzinfo=MALAYSIA)  # a Monday

BOOTSTRAP_DRAWS = 2_000
BOOTSTRAP_SEED = 20_260_621

# Normalisation rules chosen on validation (system_design §11.1 weights and λ stay fixed).
DISTANCE_SCALES_KM = (3.0, 6.0, 12.0)
SOCIAL_SATURATIONS = (2, 4)
URGENCY_HOURS = (48.0, 168.0)

CATEGORIES = ("futsal", "badminton", "board-games", "running", "basketball", "cycling")


@dataclass(frozen=True)
class SimConfig:
    """Scale and mechanisms of the world. Latent values never appear in the observed data."""

    users: int = 600
    activities: int = 600
    areas: int = 12
    venues: int = 36
    visit_rate_per_day: float = 0.35
    cold_start_share: float = 0.20
    friends_per_user: int = 4
    outside_utility: float = 5.0
    withdrawal_rate: float = 0.06
    activity_cancel_rate: float = 0.04
    capacity_raise_rate: float = 0.08
    pin_change_rate: float = 0.15
    move_rate: float = 0.05
    skill_missing_rate: float = 0.15
    unknown_outcome_rate: float = 0.12


def day_start(day: int) -> datetime:
    return (FIRST_DAY + timedelta(days=day)).astimezone(UTC)


def myt_day(moment: datetime) -> int:
    """Index of the Malaysia calendar day, relative to the first request day."""
    return (moment.astimezone(MALAYSIA).date() - FIRST_DAY.date()).days


def fold_days() -> dict[str, range]:
    """Whole-day folds over the request days, cumulative 60/20/20."""
    first = REQUEST_DAYS * FOLD_PCT[0] // 100
    second = first + REQUEST_DAYS * FOLD_PCT[1] // 100
    return {
        "development": range(0, first),
        "validation": range(first, second),
        "test": range(second, REQUEST_DAYS),
    }


def fold_end(fold: str) -> datetime:
    """Labels of a fold must have matured by here: the next fold's start, or the follow-up end."""
    days = fold_days()[fold]
    follow_up = FOLLOW_UP_DAYS if fold == "test" else 0
    return day_start(days.stop + follow_up)


def sim_config_dict(config: SimConfig) -> dict[str, object]:
    return asdict(config)
