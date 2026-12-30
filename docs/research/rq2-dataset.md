# RQ2: the Kaggle dataset (T-6.02)

The owner supplied the v5 source file at `research/data/KaggleV2-May-2016.csv`.
Its SHA-256 is `9132d3e7d0246617df9041d3764f20ad6f08e7b0d9f0997fa254fc5e52eda27d`.

## Goal and context

Exercise RQ2's offline ingestion with an external dataset under §12.5. The
candidate is Joni Hoppen's [Medical Appointment No Shows on Kaggle](https://www.kaggle.com/datasets/joniarroba/noshowappointments),
version 5. The owner must approve downloading it before raw data acquisition.

## Milestones

- [x] Test and implement a local validator for the four scheduling and outcome
  columns used by this check. Run `pytest tests/backend/unit/test_kaggle_noshow.py`
  with fictional inputs.
- [x] Locate the authorised source file in the ignored data directory.
- [x] Run the validator on the local v5 file and record the data source, aggregate counts and
  file checksum.
- [x] Run workspace verification and record any data limitations. Keep later
  point-in-time feature engineering and model training in T-6.03 and T-6.04.

## Decisions

- Treat appointment day as calendar-date precision. Date-level comparisons
  retain a booking made on the same day, and the validator rejects a booking
  made on a later date. No appointment hour or label availability timestamp
  is inferred.
- `No-show` is the source outcome. `Yes` maps to `no_show`, `No` maps to
  `attended`, and a missing label stays `unknown`. Only known labels enter the
  supervised-row count.
- Output aggregate evidence so the report can be retained without patient IDs,
  sensitive columns or row-level exports. Data from this source provides
  pipeline evidence under §12.5. It does not measure GatherX outcomes.

## Verification on 2026-12-08

- All seven fixture checks passed, covering outcome mapping, same-day bookings,
  malformed files and rows, duplicate IDs, and aggregate-only reporting.
- `pytest -c backend/pyproject.toml tests/backend` passed 128 tests and 17 subtests
  with an isolated PostgreSQL database and local Redis. Ruff, mypy, both
  frontend type checks and 12 Mobile tests passed. Regenerating OpenAPI and the
  TypeScript client reproduced their previous hashes.
- The source file was unavailable during the initial verification.

## Validation of the supplied v5 file

From the repository root, run:

```sh
uv run --project backend --locked --offline python -m research.pipelines.validate_kaggle_noshow research/data/KaggleV2-May-2016.csv
```

Validator 1.0.0 read 110,527 rows and accepted 110,522. It rejected five appointments
dated before booking. The accepted outcomes were 88,208 attended and 22,314 no-show, with zero
unknown. It reported 38,563 same-day and 71,959 advance bookings. Appointment dates span
2016-04-29 through 2016-06-08. The input checksum matched the file recorded above.
