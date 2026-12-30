"""Replay a verified RQ3 run into the CSV, SVG and manifest publication bundle."""

import argparse
import json
from pathlib import Path

from research.rq3.audit import GA, stop_reason
from research.rq3.benchmark import ROOT, canonical, digest, snapshot, write_json
from research.rq3.cases import all_cases
from research.rq3.report import export, write_csv

FILE_LIMIT = 5_000_000


def publish(source: Path, output: Path) -> None:
    manifest = json.loads((source / "manifest.json").read_bytes())
    if manifest["status"] != "complete" or manifest["mode"] != "full":
        raise ValueError("Publication requires a completed full run")
    cases = all_cases()
    inputs = [snapshot(case) for case in cases]
    original = json.loads((source / "cases.json").read_bytes())
    log = (source / "runs.jsonl").read_bytes()
    lock = (ROOT / "research/uv.lock").read_bytes().replace(b"\r\n", b"\n")
    if manifest["lock_sha256"] not in {digest(lock), digest(lock.replace(b"\n", b"\r\n"))}:
        raise ValueError("The research lock differs from the measured lock")
    for name, payload in (
        ("config_hash", canonical(manifest["config"])),
        ("dataset_sha256", canonical(inputs)),
        ("dataset_sha256", canonical(original)),
        ("runs_sha256", log),
    ):
        if digest(payload) != manifest[name]:
            raise ValueError(f"Publication input failed the {name} check")
    results = [json.loads(line) for line in log.splitlines()]
    if len(results) != manifest["case_count"]:
        raise ValueError("Run log and manifest disagree on case count")
    if sum(len(result["runs"]) for result in results) != manifest["run_count"]:
        raise ValueError("Run log and manifest disagree on run count")
    evaluation_cap = manifest["config"]["evaluation_cap"]
    generation_cap = manifest["config"]["generation_cap"]

    output.mkdir(parents=True, exist_ok=False)
    export(
        output,
        cases,
        results,
        evaluation_cap=evaluation_cap,
        generation_cap=generation_cap,
        formats=("svg",),
    )
    write_csv(
        output / "instances.csv",
        (
            {
                key: canonical(value).decode("utf-8") if isinstance(value, (tuple, list)) else value
                for key, value in record.items()
            }
            for record in inputs
        ),
    )
    write_csv(
        output / "runs.csv",
        (
            {
                "case": result["case"],
                "objective_scale": result["objective_scale"],
                "balance_denominator": result["balance_denominator"],
                "pair_count": result["pair_count"],
                **{
                    key: canonical(value).decode("utf-8") if isinstance(value, list) else value
                    for key, value in row.items()
                },
                "stop_reason": stop_reason(row, evaluation_cap, generation_cap),
                "extra_setup_objective_calls": 1
                if row["method"] in GA
                else (None if row["method"] == "cp_sat" else 0),
            }
            for result in results
            for row in result["runs"]
        ),
    )
    # Preserve the published byte hashes even on Windows checkouts with core.autocrlf.
    (output / ".gitattributes").write_bytes(
        b"*.csv text eol=lf\n*.json text eol=lf\n*.svg text eol=lf\n.gitattributes text eol=lf\n"
    )
    for path in output.iterdir():
        data = path.read_bytes().replace(b"\r\n", b"\n")
        if path.suffix == ".svg":
            data = b"\n".join(line.rstrip(b" \t") for line in data.split(b"\n"))
        path.write_bytes(data)
    files = {
        path.name: {"bytes": path.stat().st_size, "sha256": digest(path.read_bytes())}
        for path in sorted(output.iterdir())
    }
    oversized = {name: info["bytes"] for name, info in files.items() if info["bytes"] > FILE_LIMIT}
    if oversized:
        raise ValueError(f"Publication files exceed the 5 MB review threshold: {oversized}")
    write_json(
        output / "manifest.json",
        {
            **manifest,
            "lock_file": "research/uv.lock",
            "lock_file_lf_sha256": digest(lock),
            "publication": {
                "source_run": source.name,
                "files": files,
                "payload_bytes": sum(info["bytes"] for info in files.values()),
                "normal_approximation": "two-sided Wilcoxon, continuity correction",
                "relative_paired_improvement": "100 * (F_snake - F_GA) / F_snake (F_snake > 0)",
                "relative_gap": "100 * (F_GA - F_opt) / F_opt, excluding zero denominators",
                "representative_ga_run": "median objective, tie-broken by seed",
            },
        },
    )
    manifest_path = output / "manifest.json"
    manifest_path.write_bytes(manifest_path.read_bytes().replace(b"\r\n", b"\n"))
    print(f"{len(files) + 1} files, {sum(path.stat().st_size for path in output.iterdir())} bytes")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    publish(args.source, args.output)


if __name__ == "__main__":
    main()
