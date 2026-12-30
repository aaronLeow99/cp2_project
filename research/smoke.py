"""Minimal import and execution checks for the locked research environment."""

from io import BytesIO

from catboost import CatBoostClassifier
from lightgbm import LGBMClassifier
from matplotlib.backends.backend_agg import FigureCanvasAgg
from matplotlib.figure import Figure
from openskill.models import PlackettLuce
from ortools.sat.python import cp_model
from scipy.stats import wilcoxon
from sklearn.linear_model import LogisticRegression


def main() -> None:
    model = cp_model.CpModel()
    bit = model.new_bool_var("bit")
    model.maximize(bit)
    solver = cp_model.CpSolver()
    solver.parameters.num_workers = 1
    assert solver.solve(model) == cp_model.OPTIMAL
    assert solver.value(bit) == 1

    figure = Figure()
    figure.subplots().plot([0, 1], [0, 1])
    image = BytesIO()
    FigureCanvasAgg(figure).print_png(image)
    assert image.getvalue().startswith(b"\x89PNG")

    ratings = PlackettLuce()
    p, q = ratings.predict_win([[ratings.rating()], [ratings.rating()]])
    assert abs(p - 0.5) < 1e-12 and abs(q - 0.5) < 1e-12
    assert wilcoxon([1, 2, 3, 4]).statistic == 0

    x = [[i] for i in range(12)]
    y = [0] * 6 + [1] * 6
    for classifier in (
        LogisticRegression(random_state=11),
        LGBMClassifier(
            n_estimators=2, min_child_samples=1, n_jobs=1, verbosity=-1, random_state=11
        ),
        CatBoostClassifier(iterations=4, thread_count=1, verbose=False, allow_writing_files=False),
    ):
        estimates = classifier.fit(x, y).predict_proba(x)
        assert estimates.shape == (len(x), 2)
        assert 0 <= estimates[0, 1] < estimates[-1, 1] <= 1, type(classifier).__name__
    print("Research smoke passed: CP-SAT, rendering, ratings, Wilcoxon and three toy classifiers.")


if __name__ == "__main__":
    main()
