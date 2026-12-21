"""Regression oracles for the two T-6.03 feature contracts."""

import csv
from collections.abc import Iterable
from dataclasses import fields, replace
from datetime import UTC, date, datetime, timedelta
from io import StringIO
from unittest import TestCase

from gatherx.ml.stats.poisson_binomial import expected_attendance, shortfall_probability
from research.pipelines.kaggle_asof import prepare
from research.pipelines.synthetic_asof import (
    MYT,
    ActivityRevision,
    Distance,
    FeatureValues,
    Forecast,
    LabelEvent,
    Reminder,
    RsvpEvent,
    SyntheticHistory,
)
from research.pipelines.temporal_split import PARTITIONS

DAY_ZERO = date(2016, 5, 1)
START = datetime(2025, 1, 10, 18, tzinfo=UTC)
HOUR = timedelta(hours=1)


def appointment(
    identifier: int,
    day: int,
    *,
    patient: str = "1",
    lead: int = 2,
    label: str = "No",
    sms: str = "0",
    age: str = "42",
    hypertension: str = "0",
) -> tuple[str, ...]:
    scheduled = (DAY_ZERO + timedelta(days=day - lead)).isoformat()
    booked = (DAY_ZERO + timedelta(days=day)).isoformat()
    return (
        patient,
        str(identifier),
        f"{scheduled}T23:59:59Z",
        f"{booked}T00:00:00Z",
        label,
        sms,
        "F",
        age,
        "Fictional area",
        "1",
        hypertension,
        "0",
        "0",
        "0",
    )


def kaggle_csv(rows: Iterable[tuple[str, ...]]) -> bytes:
    output = StringIO(newline="")
    writer = csv.writer(output)
    writer.writerow(
        (
            "PatientId",
            "AppointmentID",
            "ScheduledDay",
            "AppointmentDay",
            "No-show",
            "SMS_received",
            "Gender",
            "Age",
            "Neighbourhood",
            "Scholarship",
            "Hipertension",
            "Diabetes",
            "Alcoholism",
            "Handcap",
        )
    )
    writer.writerows(rows)
    return output.getvalue().encode("utf-8")


class KaggleCutoffTests(TestCase):
    def test_inv10_untimed_sms_is_descriptive_and_medical_fields_stay_supplemental(self) -> None:
        advance = [appointment(day + 1, day) for day in range(20)]
        control = prepare(kaggle_csv(advance))
        with_sms = prepare(kaggle_csv([appointment(1, 0, sms="1"), *advance[1:]]))
        altered = prepare(kaggle_csv([appointment(1, 0, age="-1", hypertension="1"), *advance[1:]]))
        self.assertEqual(control.examples, with_sms.examples)
        self.assertEqual(with_sms.sms_flags, {"sent": 1, "not_sent": 19})
        self.assertEqual(control.split, altered.split)
        self.assertEqual(
            control.report()["main_features_hash"], altered.report()["main_features_hash"]
        )
        self.assertEqual(control.report()["partition_hash"], altered.report()["partition_hash"])
        self.assertNotEqual(
            control.report()["supplemental_additions_hash"],
            altered.report()["supplemental_additions_hash"],
        )
        self.assertIsNone(altered.examples[0].supplemental.age)
        self.assertIs(altered.examples[0].supplemental.hypertension, True)

    def test_inv10_no_late_bookings_in_any_partition(self) -> None:
        advance = [appointment(day + 1, day, lead=1) for day in range(20)]
        late = [
            appointment(day + 100, day, lead=0, label="Yes" if day % 2 else "No")
            for day in range(20)
        ]
        impossible = appointment(500, 8, lead=-1, label="Yes")
        control = prepare(kaggle_csv(advance))
        result = prepare(kaggle_csv(advance + late + [impossible]))
        self.assertEqual(result.split, control.split)
        self.assertEqual(result.examples, control.examples)
        self.assertEqual({row.partition for row in result.examples}, set(PARTITIONS))
        self.assertEqual(result.rejected["appointment_before_booking"], 1)
        self.assertEqual(
            result.after_cutoff,
            {
                "valid_source_rows": 40,
                "rows": 20,
                "share_of_valid_source_rows": 0.5,
                "known_outcomes": 20,
                "no_shows": 10,
                "no_show_rate": 0.5,
            },
        )

    def test_inv10_prior_outcome_embargo_and_history_freeze(self) -> None:
        advance = [appointment(day + 1, day, patient="2") for day in range(20)]
        prior = appointment(101, 1, patient="1.2", label="Yes")
        recent = appointment(102, 6, patient="12e-1", label="Yes")
        target = appointment(103, 7, patient="1.20")
        held_out = appointment(104, 12, patient="1.2", label="Yes")
        test = appointment(105, 19, patient="1.2")
        result = prepare(kaggle_csv(advance + [prior, recent, target, held_out, test]))
        samples = {row.appointment_id: row for row in result.examples}
        self.assertEqual(samples["103"].features.prior_appointments, 1)
        self.assertEqual(samples["103"].features.prior_no_shows, 1)
        self.assertEqual(samples["103"].historical_rate, 1)
        self.assertEqual(samples["105"].features.prior_appointments, 3)
        self.assertEqual(samples["105"].features.prior_no_shows, 2)
        self.assertEqual(samples["105"].partition, "test")
        self.assertEqual(
            tuple(column.name for column in fields(samples["103"].features)),
            (
                "lead_days",
                "scheduled_weekday",
                "appointment_weekday",
                "prior_appointments",
                "prior_no_shows",
            ),
        )
        self.assertEqual(
            samples["103"],
            next(
                row
                for row in prepare(
                    kaggle_csv(
                        advance
                        + [prior, appointment(102, 6, patient="12e-1"), target, held_out, test]
                    )
                ).examples
                if row.appointment_id == "103"
            ),
        )


