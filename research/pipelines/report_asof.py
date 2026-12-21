"""Print an aggregate-only integrity report for the T-6.03 feature contracts."""

import argparse
import json
from collections import Counter
from dataclasses import asdict, fields
from datetime import datetime
from hashlib import sha256
from pathlib import Path
from typing import cast

from research.pipelines.kaggle_asof import prepare
from research.pipelines.synthetic_asof import (
    HORIZONS,
    ActivityRevision,
    FeatureValues,
    LabelEvent,
    RsvpEvent,
    SyntheticHistory,
)
from research.pipelines.temporal_split import CUMULATIVE_PCT, PARTITIONS, fingerprint
from research.simulation.generate import SimulationConfig, Tables, generate_dataset

KAGGLE_V5_SHA256 = "9132d3e7d0246617df9041d3764f20ad6f08e7b0d9f0997fa254fc5e52eda27d"
CONTRACT_VERSION = "t-6.03-as-of-v1"


def synthetic_history(tables: Tables) -> SyntheticHistory:
    return SyntheticHistory(
        (
            ActivityRevision(
                id=str(row["id"]),
                known_at=datetime.fromisoformat(str(row["published_at"])),
                starts_at=datetime.fromisoformat(str(row["starts_at"])),
                ends_at=datetime.fromisoformat(str(row["ends_at"])),
                category=str(row["category"]),
                min_players=int(row["min_players"]),
                max_players=int(row["max_players"]),
                fee_minor_units=int(row["fee_minor_units"]),
            )
            for row in tables["activities"]
        ),
        (
            RsvpEvent(
                id=str(row["id"]),
                activity_id=str(row["activity_id"]),
                participant_id=str(row["participant_id"]),
                known_at=datetime.fromisoformat(str(row["confirmed_at"])),
                status=str(row["status"]),
            )
            for row in tables["rsvps"]
        ),
        (
            LabelEvent(
                rsvp_id=str(row["rsvp_id"]),
                known_at=datetime.fromisoformat(str(row["created_at"])),
                label=str(row["label"]),
                source=str(row["source"]),
                revision=int(row["label_version"]),
            )
            for row in tables["attendance_labels"]
        ),
    )


def verify_synthetic(seed: int) -> dict[str, object]:
    dataset = generate_dataset(SimulationConfig(seed=seed))
    history = synthetic_history(cast(Tables, dataset["tables"]))
    split, samples, excluded = history.samples()
    counts = Counter((row.partition, row.snapshot.horizon) for row in samples)
    return {
        "source": dataset["manifest"],
        "calendar": "Asia/Kuala_Lumpur",
        "date_ranges": split.ranges(),
        "rows_by_partition": {
            name: {str(horizon): counts[name, horizon] for horizon in HORIZONS}
            for name in PARTITIONS
        },
        "excluded_snapshots": excluded,
        "features": [column.name for column in fields(FeatureValues)],
        "partition_hash": fingerprint(
            [
                (
                    row.snapshot.booking_id,
                    row.snapshot.horizon,
                    row.snapshot.cutoff.isoformat(),
                    row.partition,
                )
                for row in samples
            ]
        ),
        "features_hash": fingerprint([asdict(row.snapshot.features) for row in samples]),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("kaggle", type=Path)
    parser.add_argument("--seed", type=int, default=42)
    args = parser.parse_args()
    raw = args.kaggle.read_bytes()
    checksum = sha256(raw).hexdigest()
    if checksum != KAGGLE_V5_SHA256:
        parser.error("Kaggle file does not match the validated T-6.02 v5 checksum")
    configuration = {
        "feature_contract_version": CONTRACT_VERSION,
        "cumulative_split_percentages": CUMULATIVE_PCT,
        "kaggle_full_day_label_embargo": 1,
        "synthetic_seed": args.seed,
        "synthetic_horizons_hours": HORIZONS,
    }
    print(
        json.dumps(
            {
                "configuration": configuration,
                "configuration_sha256": fingerprint(configuration),
                "kaggle": {"source_sha256": checksum, **prepare(raw).report()},
                "synthetic": verify_synthetic(args.seed),
            },
            indent=2,
            sort_keys=True,
            allow_nan=False,
        )
    )


if __name__ == "__main__":
    main()
