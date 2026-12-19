from importlib import import_module

from gatherx.core.config import get_settings
from gatherx.integrations.task_queue import EMAIL_DISPATCH, EMAIL_QUEUE
from gatherx.worker.dispatch import (
    drain_badge_notices,
    drain_badges,
    drain_email,
    drain_notifications,
    drain_outbox,
    drain_push,
    drain_receipts,
    drain_scheduled,
    purge_infrastructure,
)

Celery = import_module("celery").Celery
Queue = import_module("kombu").Queue
crontab = import_module("celery.schedules").crontab
app = Celery("gatherx", broker=get_settings().redis_url)
app.conf.update(
    timezone="UTC",
    enable_utc=True,
    task_default_queue="default",
    task_queues=tuple(
        Queue(queue) for queue in ("default", "notifications", "compute", EMAIL_QUEUE)
    ),
    task_ignore_result=True,
    task_acks_late=True,
    worker_prefetch_multiplier=1,
    task_time_limit=100,
    task_routes={
        EMAIL_DISPATCH: {"queue": EMAIL_QUEUE},
        "gatherx.push.dispatch": {"queue": "notifications"},
        "gatherx.notifications.dispatch": {"queue": "notifications"},
        "gatherx.push.receipts": {"queue": "notifications"},
    },
    beat_schedule={
        "purge-infrastructure": {
            "task": "gatherx.infrastructure.purge",
            "schedule": crontab(hour=3, minute=15),
        },
        "dispatch-email": {"task": EMAIL_DISPATCH, "schedule": 30.0},
        "dispatch-outbox": {"task": "gatherx.outbox.dispatch", "schedule": 60.0},
        "dispatch-scheduled": {"task": "gatherx.scheduled.dispatch", "schedule": 60.0},
        "dispatch-push": {"task": "gatherx.push.dispatch", "schedule": 60.0},
        "dispatch-notifications": {"task": "gatherx.notifications.dispatch", "schedule": 30.0},
        "dispatch-badges": {"task": "gatherx.badges.dispatch", "schedule": 30.0},
        "dispatch-badge-notices": {"task": "gatherx.badges.notices", "schedule": 30.0},
        "check-push-receipts": {"task": "gatherx.push.receipts", "schedule": 900.0},
    },
)
app.task(name=EMAIL_DISPATCH)(drain_email)
app.task(name="gatherx.infrastructure.purge")(purge_infrastructure)
app.task(name="gatherx.outbox.dispatch")(drain_outbox)
app.task(name="gatherx.scheduled.dispatch")(drain_scheduled)
app.task(name="gatherx.push.dispatch")(drain_push)
app.task(name="gatherx.notifications.dispatch")(drain_notifications)
app.task(name="gatherx.push.receipts")(drain_receipts)
app.task(name="gatherx.badges.dispatch")(drain_badges)
app.task(name="gatherx.badges.notices")(drain_badge_notices)
