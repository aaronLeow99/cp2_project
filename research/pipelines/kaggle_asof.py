"""Prepare the day-resolution Kaggle comparison without exporting source rows."""

from bisect import bisect_left
from collections import Counter, defaultdict
from dataclasses import asdict, dataclass, fields
from datetime import date, timedelta
from decimal import Decimal, InvalidOperation
from itertools import accumulate

from research.pipelines.temporal_split import (
    PARTITIONS,
    DateSplit,
    Partition,
    fingerprint,
    split_by_date,
)
from research.pipelines.validate_kaggle_noshow import Booking, read_bookings

ONE_DAY = timedelta(days=1)
SUPPLEMENTAL_COLUMNS = (
    "Gender",
    "Age",
    "Neighbourhood",
    "Scholarship",
    "Hipertension",
    "Diabetes",
    "Alcoholism",
    "Handcap",
)


@dataclass(frozen=True, slots=True)
class MainFeatures:
    lead_days: int
    scheduled_weekday: int
    appointment_weekday: int
    prior_appointments: int
    prior_no_shows: int


@dataclass(frozen=True, slots=True)
class KaggleSupplement:
    gender: str | None
    age: int | None
    neighbourhood: str | None
    scholarship: bool | None
    hypertension: bool | None
    diabetes: bool | None
    alcoholism: bool | None
    handcap: int | None


@dataclass(frozen=True, slots=True)
class Example:
    appointment_id: str
    day: date
    partition: Partition
    features: MainFeatures
    supplemental: KaggleSupplement
    no_show: bool
    historical_rate: float
    overall_rate: float


@dataclass(frozen=True, slots=True)
class Comparison:
    split: DateSplit
    examples: list[Example]
    passed_cutoff: int
    rejected: dict[str, int]
    after_cutoff: dict[str, int | float | None]
    sms_flags: dict[str, int]

    def report(self) -> dict[str, object]:
        return {
            "date_ranges": self.split.ranges(),
            "rows_by_partition": {
                name: sum(row.partition == name for row in self.examples) for name in PARTITIONS
            },
            "passed_cutoff": self.passed_cutoff,
            "after_cutoff": self.after_cutoff,
            "rejected": self.rejected,
            "main_features": [column.name for column in fields(MainFeatures)],
            "supplemental_additions": [column.name for column in fields(KaggleSupplement)],
            "supplemental_availability": "booking-time snapshot assumed; timestamps unavailable",
            "sms_received_source_flags": self.sms_flags,
            "partition_hash": fingerprint(
                [(row.appointment_id, row.day.isoformat(), row.partition) for row in self.examples]
            ),
            "main_features_hash": fingerprint([asdict(row.features) for row in self.examples]),
            "supplemental_additions_hash": fingerprint(
                [asdict(row.supplemental) for row in self.examples]
            ),
        }


@dataclass(frozen=True, slots=True)
class _Eligible:
    booking: Booking
    patient: Decimal
    supplemental: KaggleSupplement


@dataclass(frozen=True, slots=True)
class _History:
    days: list[date]
    cumulative_no_shows: list[int]

    @classmethod
    def build(cls, bookings: list[Booking]) -> _History:
        return cls(
            [booking.day for booking in bookings],
            list(accumulate((booking.label == "no_show" for booking in bookings), initial=0)),
        )

    def before(self, day: date) -> tuple[int, int]:
        n = bisect_left(self.days, day)
        return n, self.cumulative_no_shows[n]


def _patient_key(value: str) -> Decimal | None:
    try:
        key = Decimal(value.strip())
    except InvalidOperation:
        return None
    if not key.is_finite() or key <= 0:
        return None
    return key


def _flag(value: str) -> bool | None:
    return {"0": False, "1": True}.get(value.strip())


def _integer(value: str) -> int | None:
    value = value.strip()
    return int(value) if value.isascii() and value.isdecimal() else None


