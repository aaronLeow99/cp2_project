from importlib import import_module

import structlog

from gatherx.core.config import get_settings

EMAIL_DISPATCH = "gatherx.email.dispatch"
EMAIL_QUEUE = "email"
_logger = structlog.get_logger(__name__)


def kick_email(request_id: str) -> None:
    """Try to wake the mail dispatcher. Beat will claim anything it misses."""
    _kick(EMAIL_DISPATCH, EMAIL_QUEUE, request_id, "email_kick_failed")


def kick_activity_events(request_id: str) -> None:
    _kick("gatherx.outbox.dispatch", "default", request_id, "activity_event_kick_failed")


def kick_scheduled(request_id: str) -> None:
    _kick("gatherx.scheduled.dispatch", "default", request_id, "scheduled_kick_failed")


def kick_push(request_id: str) -> None:
    _kick("gatherx.push.dispatch", "notifications", request_id, "push_kick_failed")


def _kick(task: str, queue: str, request_id: str, failure: str) -> None:
    try:
        celery = import_module("celery").Celery
        with celery("gatherx-dispatch-producer", broker=get_settings().redis_url) as producer:
            producer.conf.broker_transport_options = {
                "socket_connect_timeout": 1.0,
                "socket_timeout": 1.0,
                "retry_on_timeout": False,
            }
            producer.send_task(task, queue=queue, retry=False, ignore_result=True)
    except Exception as error:
        _logger.warning(failure, request_id=request_id, error_type=type(error).__name__)
