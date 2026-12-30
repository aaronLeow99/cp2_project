# RQ2: point-in-time features (T-6.03)

The owner approved implementation and the 60%/15%/10%/15% date split. D-23
assigns model comparison to Kaggle, timestamp and workflow
validation to GatherX synthetic fixtures, and preliminary evaluation to the
pilot. Follow system design §12, INV-10 and INV-11. T-6.04 owns model fitting
and calibration. This task will establish separate feature contracts and tests.

## Kaggle · day precision

- Verify the v5 file at `research/data/KaggleV2-May-2016.csv` against the SHA-256
  and validation rules recorded in [the dataset record](rq2-dataset.md). For appointment day D,
  use information knowable through calendar day D−1. Keep appointment dates as
  dates in the source calendar. Filter appointments created after the end of
  D−1 before establishing any split, including appointments scheduled and held
  on D. Report their count and percentage of valid source rows, and their
  no-show rate among those with a known outcome. Keep invalid rows and unknown
  outcomes separate from this cohort.
- The main Kaggle columns are `lead_days`, `scheduled_weekday`,
  `appointment_weekday`, `prior_appointments`, and `prior_no_shows`. The history
  fields count eligible prior appointments with known outcomes. The weekday
  encoding uses Monday = 0. The same-day exclusion runs before history and splits.
  Use a one-whole-day label embargo and require `historical_appointment_day < D−1`
  because the file has no label-recording timestamp. This is an availability
  proxy. Report the assumption and check the conclusions with historical
  outcomes omitted. Use patient ID only for local joins and appointment ID
  for deduplication and shared split membership. `SMS_received` is a source
  aggregate with no send or receipt timestamp, so it serves aggregate descriptive
  reporting only. Synthetic reminders have a timestamp and use the cutoff.
  [Source field definitions](https://rkabacoff.github.io/qacData/reference/appointments.html)
- The patient-history baseline falls back to a population no-show rate when
  eligible history is empty. The second baseline always uses the population
  rate. In training, calculate history and rate inputs from eligible earlier
  rows. In calibration, validation and test, use eligible training history
  and training population statistics to keep outcomes from held-out blocks
  out of later features. When no population history exists, use the fixed
  neutral rate 0.5. Map `No-show` to the supervised target after feature
  extraction. Never export patient identifiers or row-level Kaggle evidence.

### Kaggle-only supplemental feature group

Use the same rows and dates. This group consists of the main group plus the
following columns. It treats these fields as a booking-time snapshot for a
Kaggle-only sensitivity analysis. The export lacks collection timestamps for
individual fields. Any gain therefore depends on that assumption and remains
specific to the source. Missing or invalid static entries stay null and keep
their appointment in both groups.

| Raw column | Supplemental field |
|---|---|
| `Gender` | `gender` |
| `Age` | `age` |
| `Neighbourhood` | `neighbourhood` |
| `Scholarship` | `scholarship` |
| `Hipertension` | `hypertension` |
| `Diabetes` | `diabetes` |
| `Alcoholism` | `alcoholism` |
| `Handcap` | `handcap` |

Health and subsidy fields exist only in the isolated Kaggle contract. The
T-6.04 comparison freezes selection on validation, evaluates both groups on
the identical held-out rows once, and reports `Brier_main − Brier_supplemental`
alongside the two scores. The strict primary analysis uses the main group.

## GatherX synthetic · T-24h and T-2h

- For each horizon, reconstruct the activity version, start time and RSVP state
  from events with availability timestamps at or before that cutoff. Include
  eligible confirmed participant seats. Exclude host seats, waitlist, offers, cancellations already known, and
  unpublished or cancelled activities. Capture the first valid firing per
  horizon using its schedule version. A reschedule learned after a cutoff
  leaves that snapshot intact. Split both horizons under the Malaysia start date
  known at the activity's first eligible snapshot.
- Build the §12.2 contract with source and availability timestamps. Use only
  labels and corrections known by cutoff for past attendance and internal
  Beta-Binomial reliability. Derive the separate late-cancellation feature from
  existing participant cancellation timestamps in `[start − 2h, start)`.
  Exclude host removals and any cancellation that occurred after the feature
  cutoff. Such cancellations never become verified absences. Use the known
  forecast and notification state at cutoff when those fixtures are present.
- Use the existing seeded generator and add targeted timestamped fixtures later
  for cases its default dataset does not contain, including reschedules, late
  cancellations and verification corrections. Observed verified attendance
  and absence supply labels for eligible seats. Pending, unknown, excused and
  not-applicable labels stay out of the supervised set. Synthetic data checks
  extraction and workflow behaviour, including the T-6.05 fixed-risk step.
  The generator's attendance rule keeps it unsuitable as comparative evidence.

The synthetic contract emits `prior_attended`, `prior_no_shows`, `reliability`,
`lead_hours`, `prior_cancellations`, `prior_late_cancellations`, `category`,
`min_players`, `max_players`, `fee_minor_units`, `local_weekday`, `local_hour`,
`booked_seats`, `reminder_sent`, `forecast_rain_probability`, and `distance_km`.
An available forecast or distance in the fixture must match the schedule version.

## Temporal partition and acceptance

For each source, freeze chronological train, calibration, validation and test
partitions before training or examining outcomes. Use 60%/15%/10%/15% by
ordered distinct calendar dates, flooring cumulative cut indices between whole
days and retaining at least one day in every partition.
Partition Kaggle by appointment day and GatherX by activity start day. Keep all
records of an activity together. Assert that training labels used for a fitted
model are available before the first scoring cutoff in the next block. Use the
same boundary rule between calibration, validation and test. Apply a boundary
embargo when needed and record the exclusions. For Kaggle the label's one-day
availability proxy must end before midnight starting the next partition's first
appointment date. For synthetic data freeze the latest available label revision
strictly before that partition's first cutoff. Publish the exact ranges,
boundary rule, cohort counts, input and feature hashes, seed, schema and version.
LR, LightGBM, CatBoost and both baselines share the same rows and splits in T-6.04.
Fit transformations on training only, fit calibrators on calibration, select on
validation and evaluate the frozen comparison once on test with Brier score as
primary. Scope Kaggle accuracy and calibration to medical appointments.

Validate with fixed oracle rows and property tests. Move a booking, cancellation,
label, correction, forecast or notification to just before, exactly at and just
after each cutoff and assert the declared boundary convention. A future mutation
must leave earlier feature rows identical. Check that same-day Kaggle bookings,
unknown labels, duplicate appointments, and leaky columns cannot enter supervised
features. Verify that splits agree across methods and that each appointment or
activity is assigned to only one partition. Report coverage and exclusions in
aggregate. T-6.04 will report the Kaggle-only supplemental gain on the same
held-out rows after freezing model selection.

## Implemented checks and data audit

Run the aggregate-only report from the repository root.

```sh
uv run --project research --locked python -m research.pipelines.report_asof research/data/KaggleV2-May-2016.csv --seed 42
```

The v5 checksum matched T-6.02. Of 110,522 valid source rows, **38,563 (34.89%)**
were created after their D−1 cutoff. All had an observed outcome, including
**1,792 no-shows (4.65%)**. The source validator separately rejected five
impossible appointment/booking date pairs. Of the 71,959 appointments that
existed by cutoff, the boundary embargo removed 8,687, leaving 63,272 shared
rows. Raw patient and appointment identifiers stay out of the report.

| Fold | Kaggle date range | Active days | Shared Kaggle rows | Synthetic T-24h | Synthetic T-2h |
|---|---|---:|---:|---:|---:|
| Train | 2016-04-29 to 2016-05-19 | 16 | 38,532 | 246 | 289 |
| Calibration | 2016-05-20 to 2016-05-30 | 4 | 7,465 | 52 | 62 |
| Validation | 2016-05-31 to 2016-06-01 | 2 | 2,866 | 47 | 53 |
| Test | 2016-06-02 to 2016-06-08 | 5 | 14,409 | 97 | 109 |

Date ranges describe assignment before the label embargo. The report includes
the exact synthetic ranges, source and configuration hashes, and feature and
membership hashes for the reproduced datasets. Synthetic seed 42 supplies 442
T-24h and 513 T-2h supervised snapshots. The fixture tests cover rescheduling,
deadline equality, late arrivals and cancellations, known versus future
reminders and forecasts, stale and late label revisions, and unknown outcomes.
The Kaggle tests place after-cutoff bookings throughout the four date windows
and verify they change only the exclusion report. They also verify that editing
supplemental fields or the untimed SMS indicator leaves main features and
membership intact. The two Hypothesis properties exercise date partition
stability and immunity to future label events.

This audit checks data and feature integrity. Model selection, Brier results,
and the supplemental gain are deliverables of T-6.04.
