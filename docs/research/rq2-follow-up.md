# RQ2: Bayesian baseline and history strata (T-6.04 follow-up)

Keep [publication-v1](../../research/artifacts/rq2/publication-v1/) intact.
Reuse its exact Kaggle rows, fitted checkpoint, validation choice, test dates,
and date-block bootstrap. Verify the saved checkpoint and input hashes against
the v1 manifest. Retain the v1 aggregate metrics and verify regenerated model
predictions reproduce its Brier scores before using them for the strata.

## Frozen follow-up protocol

- Add a beta-binomial posterior predictive no-show baseline with strength **10**,
  equivalent to ten prior appointments. Fix this strength by design before
  computing any follow-up test scores. It matches the prior strength in system
  design §12.3. For Kaggle, center the prior on the observed no-show fraction
  `p_train` among the 38,532 retained training rows. Use
  `Beta(10 × p_train, 10 × (1 − p_train))` and score each test row with
  `(prior_no_shows + 10 × p_train) / (prior_appointments + 10)`. The prior and
  the point-in-time counts use training labels only. There is no strength search
  or calibration for this baseline. The v1 test results were already available
  when the follow-up was requested.
- Report Brier with its 95% date-block interval and the Bayesian baseline's
  paired differences against both v1 baselines. Use the same 10,000 resamples
  of five complete dates, seed 2026, and row weighting as v1. A positive paired
  Brier difference means the Bayesian baseline has lower error.
- Include ROC-AUC and PR-AUC (average precision) for all models and baselines
  in the summary. Preserve the raw and calibrated metrics in the full CSV.
- For retrospective exploration, split the test set at `prior_appointments > 0`.
  Count only training outcomes available under the same D−1 cutoff and embargo
  as v1. Report rows, observed no-show rates, and Brier for each method in both
  strata, plus the share of rows with available history. Use these strata for
  descriptive interpretation and keep the original full-cohort primary result.
- Publish aggregate tables and a reproducibility manifest in
  `research/artifacts/rq2/publication-v2/`. Keep checkpoint and raw data local.

## Validation

- [x] Verify the prior and posterior against exact examples and test both history
  strata on a synthetic fixture.
- [x] Verify v1 inputs and scores and v2 aggregate counts and hashes.

## Whole-cohort results

The prior strength was fixed in `9f34c4b` before v2 evaluation. There were
11,371 no-shows among 38,532 retained training appointments, giving a no-show
prior mean of 0.295105. All Brier scores below use the same 14,409 test rows.
ROC-AUC and PR-AUC use the same scores as Brier, with average precision for
PR-AUC. Classifier rows use calibrated probabilities. The full CSV also has
raw metrics and a 95% date-block Brier interval for every row.

| Feature group | Method | Brier | ROC-AUC | PR-AUC |
|---|---|---:|---:|---:|
| Portable | Logistic regression | 0.194080 | 0.555995 | 0.299426 |
| Portable | LightGBM | 0.194681 | 0.556907 | 0.292868 |
| Portable | CatBoost | 0.194034 | 0.564350 | 0.301856 |
| Kaggle supplemental | Logistic regression | 0.191996 | 0.589598 | 0.323175 |
| Kaggle supplemental | LightGBM | 0.190825 | 0.605375 | 0.332422 |
| Kaggle supplemental | CatBoost | 0.190816 | 0.605544 | 0.331827 |
| Shared | Historical no-show rate | 0.239237 | 0.534476 | 0.282690 |
| Shared | Overall no-show rate | 0.194220 | 0.500000 | 0.261434 |
| Shared | Beta-binomial | 0.192946 | 0.535634 | 0.286870 |

The beta-binomial Brier was 0.192946 (95% interval [0.188564, 0.196323]).
Its paired gain was 0.046290 [0.043804, 0.048880] versus the historical rate
and 0.001274 [0.000784, 0.001726] versus the overall rate. These are follow-up
estimates on five test dates. The validation-selected deployment candidate
remains the one recorded in publication-v1.

### Retrospective exploration by available history

| History at cutoff | Appointments | Share | Observed no-show rate |
|---|---:|---:|---:|
| None | 8,812 | 61.16% | 25.65% |
| At least one eligible appointment | 5,597 | 38.84% | 26.93% |