def activity(identifier: str, start: datetime) -> ActivityRevision:
    return ActivityRevision(identifier, start - 200 * HOUR, start, start + HOUR, "futsal", 2, 8, 0)


def reservation(
    identifier: str,
    item: ActivityRevision,
    at: datetime,
    *,
    participant: str = "member",
    status: str = "confirmed",
    is_host: bool = False,
) -> RsvpEvent:
    return RsvpEvent(identifier, item.id, participant, at, status, is_host)


class SyntheticCutoffTests(TestCase):
    def test_inv11_unknown_is_excluded_and_fold_labels_ignore_late_corrections(self) -> None:
        activities = [activity(str(day), START + timedelta(days=2 * day)) for day in range(15)]
        seats = [reservation(item.id, item, item.starts_at - 30 * HOUR) for item in activities]
        labels = [
            LabelEvent(item.id, item.ends_at + HOUR, "attended", "organiser") for item in activities
        ]
        labels[2] = replace(labels[2], label="unknown", source="timeout")
        first_calibration_cutoff = activities[9].starts_at - 24 * HOUR
        labels.append(
            replace(labels[7], known_at=first_calibration_cutoff, label="no_show", revision=2)
        )
        split, samples, excluded = SyntheticHistory(activities, seats, labels).samples()
        self.assertEqual({row.partition for row in samples}, set(PARTITIONS))
        self.assertNotIn("2", {row.snapshot.booking_id for row in samples})
        self.assertEqual(excluded["not_verified"], 2)
        protected = [row for row in samples if row.snapshot.booking_id == "7"]
        self.assertEqual(len(protected), 2)
        self.assertTrue(all(row.partition == "train" and not row.no_show for row in protected))
        self.assertTrue(all(row.label_known_at < first_calibration_cutoff for row in protected))
        self.assertEqual(
            split.dates["calibration"][0], activities[9].starts_at.astimezone(MYT).date()
        )

    def test_inv10_reschedule_and_corrections_use_visible_versions(self) -> None:
        first = activity("upcoming", START)
        revised = replace(
            first,
            known_at=START - 23 * HOUR,
            starts_at=START + 3 * HOUR,
            ends_at=START + 4 * HOUR,
            version=2,
        )
        previous = activity("previous", START - 96 * HOUR)
        old_seat = reservation("previous-seat", previous, START - 120 * HOUR)
        seat = reservation("seat", first, START - 30 * HOUR)
        host = reservation("host", first, START - 28 * HOUR, participant="host", is_host=True)
        exact = reservation("at-cutoff", first, START - 24 * HOUR, participant="other")
        later = reservation(
            "later", first, START - 24 * HOUR + timedelta(microseconds=1), participant="late"
        )
        previous_label = LabelEvent(old_seat.id, START - 90 * HOUR, "attended", "organiser")
        correction = replace(
            previous_label, known_at=START - 23 * HOUR, label="no_show", revision=2
        )
        pending = reservation(
            "waitlisted", first, START - 27 * HOUR, participant="waiter", status="waitlisted"
        )
        history = SyntheticHistory(
            [first, previous, revised],
            [old_seat, seat, host, exact, later, pending],
            [
                correction,
                previous_label,
                replace(previous_label, known_at=START - 21 * HOUR),
            ],
            forecasts=[
                Forecast(first.id, 1, START - 24 * HOUR, 0.2),
                Forecast(first.id, 1, START - 24 * HOUR + timedelta(microseconds=1), 0.9),
            ],
            reminders=[Reminder(seat.id, 2, START + HOUR), Reminder(later.id, 2, START + 2 * HOUR)],
            distances=[Distance(seat.id, 2, START + HOUR, 3.5)],
        )
        snapshots = {
            (row.booking_id, row.horizon): row
            for row in history.snapshots()
            if row.activity.id == first.id
        }
        before, after = snapshots["seat", 24], snapshots["seat", 2]
        self.assertEqual((before.activity.version, before.cutoff), (1, START - 24 * HOUR))
        self.assertEqual((after.activity.version, after.cutoff), (2, START + HOUR))
        self.assertEqual((before.features.prior_attended, before.features.prior_no_shows), (1, 0))
        self.assertEqual((after.features.prior_attended, after.features.prior_no_shows), (0, 1))
        self.assertAlmostEqual(after.features.reliability, 8 / 11)
        self.assertEqual(before.features.forecast_rain_probability, 0.2)
        self.assertIsNone(after.features.forecast_rain_probability)
        self.assertEqual(after.features.distance_km, 3.5)
        self.assertTrue(after.features.reminder_sent)
        self.assertFalse(snapshots["later", 2].features.reminder_sent)
        self.assertIn((exact.id, 24), snapshots)
        self.assertNotIn((later.id, 24), snapshots)
        self.assertNotIn((host.id, 2), snapshots)
        self.assertNotIn((pending.id, 2), snapshots)
        self.assertEqual(before.features.booked_seats, 3)
        self.assertEqual(expected_attendance([1, 0.5, 0.5]), 2)
        self.assertEqual(shortfall_probability([1, 0.5, 0.5], before.features.min_players), 0.25)

    def test_inv10_cancellation_window_and_future_mutation(self) -> None:
        target = activity("upcoming", START)
        cutoff = START - 24 * HOUR
        prior = activity("prior", cutoff + 2 * HOUR)
        target_seat = reservation("next", target, cutoff - HOUR)
        booked = reservation("prior", prior, cutoff - 24 * HOUR)
        cancelled = replace(booked, known_at=cutoff, status="cancelled")

        def snapshot(cancellation: RsvpEvent) -> FeatureValues:
            history = SyntheticHistory([target, prior], [target_seat, booked, cancellation], [])
            return next(
                row.features
                for row in history.snapshots()
                if row.booking_id == target_seat.id and row.horizon == 24
            )

        self.assertEqual(snapshot(cancelled).prior_late_cancellations, 1)
        self.assertEqual(
            snapshot(
                replace(cancelled, known_at=cutoff - timedelta(microseconds=1))
            ).prior_late_cancellations,
            0,
        )
        future = snapshot(replace(cancelled, known_at=cutoff + timedelta(microseconds=1)))
        self.assertEqual(future.prior_cancellations, 0)
        self.assertEqual(future, snapshot(replace(cancelled, reason="removed_by_host")))
