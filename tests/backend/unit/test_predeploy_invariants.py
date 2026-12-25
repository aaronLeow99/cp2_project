"""Unit and static checks for pre-deploy invariants (INV-06, 18, 21, 24, 25) and T-W7.05."""

from __future__ import annotations

import ast
import logging
from datetime import UTC, datetime, timedelta
from pathlib import Path
from uuid import uuid4

import pytest
from pydantic import ValidationError
from sqlalchemy import Float, Integer, Numeric

from gatherx.core.database import Base
from gatherx.core.logging import OmitAccessQuery
from gatherx.main import app as _app  # noqa: F401 - imports every ORM model into Base.metadata
from gatherx.modules.activities.schemas import ActivityCreate, ActivityPatch
from gatherx.modules.activities.service import _SLUG_PATTERN, NoticeActivity
from gatherx.modules.notifications.rules import RULES, Rule
from gatherx.modules.notifications.service import _activity_link, _calendar_text
from gatherx.modules.share.schemas import SharePreview

_BACKEND_SRC = Path(__file__).resolve().parents[3] / "backend" / "src" / "gatherx"
_CRITICAL_KINDS = {
    "rsvp_offer",
    "rsvp_changed",
    "venue_changed",
    "rsvp_removed",
    "activity_cancelled",
    "t24_standard",
    "t2_standard",
}


def test_inv06_no_integration_calls_inside_database_transactions() -> None:
    """INV-06: no external integration call appears inside a `with ...begin():` block."""
    violations: list[str] = []
    for path in sorted(_BACKEND_SRC.rglob("*.py")):
        source = path.read_text(encoding="utf-8")
        if "gatherx.integrations" not in source:
            continue
        tree = ast.parse(source, filename=str(path))
        symbols: set[str] = set()
        for node in ast.walk(tree):
            if (
                isinstance(node, ast.ImportFrom)
                and node.module
                and node.module.startswith("gatherx.integrations")
            ):
                for alias in node.names:
                    symbols.add(alias.asname or alias.name)
        if not symbols:
            continue

        def visit(node: ast.AST, in_tx: bool = False) -> None:
            now_tx = in_tx
            if isinstance(node, ast.With):
                for item in node.items:
                    expr = ast.unparse(item.context_expr)
                    if ".begin(" in expr:
                        now_tx = True
            if isinstance(node, ast.Call) and now_tx:
                called = ast.unparse(node.func)
                if called.split(".")[0] in symbols:
                    rel = path.relative_to(_BACKEND_SRC.parent.parent.parent)
                    violations.append(f"{rel}:{node.lineno} calls {called} inside transaction")
            for child in ast.iter_child_nodes(node):
                visit(child, now_tx)

        visit(tree)

    assert violations == []


def test_inv18_money_columns_and_schemas_use_non_negative_integer_minor_units() -> None:
    """INV-18: every monetary column is an integer minor unit, never float or decimal."""
    activities_table = Base.metadata.tables["activities"]
    fee_col = activities_table.c["fee_minor_units"]
    assert isinstance(fee_col.type, Integer)
    assert not isinstance(fee_col.type, (Float, Numeric))
    constraint_sql = [
        str(getattr(constraint, "sqltext", "")) for constraint in activities_table.constraints
    ]
    assert any("fee_minor_units >= 0" in sql for sql in constraint_sql), constraint_sql

    money_keywords = ("fee", "price", "amount", "cost", "minor_unit")
    bad_columns: list[str] = []
    for table in Base.metadata.tables.values():
        for column in table.columns:
            name = column.name.lower()
            if any(keyword in name for keyword in money_keywords) and not isinstance(
                column.type, Integer
            ):
                bad_columns.append(f"{table.name}.{column.name}: {column.type!r}")
    assert bad_columns == []

    now = datetime.now(UTC)
    base_create = {
        "category_id": str(uuid4()),
        "title": "Badminton Night",
        "starts_at": now + timedelta(hours=2),
        "ends_at": now + timedelta(hours=4),
        "min_players": 2,
        "max_players": 4,
        "venue_id": str(uuid4()),
    }
    assert ActivityCreate.model_validate({**base_create, "fee_minor_units": 0}).fee_minor_units == 0
    assert (
        ActivityCreate.model_validate({**base_create, "fee_minor_units": 1550}).fee_minor_units
        == 1550
    )
    for bad_fee in (-1, 12.5, "12.50"):
        with pytest.raises(ValidationError):
            ActivityCreate.model_validate({**base_create, "fee_minor_units": bad_fee})
        with pytest.raises(ValidationError):
            ActivityPatch.model_validate({"version": 1, "fee_minor_units": bad_fee})

    preview = SharePreview(
        title="Badminton Night",
        unlisted=False,
        starts_at=now + timedelta(hours=2),
        ends_at=now + timedelta(hours=4),
        fee_minor_units=2500,
        currency="MYR",
        occupied=2,
        max_players=4,
        category_code="sports",
        category_name="Sports",
        category_icon="sports",
        area_name="KL",
    )
    assert preview.fee_minor_units == 2500


def test_inv21_public_url_helpers_use_public_slug_and_reject_uuids() -> None:
    """INV-21: public links carry `public_slug`, never internal UUIDs."""
    activity_id = uuid4()
    slug = "Ab12Cd34Ef"
    assert _SLUG_PATTERN.fullmatch(slug) is not None
    assert _SLUG_PATTERN.fullmatch(str(activity_id)) is None
    assert _SLUG_PATTERN.fullmatch(activity_id.hex) is None
    now = datetime.now(UTC)
    activity = NoticeActivity(
        id=activity_id,
        title="Friday Badminton",
        public_slug=slug,
        status="published",
        starts_at=now + timedelta(hours=2),
        ends_at=now + timedelta(hours=4),
        schedule_version=1,
    )
    link = _activity_link(slug, "rsvp_offer")
    assert f"/a/{slug}" in link
    assert str(activity_id) not in link

    ics = _calendar_text(activity, "https://gatherx.me")
    url_lines = [line for line in ics.splitlines() if line.startswith("URL:")]
    assert url_lines == [f"URL:https://gatherx.me/a/{slug}"]
    assert str(activity_id) not in url_lines[0]


