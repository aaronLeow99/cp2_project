# ADR 0024 RQ2 production risk score

Accepted 2026-12-21 (D-24). Note (D-45, owner 2026-12-26): the formal online pilot, frozen
pilot-arm prior and individual intervention thresholds will not be built; completed offline RQ2
comparisons stay unchanged, and production uses the uniform Bayesian shortfall warning (ADR 0029).

Use the Beta-Binomial posterior mean for production attendance probabilities.
Fix the prior strength at ten and center the prior on the verified no-show rate
in the GatherX training period. Freeze the training window, eligibility rules,
and resulting prior for the formal pilot. Never use Kaggle appointment outcomes
to set the production prior.

W8 uses the posterior attendance probabilities for Poisson-binomial shortfall
risk and individual intervention thresholds. Keep the host-seat exception and
the existing restrictions on disclosure and seat changes. Settle activation during
W8 design if the GatherX training period lacks either verified outcome class.

Keep logistic regression, LightGBM, and CatBoost as research comparators and
report their results as measured. The portable classifiers did not show a clear
test Brier gain over the overall no-show rate in the Kaggle comparison. The
Bayesian baseline offers a simple update from verified history and shrinkage to
the training mean when records are sparse. The Kaggle follow-up is external
evidence. GatherX pilot outcomes remain a separate evaluation.
