import hashlib
import json
import subprocess
import sys
from collections import Counter
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any

import pytest

ROOT = Path(__file__).resolve().parents[3]


def cli(*args: str) -> subprocess.CompletedProcess[bytes]:
    return subprocess.run(
        [sys.executable, "-m", "research.simulation.generate", *args],
        cwd=ROOT,
        capture_output=True,
        timeout=10,
        check=False,
    )


def dataset(*args: str) -> dict[str, Any]:
    result = cli(*args)
    assert result.returncode == 0, result.stderr.decode()
    return dict(json.loads(result.stdout))


def digest(value: object) -> str:
    canonical = json.dumps(value, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(canonical).hexdigest()


def test_synthetic_output_repeats_and_checksums_identify_inputs() -> None:
    args = ("--participants", "20", "--activities", "12")
    first = cli(*args, "--seed", "42")
    again = cli(*args, "--seed", "42")
    assert first.returncode == again.returncode == 0
    assert first.stdout == again.stdout
    bundle = json.loads(first.stdout)
    manifest = bundle["manifest"]
    assert manifest["dataset_version"] == "synthetic_v1"
    assert manifest["generator_version"]
    assert manifest["config"]["seed"] == 42
    assert manifest["config_hash"] == digest(manifest["config"])
    assert manifest["dataset_sha256"] == digest(bundle["tables"])
    different = dataset(*args, "--seed", "23")
    assert different["manifest"]["dataset_sha256"] != manifest["dataset_sha256"]
    assert different["manifest"]["config_hash"] != manifest["config_hash"]


def test_synthetic_time_order_and_confirmed_capacity() -> None:
    tables = dataset("--seed", "42", "--participants", "25", "--activities", "24")["tables"]
    participants = {row["id"] for row in tables["participants"]}
    activities = {row["id"]: row for row in tables["activities"]}
    bookings = {row["id"]: row for row in tables["rsvps"]}
    assert len(participants) == 25 and len(activities) == 24
    assert len(bookings) == len(tables["rsvps"])
    category_set = {"futsal", "badminton", "board-games"}
    assert {row["category"] for row in activities.values()} == category_set
    counts = Counter((row["activity_id"], row["participant_id"]) for row in bookings.values())
    rosters = Counter(row["activity_id"] for row in bookings.values())
    assert set(counts.values()) == {1}
    for booking in bookings.values():
        assert booking["participant_id"] in participants
        activity = activities[booking["activity_id"]]
        assert booking["status"] == "confirmed"
        assert activity["published_at"] <= booking["confirmed_at"] < activity["starts_at"]
        assert activity["starts_at"] < activity["ends_at"]
        assert 1 <= activity["min_players"] <= activity["max_players"]
        assert 1 <= rosters[activity["id"]] <= activity["max_players"]
    labels = tables["attendance_labels"]
    assert Counter(row["rsvp_id"] for row in labels) == Counter(bookings.keys())
    assert {row["label"] for row in labels} == {"attended", "no_show", "unknown"}
    for label in labels:
        activity = activities[bookings[label["rsvp_id"]]["activity_id"]]
        ended = datetime.fromisoformat(activity["ends_at"])
        recorded = datetime.fromisoformat(label["created_at"])
        due = ended + timedelta(hours=24)
        assert label["label_version"] == 1
        if label["label"] == "unknown":
            assert recorded == due and label["source"] == "timeout"
        else:
            assert ended <= recorded < due and label["source"] == "organiser"
    skill_keys = Counter((row["participant_id"], row["category"]) for row in tables["skills"])
    assert skill_keys == Counter(
        (person, category) for person in participants for category in category_set
    )
    for skill in tables["skills"]:
        assert 1 <= skill["self_skill"] <= 5
        assert skill["mu"] == 10 + 5 * skill["self_skill"]
        assert skill["sigma"] == 8.33


@pytest.mark.parametrize(("rate", "expected"), [("0", {"attended", "no_show"}), ("1", {"unknown"})])
def test_synthetic_missing_label_boundaries(rate: str, expected: set[str]) -> None:
    bundle = dataset("--seed", "42", "--unverified-rate", rate, "--activities", "48")
    assert {row["label"] for row in bundle["tables"]["attendance_labels"]} == expected


@pytest.mark.parametrize(
    "args",
    [
        ("--activities", "0"),
        ("--participants", "-1"),
        ("--unverified-rate", "nan"),
        ("--unverified-rate", "1.1"),
    ],
)
def test_invalid_simulation_arguments_report_usage(args: tuple[str, str]) -> None:
    result = cli(*args)
    assert result.returncode == 2
    assert result.stdout == b""
    assert b"error:" in result.stderr