def test_inv24_critical_notification_rules_are_never_optional() -> None:
    """INV-24: every activity-critical notification kind cannot be suppressed by email opt-out."""
    for kind in _CRITICAL_KINDS:
        assert kind in RULES, f"Missing critical rule: {kind}"
        rule = RULES[kind]
        assert rule.critical is True, kind
        assert rule.email_optional is False, kind

    for kind, rule in RULES.items():
        if rule.critical:
            assert not rule.email_optional, kind

    with pytest.raises(AssertionError):
        Rule(channels=frozenset({"email"}), critical=True, email_optional=True)


def test_inv25_notification_module_never_reads_chat_mute_state() -> None:
    """INV-25: chat mute state is isolated to chat and never suppresses activity notifications."""
    notifications_dir = _BACKEND_SRC / "modules" / "notifications"
    for path in sorted(notifications_dir.rglob("*.py")):
        source = path.read_text(encoding="utf-8")
        assert "muted_until" not in source, path
        assert "ChatUserState" not in source, path


def test_tw705_sql_fstrings_are_confined_to_audited_outbox_helpers() -> None:
    """T-W7.05 / T-W0.06 audit guard: only audited outbox table/column helpers use SQL f-strings."""
    found: set[str] = set()
    for path in sorted(_BACKEND_SRC.rglob("*.py")):
        tree = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
        for node in ast.walk(tree):
            if isinstance(node, ast.Call):
                fn = node.func
                name = (
                    fn.id
                    if isinstance(fn, ast.Name)
                    else (fn.attr if isinstance(fn, ast.Attribute) else "")
                )
                if name in ("text", "execute", "exec_driver_sql"):
                    for arg in list(node.args) + [kw.value for kw in node.keywords]:
                        if isinstance(arg, (ast.JoinedStr, ast.BinOp)):
                            rel = path.relative_to(_BACKEND_SRC).as_posix()
                            found.add(rel)
    assert found == {"outbox/repository.py"}


def test_tw705_access_log_filter_redacts_ws_ticket_and_is_installed() -> None:
    """T-W7.05: Uvicorn HTTP and WebSocket loggers strip `?ticket=` and query parameters."""
    ws_record = logging.LogRecord(
        "uvicorn.error",
        logging.INFO,
        __file__,
        1,
        '%s - "WebSocket %s" [accepted]',
        ("127.0.0.1:54321", "/ws/me?ticket=secret-ticket-value"),
        None,
    )
    assert OmitAccessQuery().filter(ws_record)
    assert "secret-ticket-value" not in ws_record.getMessage()
    assert "/ws/me" in ws_record.getMessage()

    http_record = logging.LogRecord(
        "uvicorn.access",
        logging.INFO,
        __file__,
        1,
        '%s - "%s %s HTTP/%s" %d',
        ("127.0.0.1:54321", "GET", "/ws/me?ticket=secret-ticket-value", "1.1", 101),
        None,
    )
    assert OmitAccessQuery().filter(http_record)
    assert "secret-ticket-value" not in http_record.getMessage()

    for logger_name in ("uvicorn.access", "uvicorn.error"):
        filters = logging.getLogger(logger_name).filters
        assert any(isinstance(f, OmitAccessQuery) for f in filters), logger_name


def test_tw705_production_proxy_and_uvicorn_log_settings() -> None:
    """T-W7.05: production Uvicorn disables access log and Nginx omits IPs and query strings."""
    repo_root = _BACKEND_SRC.parent.parent.parent
    compose = (repo_root / "compose.prod.yaml").read_text(encoding="utf-8")
    assert "--no-access-log" in compose

    nginx = (repo_root / "infra" / "nginx" / "gatherx.conf").read_text(encoding="utf-8")
    log_lines = [
        line.strip() for line in nginx.splitlines() if line.strip().startswith("log_format")
    ]
    assert len(log_lines) == 1
    assert "$remote_addr" not in log_lines[0]
    assert "$args" not in log_lines[0]
    assert "$request_uri" not in log_lines[0]
    assert "$uri" in log_lines[0]


def test_apk_download_nginx_and_compose_configuration() -> None:
    """/download/ serves versioned APKs from a read-only mount outside the web release dir."""
    repo_root = _BACKEND_SRC.parent.parent.parent
    compose = (repo_root / "compose.prod.yaml").read_text(encoding="utf-8")
    assert "${GATHERX_DOWNLOAD_DIR:-/opt/gatherx/download}:/opt/gatherx/download:ro" in compose

    nginx = (repo_root / "infra" / "nginx" / "gatherx.conf").read_text(encoding="utf-8")
    assert "location ~ ^/download/?$" in nginx
    assert "include /opt/gatherx/download/latest*.conf;" in nginx
    assert 'CDN-Cache-Control "no-store" always;' in nginx
    assert 'Cloudflare-CDN-Cache-Control "no-store" always;' in nginx
    assert 'Cache-Control "no-store, no-cache, must-revalidate" always;' in nginx
    assert "application/vnd.android.package-archive apk;" in nginx
    assert "location /download/" in nginx
    assert "try_files $uri =404;" in nginx
