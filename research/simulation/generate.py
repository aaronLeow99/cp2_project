"""Generate the synthetic_v1 offline dataset with the Python standard library."""

import argparse
import hashlib
import json
import platform
from dataclasses import asdict, dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path
from random import Random

DATASET_VERSION = "synthetic_v1"
GENERATOR_VERSION = "1.0.0"
CATEGORIES = ("futsal", "badminton", "board-games")
FIRST_ACTIVITY = datetime(2025, 1, 1, 18, tzinfo=UTC)

type Row = dict[str, str | int | float]
type Tables = dict[str, list[Row]]


@dataclass(frozen=True)
class SimulationConfig:
    seed: int = 42
    participants: int = 200
    activities: int = 120
    unverified_rate: float = 0.12

    def __post_init__(self) -> None:
        if self.participants <= 0 or self.activities <= 0:
            raise ValueError("participant and activity counts must be positive")
        if not 0 <= self.unverified_rate <= 1:
            raise ValueError("unverified rate must be between 0 and 1")


def _sha256(value: object) -> str:
    canonical = json.dumps(value, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(canonical).hexdigest()


def generate_dataset(config: SimulationConfig) -> dict[str, object]:
    rng = Random(config.seed)
    tables: Tables = {
        "participants": [],
        "skills": [],
        "activities": [],
        "rsvps": [],
        "attendance_labels": [],
    }
    people = [f"synthetic-person-{index:05d}" for index in range(1, config.participants + 1)]
    propensity = {person: rng.uniform(0.55, 0.96) for person in people}
    for person in people:
        tables["participants"].append({"id": person})
        for category in CATEGORIES:
            self_skill = rng.randint(1, 5)
            tables["skills"].append(
                {
                    "participant_id": person,
                    "category": category,
                    "self_skill": self_skill,
                    "mu": 10 + 5 * self_skill,
                    "sigma": 8.33,
                }
            )

    for index in range(config.activities):
        activity_id = f"synthetic-activity-{index + 1:05d}"
        start = FIRST_ACTIVITY + timedelta(days=index, hours=rng.randint(-6, 2))
        end = start + timedelta(hours=rng.choice((1, 2)))
        capacity = rng.randint(min(4, config.participants), min(14, config.participants))
        tables["activities"].append(
            {
                "id": activity_id,
                "category": CATEGORIES[index % len(CATEGORIES)],
                "published_at": (start - timedelta(days=14)).isoformat(),
                "starts_at": start.isoformat(),
                "ends_at": end.isoformat(),
                "min_players": max(1, capacity // 2),
                "max_players": capacity,
                "fee_minor_units": rng.choice((0, 0, 500, 1000)),
            }
        )
        for person in rng.sample(people, rng.randint(1, capacity)):
            rsvp_id = f"synthetic-rsvp-{len(tables['rsvps']) + 1:06d}"
            lead_hours = rng.randint(1, 7 * 24)
            tables["rsvps"].append(
                {
                    "id": rsvp_id,
                    "activity_id": activity_id,
                    "participant_id": person,
                    "confirmed_at": (start - timedelta(hours=lead_hours)).isoformat(),
                    "status": "confirmed",
                }
            )
            missing = rng.random() < config.unverified_rate
            probability = propensity[person] - (0.12 if lead_hours >= 24 else 0)
            attended = rng.random() < probability
            verification_delay = rng.randrange(24 * 60)
            if missing:
                label, source = "unknown", "timeout"
                recorded_at = end + timedelta(hours=24)
            else:
                label, source = ("attended" if attended else "no_show"), "organiser"
                recorded_at = end + timedelta(minutes=verification_delay)
            tables["attendance_labels"].append(
                {
                    "rsvp_id": rsvp_id,
                    "label": label,
                    "label_version": 1,
                    "source": source,
                    "created_at": recorded_at.isoformat(),
                }
            )

    config_data = asdict(config)
    return {
        "manifest": {
            "dataset_version": DATASET_VERSION,
            "generator_version": GENERATOR_VERSION,
            "python_version": platform.python_version(),
            "config": config_data,
            "config_hash": _sha256(config_data),
            "dataset_sha256": _sha256(tables),
        },
        "tables": tables,
    }


def main() -> None:
    defaults = SimulationConfig()
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seed", type=int, default=defaults.seed)
    parser.add_argument("--participants", type=int, default=defaults.participants)
    parser.add_argument("--activities", type=int, default=defaults.activities)
    parser.add_argument("--unverified-rate", type=float, default=defaults.unverified_rate)
    parser.add_argument(
        "--output", type=Path, help="Create a new UTF-8 JSON file instead of stdout."
    )
    args = parser.parse_args()
    try:
        config = SimulationConfig(
            args.seed, args.participants, args.activities, args.unverified_rate
        )
    except ValueError as exc:
        parser.error(str(exc))
    payload = json.dumps(generate_dataset(config), indent=2, sort_keys=True)
    if args.output is None:
        print(payload)
        return
    try:
        args.output.parent.mkdir(parents=True, exist_ok=True)
        with args.output.open("x", encoding="utf-8", newline="\n") as output:
            output.write(payload + "\n")
    except OSError as exc:
        parser.error(str(exc))


if __name__ == "__main__":
    main()
