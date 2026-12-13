from importlib import import_module

import structlog

from gatherx.core.config import get_settings

EMAIL_DISPATCH = "gatherx.email.dispatch"
EMAIL_QUEUE = "email"
_logger = structlog.get_logger(__name__)


def kick_email(request_id: str) -> None:
    """Try to wake the mail dispatcher. Beat will claim anything it misses."""
    try:
        celery = import_module("celery").Celery
        with celery("gatherx-email-producer", broker=get_settings().redis_url) as producer:
            producer.conf.broker_transport_options = {
                "socket_connect_timeout": 1.0,
                "socket_timeout": 1.0,
                "retry_on_timeout": False,
            }
            producer.send_task(EMAIL_DISPATCH, queue=EMAIL_QUEUE, retry=False, ignore_result=True)
    except Exception as error:
        _logger.warning("email_kick_failed", request_id=request_id, error_type=type(error).__name__)
