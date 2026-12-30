"""Frozen classifiers, encoding, and calibration for the offline comparison."""

from dataclasses import asdict, dataclass
from typing import Literal

import numpy as np
from catboost import CatBoostClassifier
from lightgbm import LGBMClassifier
from numpy.typing import NDArray
from sklearn.feature_extraction import DictVectorizer
from sklearn.isotonic import IsotonicRegression
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import Pipeline, make_pipeline
from sklearn.preprocessing import StandardScaler

from research.pipelines.kaggle_asof import Example

SEED = 42
GROUPS = ("main", "supplemental")
PARAMETERS = {
    "logistic": {"solver": "lbfgs", "alpha": 1.0, "max_iter": 1_000, "random_state": SEED},
    "lightgbm": {
        "n_estimators": 200,
        "learning_rate": 0.05,
        "num_leaves": 15,
        "min_child_samples": 40,
        "deterministic": True,
        "force_col_wise": True,
        "n_jobs": 1,
        "verbosity": -1,
        "random_state": SEED,
    },
    "catboost": {
        "iterations": 300,
        "depth": 5,
        "learning_rate": 0.05,
        "random_seed": SEED,
        "thread_count": 1,
        "verbose": False,
        "allow_writing_files": False,
    },
}
CALIBRATION_MIN_ROWS = 5_000
CALIBRATION_MIN_CLASS = 500
type Probabilities = NDArray[np.float64]
type Targets = NDArray[np.int64]
type Method = Literal["isotonic", "platt"]
type Predictor = Pipeline | CatBoostClassifier | LGBMClassifier


def feature_rows(examples: list[Example], group: str) -> list[dict[str, str | int]]:
    rows = []
    for example in examples:
        fields = asdict(example.features)
        for weekday in ("scheduled_weekday", "appointment_weekday"):
            fields[weekday] = str(fields[weekday])
        if group == "supplemental":
            additions = asdict(example.supplemental)
            for field in ("gender", "neighbourhood"):
                additions[field] = additions[field] or "__missing__"
            fields.update({key: -1 if value is None else value for key, value in additions.items()})
        rows.append(fields)
    return rows


def calibration_method(target: Targets) -> Method:
    counts = np.bincount(target, minlength=2)
    if np.any(counts == 0):
        raise ValueError("Both classes are required to calibrate")
    if len(target) >= CALIBRATION_MIN_ROWS and min(counts) >= CALIBRATION_MIN_CLASS:
        return "isotonic"
    return "platt"


def logits(probability: Probabilities) -> Probabilities:
    clipped = np.clip(probability, 1e-12, 1 - 1e-12)
    return np.log(clipped / (1 - clipped)).reshape(-1, 1)


@dataclass(frozen=True)
class Calibration:
    estimator: IsotonicRegression | LogisticRegression

    def apply(self, probability: Probabilities) -> Probabilities:
        if isinstance(self.estimator, IsotonicRegression):
            return self.estimator.predict(probability)
        return self.estimator.predict_proba(logits(probability))[:, 1]


def calibrate(raw: Probabilities, target: Targets, method: Method) -> Calibration:
    if method == "isotonic":
        return Calibration(IsotonicRegression(out_of_bounds="clip").fit(raw, target))
    return Calibration(
        LogisticRegression(alpha=0.0, solver="lbfgs", max_iter=1_000).fit(logits(raw), target)
    )


@dataclass(frozen=True)
class FittedModel:
    encoder: DictVectorizer
    estimator: Predictor
    calibration: Calibration

    def predict(self, rows: list[dict[str, str | int]]) -> tuple[Probabilities, Probabilities]:
        raw = raw_probability(self.estimator, self.encoder.transform(rows))
        return raw, self.calibration.apply(raw)


def raw_probability(estimator: Predictor, features: NDArray[np.float64]) -> Probabilities:
    if isinstance(estimator, CatBoostClassifier):
        return estimator.predict_proba(features, thread_count=1)[:, 1]
    if isinstance(estimator, LGBMClassifier):
        return np.asarray(estimator.booster_.predict(features, num_threads=1), dtype=np.float64)
    return estimator.predict_proba(features)[:, 1]


def fit_group(
    training: list[Example],
    calibration: list[Example],
    group: str,
    method: Method,
) -> dict[str, FittedModel]:
    encoder = DictVectorizer(sparse=False)
    train_features = encoder.fit_transform(feature_rows(training, group))
    cal_features = encoder.transform(feature_rows(calibration, group))
    train_y = np.asarray([row.no_show for row in training], dtype=np.int64)
    cal_y = np.asarray([row.no_show for row in calibration], dtype=np.int64)
    estimators = {
        "logistic": make_pipeline(StandardScaler(), LogisticRegression(**PARAMETERS["logistic"])),
        "lightgbm": LGBMClassifier(**PARAMETERS["lightgbm"]),
        "catboost": CatBoostClassifier(**PARAMETERS["catboost"]),
    }
    fitted = {}
    for name, estimator in estimators.items():
        estimator.fit(train_features, train_y)
        raw = raw_probability(estimator, cal_features)
        fitted[name] = FittedModel(encoder, estimator, calibrate(raw, cal_y, method))
    return fitted
