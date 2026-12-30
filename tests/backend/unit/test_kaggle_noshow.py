import hashlib
import json
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[3]
HEADER = "PatientId,AppointmentID,ScheduledDay,AppointmentDay,Neighbourhood,No-show\n"


def validate(csv: str) -> subprocess.CompletedProcess[bytes]:
    return subprocess.run(
        [sys.executable, "-m", "research.pipelines.validate_kaggle_noshow", "-"],
        input=csv.encode("utf-8"),
        cwd=ROOT,
        capture_output=True,
        timeout=10,
        check=False,
    )


def test_inv11_kaggle_labels_and_calendar_dates() -> None:
    sample = (
        "\ufeff"
        + HEADER
        + "fictional-patient-a,101,2016-05-01T17:00:00Z,2016-05-01T00:00:00Z,Private A,Yes\n"
        + "fictional-patient-b,102,2016-05-01T16:00:00Z,2016-05-02T00:00:00Z,Private B,No\n"
        + "fictional-patient-c,103,2016-05-01T17:00:00Z,2016-05-03T00:00:00Z,Private C,\n"
    )
    result = validate(sample)
    assert result.returncode == 0, result.stderr.decode()
    report = json.loads(result.stdout)
    assert report["input_sha256"] == hashlib.sha256(sample.encode("utf-8")).hexdigest()
    assert report["appointment_precision"] == "date"
    assert report["booking_lead_days"] == {"same_day": 1, "advance": 2}
    assert report["labels"] == {"attended": 1, "no_show": 1, "unknown": 1}
    assert report["rows"] == {"read": 3, "accepted": 3, "supervised": 2, "rejected": {}}
    assert report["appointment_days"] == {"first": "2016-05-01", "last": "2016-05-03"}
    for private in (b"fictional-patient", b"Private A", b"2016-05-01T17:00:00Z"):
        assert private not in result.stdout and private not in result.stderr


def test_kaggle_invalid_and_duplicate_rows_are_counted() -> None:
    sample = HEADER + (
        "p,101,2016-05-02T10:00:00Z,2016-05-01T00:00:00Z,place,Yes\n"
        "p,102,2016-05-02T10:00:00Z,broken-date,place,Yes\n"
        "p,103,2016-05-01T10:00:00Z,2016-05-02T00:00:00Z,place,Maybe\n"
        "p,104,2016-05-01T10:00:00Z,2016-05-02T00:00:00Z,place\n"
        "p,105,2016-05-01T10:00:00Z,2016-05-02T00:00:00Z,place,No\n"
        "p,105,2016-05-01T10:00:00Z,2016-05-02T00:00:00Z,place,Yes\n"
        "p,bad-id,2016-05-01T10:00:00Z,2016-05-02T00:00:00Z,place,Yes\n"
    )
    result = validate(sample)
    assert result.returncode == 0, result.stderr.decode()
    report = json.loads(result.stdout)
    assert report["labels"] == {"attended": 1, "no_show": 0, "unknown": 0}
    assert report["rows"] == {
        "read": 7,
        "accepted": 1,
        "supervised": 1,
        "rejected": {
            "appointment_before_booking": 1,
            "invalid_date": 1,
            "invalid_label": 1,
            "malformed_row": 1,
            "duplicate_appointment_id": 1,
            "invalid_appointment_id": 1,
        },
    }


@pytest.mark.parametrize(
    "sample",
    [
        "",
        "PatientId,AppointmentID,No-show\nprivate,101,Yes\n",
        HEADER.replace("PatientId", "AppointmentID"),
        HEADER,
        HEADER + '"unterminated,101,broken-date,broken-date,place,Yes\n',
    ],
)
def test_kaggle_invalid_files_fail_without_row_data(sample: str) -> None:
    result = validate(sample)
    assert result.returncode == 2
    assert result.stdout == b""
    assert b"error:" in result.stderr
    assert b"private" not in result.stderr
