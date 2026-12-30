"""Aggregate tables for the single held-out run. No request-level rows are published."""

import csv
from collections import Counter
from collections.abc import Mapping, Sequence
from pathlib import Path
from uuid import UUID

from research.rq1.evaluate import METHODS, Record, category_counts
from research.rq1.stats import interval, user_totals

CONTRASTS = (
    ("weighted_mmr", "chronological"),
    ("weighted_mmr", "popularity"),
    ("weighted_mmr", "weighted"),
    ("weighted", "chronological"),
    ("weighted", "popularity"),
)
LABELS: dict[str, tuple[str, str]] = {
    "primary": ("ndcg", "recall"),
    "verified_attendance": ("ndcg_verified", "recall_verified"),
}


def write_csv(path: Path, rows: list[dict[str, object]]) -> None:
    with path.open("x", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, list(rows[0]), lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)


def _mean(values: list[float]) -> tuple[int, float | str]:
    return len(values), (sum(values) / len(values) if values else "")


def _values(items: Sequence[Record], method: str, name: str) -> list[float]:
    return [v for r in items if (v := getattr(r.scores[method], name)) is not None]


def metrics_rows(by_seed: Mapping[int, list[Record]]) -> list[dict[str, object]]:
    scopes: dict[str, list[Record]] = {f"seed:{s}": items for s, items in by_seed.items()}
    scopes["pooled"] = [r for items in by_seed.values() for r in items]
    rows = []
    for scope, items in scopes.items():
        for method in METHODS:
            row: dict[str, object] = {"scope": scope, "method": method}
            for label, (ndcg, recall) in LABELS.items():
                row[f"{label}_requests"], row[f"{label}_ndcg10"] = _mean(
                    _values(items, method, ndcg)
                )
                row[f"{label}_recall10"] = _mean(_values(items, method, recall))[1]
            row["coverage_requests"], row["category_coverage"] = _mean(
                _values(items, method, "coverage")
            )
            row["diversity_requests"], row["intra_list_diversity"] = _mean(
                _values(items, method, "diversity")
            )
            rows.append(row)
    return rows


def paired_rows(
    by_seed: Mapping[int, list[Record]], users: Mapping[int, Sequence[UUID]]
) -> list[dict[str, object]]:
    rows = []
    for label, (ndcg, _) in LABELS.items():
        for method, reference in CONTRASTS:

            def difference(
                r: Record, a: str = method, b: str = reference, n: str = ndcg
            ) -> float | None:
                first, second = getattr(r.scores[a], n), getattr(r.scores[b], n)
                return None if first is None or second is None else first - second

            totals = {s: user_totals(users[s], items, difference) for s, items in by_seed.items()}
            for scope, (point, low, high) in interval(totals).items():
                n = (
                    sum(int(t[1].sum()) for t in totals.values())
                    if scope == "pooled"
                    else int(totals[int(scope.split(":")[1])][1].sum())
                )
                rows.append(
                    {
                        "label": label,
                        "method": method,
                        "reference": reference,
                        "scope": scope,
                        "requests": n,
                        "ndcg10_difference": point,
                        "low": low,
                        "high": high,
                    }
                )
    return rows


def category_rows(
    by_seed: Mapping[int, list[Record]], names: Mapping[UUID, str]
) -> list[dict[str, object]]:
    items = [r for rs in by_seed.values() for r in rs]
    candidates: Counter[UUID] = Counter()
    for r in items:
        candidates.update(r.candidate_categories)
    rows = [
        {"list": "candidates", "category": names[c], "count": n}
        for c, n in sorted(candidates.items(), key=lambda kv: names[kv[0]])
    ]
    for method in METHODS:
        counts = category_counts(items, method)
        rows += [
            {"list": f"top10:{method}", "category": names[c], "count": n}
            for c, n in sorted(counts.items(), key=lambda kv: names[kv[0]])
        ]
    return rows


def publish(
    output: Path,
    by_seed: Mapping[int, list[Record]],
    users: Mapping[int, Sequence[UUID]],
    supports: Mapping[int, dict[str, int | float]],
    names: Mapping[UUID, str],
) -> None:
    output.mkdir(parents=True, exist_ok=False)
    write_csv(output / "metrics.csv", metrics_rows(by_seed))
    write_csv(output / "paired-ndcg.csv", paired_rows(by_seed, users))
    write_csv(output / "support.csv", [{"seed": s, **row} for s, row in supports.items()])
    write_csv(output / "categories.csv", category_rows(by_seed, names))
