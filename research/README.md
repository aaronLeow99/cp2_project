# GatherX research

## Offline environment

The independent research project pins its packages in `research/pyproject.toml` and
`research/uv.lock`. From the repository root, verify the locked environment with
`uv run --project research --locked python -m research.smoke`. Backend dependencies
and the application image do not include these packages.

Use the separate `test` group for the Hypothesis grouping properties:

```powershell
$env:PYTHONPATH = (Resolve-Path 'backend/src').Path
uv run --project research --locked --group test python -m unittest research.tests.test_grouping_properties
```

## Generate synthetic data

Run from the repository root with the existing Python 3.14 environment.

```shell
uv run --project backend --locked python -m research.simulation.generate --seed 42 --output research/data/synthetic_v1_seed42.json
```

`--participants` defaults to 200, `--activities` to 120, and `--unverified-rate`
to 0.12. `--output` creates a UTF-8 JSON file and refuses to overwrite an
existing file. Omit it to write to standard output. The repository ignores
generated files under `research/data/`.

| Table | Contents |
|---|---|
| `participants` | Fictional participant IDs |
| `skills` | Self-assessed scores and the design's initial OpenSkill priors for each category |
| `activities` | Category, publication and activity times, capacity, minimum attendance and fee |
| `rsvps` | Confirmed bookings and their confirmation times |
| `attendance_labels` | First-version observed labels, sources and creation times |

The manifest records the seed in the generator config, plus the config hash,
generator version, dataset version, Python version and a SHA-256 checksum of the
data tables. Both checksums use UTF-8 JSON with sorted keys and compact separators.
Run with the same generator, Python version and arguments to reproduce the bundle.

The calendar starts in January 2025 in UTC. A participant's synthetic attendance
propensity is drawn between 0.55 and 0.96 and reduced by 0.12 for bookings made at
least 24 hours ahead. The unverified rate independently masks some outcomes.
Verified outcomes are recorded during the 24-hour period after an activity ends.
At the deadline, an unverified outcome is recorded as `unknown`. These are
development assumptions for exercising algorithms and pipelines. Use real,
consented evidence to estimate attendance rates or treatment effects.

## Validate external no-show data

The source profile is [Joni Hoppen's Medical Appointment No Shows, version 5](https://www.kaggle.com/datasets/joniarroba/noshowappointments/versions/5).
With the source CSV in the ignored research directory, run the validator from
the repository root.

```shell
uv run --project backend --locked python -m research.pipelines.validate_kaggle_noshow research/data/KaggleV2-May-2016.csv
```

The owner confirmed the v5 source file at `research/data/KaggleV2-May-2016.csv`.
Its SHA-256 is `9132d3e7d0246617df9041d3764f20ad6f08e7b0d9f0997fa254fc5e52eda27d`.
The raw data path is ignored by Git.

The JSON report contains the input checksum, accepted and rejected row counts,
label counts, date range, and same-day and advance booking counts. It excludes
row-level data. The validator reads `AppointmentID`, `ScheduledDay`,
`AppointmentDay` and `No-show`. A duplicate ID keeps the first valid row.
`Yes` means `no_show`, `No` means `attended`, and a missing outcome is `unknown`.
The supervised row count includes only `attended` and `no_show`.

The dataset provides appointment dates. Comparing calendar dates preserves
same-day bookings when a date is represented by a midnight value. Verify exact
prediction horizons and label availability with the timestamped GatherX fixtures
in T-6.03.

## Verify point-in-time feature inputs

```shell
uv run --project research --locked python -m research.pipelines.report_asof research/data/KaggleV2-May-2016.csv --seed 42
```

The T-6.03 verifier checks the authorised source hash, reports cutoff exclusions
and diagnostic counts, and reproduces date partitions for the Kaggle feature groups
and the synthetic T-24h/T-2h cohorts. It prints only aggregates and hashes.
The exact column lists, availability assumptions and fold audit are in
[the feature record](../docs/research/rq2-features.md). T-6.04 owns the model comparison.

## RQ3 on three discrete levels

The levels Beginner, Intermediate and Advanced as 1, 2 and 3 (T-W8.04). The result is in
[the levels record](../docs/research/rq3-levels.md). Use a new output directory:

```powershell
$env:PYTHONPATH = "$PWD;$PWD\backend\src"
uv run --project research --locked --group test python -m unittest research.rq3.test_levels
uv run --project research --locked python -m research.rq3.levels research/artifacts/rq3/levels-v2 --workers 4
```

## RQ1 offline recommendation replay

T-6.08 compares Chronological, Popularity, Weighted and Weighted + MMR rankers on a separate
synthetic world. The protocol, simulator design and its limits are in
[the replay record](../docs/research/rq1-recommendation.md). Tests and stages:

```powershell
$env:PYTHONPATH = "$PWD;$PWD\backend\src"
uv run --project research --locked --group test python -m unittest research.tests.test_rq1_protocol
uv run --project research --locked python -m research.rq1.run freeze --freeze-dir research/artifacts/rq1/freeze-v1
```

`evaluate` is documented in the plan. It spends the test fold once per `--work` directory.