| Feature group | Method | No-history Brier | With-history Brier |
|---|---|---:|---:|
| Portable | Logistic regression | 0.193618 | 0.194806 |
| Portable | LightGBM | 0.192547 | 0.198041 |
| Portable | CatBoost | 0.192622 | 0.196257 |
| Kaggle supplemental | Logistic regression | 0.191128 | 0.193361 |
| Kaggle supplemental | LightGBM | 0.188652 | 0.194245 |
| Kaggle supplemental | CatBoost | 0.187927 | 0.195365 |
| Shared | Historical no-show rate | 0.192185 | 0.313315 |
| Shared | Overall no-show rate | 0.192185 | 0.197424 |
| Shared | Beta-binomial | 0.192185 | 0.194145 |

The three rate predictors coincide when history is absent. With history, the
Bayesian estimate shrinks sparse patient rates toward the training mean. These
subgroup results are descriptive and were requested after the v1 test run.

### Discussion

The primary portable-model comparison offers no statistically clear Brier gain
over the overall no-show rate at the reported 95% intervals. Excluding same-day
appointments could reduce the range and predictive value of lead days. The
short observation window and training-only history rule may also limit how often
patient history is available. In this test set, 61.16% of appointments had no
eligible history at the cutoff. The subgroup analysis does not establish whether
either explanation caused the small gains. These are medical appointment results.

- [Full metrics](../../research/artifacts/rq2/publication-v2/metrics.csv)
- [Paired Brier differences](../../research/artifacts/rq2/publication-v2/paired-brier.csv)
- [Exploratory history-stratum data](../../research/artifacts/rq2/publication-v2/history-strata.csv)
- [Reproducibility manifest](../../research/artifacts/rq2/publication-v2/manifest.json)

Run the following from the repository root with the existing v1 checkpoint and
locked research environment. Reproduction uses a fresh output location.

```console
uv run --project research --locked --offline --group test python -m research.rq2.followup research/data/KaggleV2-May-2016.csv research/artifacts/rq2-local/official-v1 research/artifacts/rq2/publication-v2
```

## Appendix: sensitivity to prior strength

Strength 10 was fixed before the v2 scoring in `9f34c4b` and remains the main
analysis. This follow-up evaluates strengths 5 and 20 on the same test rows,
training prior mean, and cutoff histories. Reproduce the strength-10 aggregate
scores and paired contrasts against v2 before publishing the appendix. Use
the v2 metrics, exploratory history strata, and the same paired date-block
resamples against the historical and overall rate baselines. Report the two
settings together. No participant model is fitted and the v2 files are retained.

| Prior strength | Test Brier [95% interval] | Gain vs historical rate [95% interval] | Gain vs overall rate [95% interval] | ROC-AUC | PR-AUC |
|---:|---:|---:|---:|---:|---:|
| 5 | 0.193431 [0.189091, 0.197053] | 0.045806 [0.043589, 0.048116] | 0.000789 [−0.000070, 0.001524] | 0.535262 | 0.287012 |
| **10 (primary)** | **0.192946 [0.188564, 0.196323]** | **0.046290 [0.043804, 0.048880]** | **0.001274 [0.000784, 0.001726]** | **0.535634** | **0.286870** |
| 20 | 0.193223 [0.188802, 0.196492] | 0.046014 [0.043356, 0.048783] | 0.000997 [0.000730, 0.001252] | 0.535637 | 0.286742 |

All strengths had positive paired intervals versus the historical rate. The
overall-rate interval crosses zero at strength 5 and stays above zero at 10
and 20. The no-history Brier is 0.192185 at every strength. In the exploratory
5,597 rows with eligible history it is 0.195391, 0.194145 and 0.194857 at
strengths 5, 10 and 20, respectively. These appendix results describe sensitivity
on five observation dates. The study's primary conclusion continues to use the
prespecified strength 10.

- [Full metrics](../../research/artifacts/rq2/prior-sensitivity/metrics.csv)
- [Paired Brier differences](../../research/artifacts/rq2/prior-sensitivity/paired-brier.csv)
- [Exploratory history strata](../../research/artifacts/rq2/prior-sensitivity/history-strata.csv)
- [Reproduction manifest](../../research/artifacts/rq2/prior-sensitivity/manifest.json)

```console
uv run --project research --locked --offline --group test python -m research.rq2.prior_sensitivity research/data/KaggleV2-May-2016.csv research/artifacts/rq2/prior-sensitivity
```
