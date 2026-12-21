"""Validate a local Medical Appointment No Shows CSV and print aggregate evidence."""

import argparse
import csv
import hashlib
import json
import sys
from collections import Counter
from collections.abc import Collection, Iterator
from dataclasses import dataclass
from datetime import date, datetime, time
from io import StringIO
from pathlib import Path

PROFILE = "kaggle/joniarroba/noshowappointments/v5"
REQUIRED = {"AppointmentID", "ScheduledDay", "AppointmentDay", "No-show"}
LABELS = {"yes": "no_show", "no": "attended", "": "unknown", "unknown": "unknown"}


@dataclass(frozen=True)
class Booking:
    appointment_id: str
    day: date
    lead_days: int
    label: str


def _parse_booking(
    appointment_id: str, scheduled: str, appointment: str, outcome: str, seen: set[str]
) -> Booking | str:
    number = appointment_id.strip().lstrip("0")
    if not number.isascii() or not number.isdecimal():
        return "invalid_appointment_id"
    if number in seen:
        return "duplicate_appointment_id"
    try:
        scheduled_at = datetime.fromisoformat(scheduled.strip())
        appointment_at = datetime.fromisoformat(appointment.strip())
    except ValueError:
        return "invalid_date"
    if scheduled_at.tzinfo is None or appointment_at.time() != time.min:
        return "invalid_date"
    day = appointment_at.date()
    lead_days = (day - scheduled_at.date()).days
    if lead_days < 0:
        return "appointment_before_booking"
    label = LABELS.get(outcome.strip().lower())
    if label is None:
        return "invalid_label"
    seen.add(number)
    return Booking(number, day, lead_days, label)


def read_bookings(
    raw: bytes, additional_fields: Collection[str] = ()
) -> Iterator[tuple[dict[str, str], Booking | str]]:
    source = StringIO(raw.decode("utf-8-sig"), newline="")
    reader = csv.DictReader(source, strict=True)
    fields = reader.fieldnames or []
    required = REQUIRED.union(additional_fields)
    if not required.issubset(fields):
        raise ValueError("CSV is missing required appointment columns")
    if len(set(fields)) != len(fields):
        raise ValueError("CSV contains duplicate column names")

    seen: set[str] = set()
    for row in reader:
        if None in row or any(row[key] is None for key in required):
            yield row, "malformed_row"
        else:
            yield (
                row,
                _parse_booking(
                    row["AppointmentID"],
                    row["ScheduledDay"],
                    row["AppointmentDay"],
                    row["No-show"],
                    seen,
                ),
            )


def validate_csv(raw: bytes) -> dict[str, object]:
    accepted = 0
    dates: set[date] = set()
    labels = Counter({"attended": 0, "no_show": 0, "unknown": 0})
    lead_times = Counter({"same_day": 0, "advance": 0})
    rejected: Counter[str] = Counter()
    for _, booking in read_bookings(raw):
        if isinstance(booking, str):
            rejected[booking] += 1
            continue
        accepted += 1
        dates.add(booking.day)
        labels[booking.label] += 1
        lead_times["same_day" if booking.lead_days == 0 else "advance"] += 1

    if not accepted:
        raise ValueError("CSV contains no valid appointment rows")
    return {
        "profile": PROFILE,
        "validator_version": "1.0.0",
        "input_sha256": hashlib.sha256(raw).hexdigest(),
        "appointment_precision": "date",
        "appointment_days": {"first": min(dates).isoformat(), "last": max(dates).isoformat()},
        "booking_lead_days": dict(lead_times),
        "labels": dict(labels),
        "rows": {
            "read": accepted + rejected.total(),
            "accepted": accepted,
            "supervised": labels["attended"] + labels["no_show"],
            "rejected": dict(rejected),
        },
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("csv", help="Path to a local CSV file, or - to read standard input.")
    args = parser.parse_args()
    try:
        raw = sys.stdin.buffer.read() if args.csv == "-" else Path(args.csv).read_bytes()
        report = validate_csv(raw)
    except OSError as exc:
        parser.error(f"could not read input ({exc.strerror})")
    except UnicodeDecodeError:
        parser.error("input must be UTF-8 CSV")
    except csv.Error:
        parser.error("invalid CSV structure")
    except ValueError as exc:
        parser.error(str(exc))
    print(json.dumps(report, sort_keys=True, indent=2))


if __name__ == "__main__":
    main()
