"""Whole-day temporal partitions shared by offline feature contracts."""

import hashlib
import json
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date
from typing import Literal

type Partition = Literal["train", "calibration", "validation", "test"]
PARTITIONS: tuple[Partition, ...] = ("train", "calibration", "validation", "test")
CUMULATIVE_PCT = (60, 75, 85)


def fingerprint(value: object) -> str:
    data = json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False)
    return hashlib.sha256(data.encode("utf-8")).hexdigest()


@dataclass(frozen=True, slots=True)
class DateSplit:
    partitions: dict[date, Partition]
    dates: dict[Partition, tuple[date, ...]]

    def ranges(self) -> dict[str, dict[str, int | str]]:
        return {
            key: {"start": days[0].isoformat(), "end": days[-1].isoformat(), "days": len(days)}
            for key, days in self.dates.items()
        }


def split_by_date(days: Iterable[date]) -> DateSplit:
    ordered = sorted(set(days))
    if len(ordered) < len(PARTITIONS):
        raise ValueError("At least four distinct eligible dates are required")
    boundaries = [0]
    for index, percent in enumerate(CUMULATIVE_PCT, start=1):
        last = len(ordered) - (len(PARTITIONS) - index)
        boundaries.append(min(last, max(boundaries[-1] + 1, len(ordered) * percent // 100)))
    boundaries.append(len(ordered))
    dates = {
        key: tuple(ordered[boundaries[index] : boundaries[index + 1]])
        for index, key in enumerate(PARTITIONS)
    }
    return DateSplit({day: key for key, subset in dates.items() for day in subset}, dates)
