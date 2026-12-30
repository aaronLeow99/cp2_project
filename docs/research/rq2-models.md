# RQ2: model comparison and calibration (T-6.04)

Planned after T-6.03. The owner approved the three-layer RQ2 evidence design
(D-23). See [the shared feature and split plan](rq2-features.md).

Compare logistic regression, LightGBM, CatBoost, historical no-show rate and
overall no-show rate on the same Kaggle rows and chronological training,
calibration, validation and held-out test windows. Use Brier score as the offline
primary metric (D-06). Select on validation and scope results to the medical
appointment dataset. Run the portable main group and the Kaggle-only supplemental
group on the identical held-out rows once after selection is frozen. Report the
paired Brier gain as main minus supplemental, with the supplemental booking-time
availability assumption stated. The T-6.02 validator remains the ingestion check. GatherX
synthetic fixtures verify T-24h/T-2h features and workflow. The pilot gives
preliminary GatherX evidence. Its primary metric awaits confirmation.

## Frozen protocol (owner approved, 2026-12-21)

Verify the T-6.02 file hash and T-6.03 fold and feature hashes. Reuse the same
38,532 training, 7,465 calibration, 2,866 validation and 14,409 test rows in
both feature groups. Fit preprocessing and base estimators only on training.
Use training-fitted one-hot vocabularies (including both weekdays); ignore
unseen categories. Encode missing categories with a reserved level and
missing nonnegative numeric fields as −1. Standardize only the LR inputs.

Use one fixed configuration for each classifier in both groups. All models
use seed 42, a CPU run, and single-threaded tree training and prediction.

| Model | Parameters |
|---|---|
| Logistic regression | L2, `solver=lbfgs`, `alpha=1` (equivalent strength to legacy `C=1`), `max_iter=1000` |
| LightGBM | `n_estimators=200`, `learning_rate=0.05`, `num_leaves=15`, `min_child_samples=40`, `deterministic=true`, `force_col_wise=true`, `n_jobs=1`, `verbosity=-1` |
| CatBoost | `iterations=300`, `depth=5`, `learning_rate=0.05`, `thread_count=1`, `verbose=false`, `allow_writing_files=false` |

Keep the historical and overall rate baselines as defined in T-6.03. There
is no parameter search or early stopping. Use isotonic regression with
clipped extrapolation if calibration has at least 5,000 rows and at least 500
examples of each class. Otherwise use an unpenalized Platt sigmoid fitted
on raw logits, clipping probabilities to `[1e-12, 1 − 1e-12]` for the logit.
Fit each calibrator on calibration only.

Freeze parameters, data hashes, local checkpoint hashes, and the portable-group
deployment candidate picked by calibrated validation Brier (ties follow
LR, LightGBM, CatBoost order) before computing any test prediction. Validation
contains one retained date, so the candidate is provisional. The full test
comparison supports the primary conclusions. Run the held-out comparison
once for the frozen checkpoint. Both groups report all three calibrated
models and the same uncalibrated baselines.

- Report Brier, log loss, ECE, ROC-AUC, and PR-AUC (average precision) before
  and after calibration. ECE and reliability plots use 10 equal-width bins,
  with 1 included in the last bin and empty bins omitted from the plot.
- Compute percentile 95% intervals for Brier from 10,000 bootstrap draws
  over whole appointment dates (seed 2026). Use the same date draws for
  every method and retain row weighting within each draw. Report paired
  Brier differences as baseline minus calibrated model, and the supplemental
  gain as calibrated main minus calibrated supplemental for each model.
  The test set covers five dates. Treat the intervals as limited temporal
  evidence and keep conclusions scoped to Kaggle medical appointments.
- Keep checkpoint files locally under an ignored directory. Publish only
  aggregate tables, curves and a manifest under `research/artifacts/rq2/`.

## Validation checklist

- [x] Verify partition identity, training-only preprocessing, the calibration
  threshold and block-bootstrap metrics on synthetic fixtures.
- [x] Test the single-evaluation guard and run frozen training and evaluation.
- [x] Check published hashes and summary tables.

## Frozen run and interpretation

The protocol was committed at `01299d0610c19ca791f2d4b54a6a47fa3062fc95`
before fitting. Calibration used isotonic regression for all six fitted models
(7,465 rows, including 2,278 no-shows and 5,187 shows). On the sole validation
date, 2016-05-31, portable CatBoost had the lowest calibrated Brier (0.190764).
It is the validation-selected deployment candidate. The test comparison covers
14,409 appointments on five dates and does not change that selection.

| Portable method | Test Brier | Date-block 95% interval | Gain vs overall rate (95% interval) |
|---|---:|---:|---:|
| Logistic regression, calibrated | 0.194080 | [0.190383, 0.197863] | 0.000140 [−0.001359, 0.001741] |
| LightGBM, calibrated | 0.194681 | [0.190552, 0.197780] | −0.000461 [−0.001786, 0.000893] |
| CatBoost, calibrated | 0.194034 | [0.189221, 0.198049] | 0.000186 [−0.001052, 0.001710] |
| Historical rate | 0.239237 | [0.235444, 0.244079] | — |
| Overall rate | 0.194220 | [0.189620, 0.197446] | — |

All three portable classifiers had lower Brier than the historical rate, with
paired gains of 0.044555 to 0.045202 and intervals above zero. All three paired
intervals against the overall rate include zero. Isotonic calibration reduced
portable Brier, log loss and ECE for the two tree models and increased all three
for logistic regression. The Kaggle-only fields reduced calibrated Brier by
0.002084 (LR), 0.003856 (LightGBM), and 0.003218 (CatBoost) relative to their
portable counterparts. Each paired interval is above zero. Interpret these gains
under the supplemental booking-time assumption. With five date blocks, temporal
uncertainty is limited. The primary analysis also inherits the T-6.03 proxy for
historical label availability and describes this medical appointment cohort.

- [Metrics and Brier intervals](../../research/artifacts/rq2/publication-v1/metrics.csv)
- [Paired Brier gains and intervals](../../research/artifacts/rq2/publication-v1/paired-brier.csv)
- [Calibration curves](../../research/artifacts/rq2/publication-v1/calibration.svg)
  and [frequency bins](../../research/artifacts/rq2/publication-v1/calibration.csv)
- [Reproduction manifest](../../research/artifacts/rq2/publication-v1/manifest.json)

To reproduce, check out the protocol commit from the manifest, use the locked
research environment, and choose fresh ignored checkpoint and output paths.
The official run used these commands from the repository root:

```console
uv run --project research --locked --offline --group test python -m research.rq2.run freeze research/data/KaggleV2-May-2016.csv research/artifacts/rq2-local/official-v1
uv run --project research --locked --offline --group test python -m research.rq2.run evaluate research/data/KaggleV2-May-2016.csv research/artifacts/rq2-local/official-v1 --output research/artifacts/rq2/publication-v1
```