def _supplement(source: dict[str, str]) -> KaggleSupplement:
    return KaggleSupplement(
        gender=source["Gender"].strip() or None,
        age=_integer(source["Age"]),
        neighbourhood=source["Neighbourhood"].strip() or None,
        scholarship=_flag(source["Scholarship"]),
        hypertension=_flag(source["Hipertension"]),
        diabetes=_flag(source["Diabetes"]),
        alcoholism=_flag(source["Alcoholism"]),
        handcap=_integer(source["Handcap"]),
    )


def prepare(raw: bytes) -> Comparison:
    rejected: Counter[str] = Counter()
    after_cutoff: Counter[str] = Counter()
    sms_flags: Counter[str] = Counter()
    eligible: list[_Eligible] = []
    valid = 0
    for source, booking in read_bookings(raw, ("PatientId", "SMS_received", *SUPPLEMENTAL_COLUMNS)):
        if isinstance(booking, str):
            rejected[booking] += 1
            continue
        valid += 1
        sms = _flag(source["SMS_received"])
        sms_flags["unknown" if sms is None else "sent" if sms else "not_sent"] += 1
        if booking.lead_days == 0:
            after_cutoff[booking.label] += 1
            continue
        if (patient := _patient_key(source["PatientId"])) is None:
            rejected["invalid_patient_id"] += 1
            continue
        eligible.append(_Eligible(booking, patient, _supplement(source)))

    split = split_by_date(row.booking.day for row in eligible)
    # The day after the appointment must end before the next partition's
    # first appointment day begins. Scoring uses the same date boundary.
    next_start = {
        current: split.dates[following][0] for current, following in zip(PARTITIONS, PARTITIONS[1:])
    }
    retained: list[_Eligible] = []
    training: list[Booking] = []
    history_by_patient: defaultdict[Decimal, list[Booking]] = defaultdict(list)
    for row in sorted(eligible, key=lambda item: (item.booking.day, item.booking.appointment_id)):
        booking = row.booking
        partition = split.partitions[booking.day]
        if booking.label == "unknown":
            rejected["unknown_label"] += 1
        elif partition in next_start and booking.day + ONE_DAY >= next_start[partition]:
            rejected["label_embargo"] += 1
        else:
            retained.append(row)
            if partition == "train":
                training.append(booking)
                history_by_patient[row.patient].append(booking)
    if not training:
        raise ValueError("The embargo left no eligible training outcomes")
    if {split.partitions[row.booking.day] for row in retained} != set(PARTITIONS):
        raise ValueError("A temporal partition has no eligible outcomes after the embargo")

    population = _History.build(training)
    history = {
        patient: _History.build(bookings) for patient, bookings in history_by_patient.items()
    }
    empty = _History.build([])
    examples = []
    for row in retained:
        booking = row.booking
        cutoff_day = booking.day - ONE_DAY
        prior, misses = history.get(row.patient, empty).before(cutoff_day)
        total, total_misses = population.before(cutoff_day)
        overall_rate = total_misses / total if total else 0.5
        scheduled = booking.day - timedelta(days=booking.lead_days)
        examples.append(
            Example(
                appointment_id=booking.appointment_id,
                day=booking.day,
                partition=split.partitions[booking.day],
                features=MainFeatures(
                    booking.lead_days, scheduled.weekday(), booking.day.weekday(), prior, misses
                ),
                supplemental=row.supplemental,
                no_show=booking.label == "no_show",
                historical_rate=misses / prior if prior else overall_rate,
                overall_rate=overall_rate,
            )
        )
    late = after_cutoff.total()
    labelled_late = after_cutoff["attended"] + after_cutoff["no_show"]
    return Comparison(
        split,
        examples,
        len(eligible),
        dict(rejected),
        {
            "valid_source_rows": valid,
            "rows": late,
            "share_of_valid_source_rows": late / valid,
            "known_outcomes": labelled_late,
            "no_shows": after_cutoff["no_show"],
            "no_show_rate": after_cutoff["no_show"] / labelled_late if labelled_late else None,
        },
        dict(sms_flags),
    )
