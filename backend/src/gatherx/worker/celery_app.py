from importlib import import_module

from gatherx.core.config import get_settings
from gatherx.worker.dispatch import drain_outbox, drain_push, drain_receipts, drain_scheduled

Celery = import_module("celery").Celery
Queue = import_module("kombu").Queue
app = Celery("gatherx", broker=get_settings().redis_url)
app.conf.update(
    timezone="UTC",
    enable_utc=True,
    task_default_queue="default",
    task_queues=tuple(Queue(queue) for queue in ("default", "notifications", "compute")),
    task_ignore_result=True,
    task_acks_late=True,
    worker_prefetch_multiplier=1,
    task_time_limit=100,
    task_routes={
        "gatherx.push.dispatch": {"queue": "notifications"},
        "gatherx.push.receipts": {"queue": "notifications"},
    },
    beat_schedule={
        "dispatch-outbox": {"task": "gatherx.outbox.dispatch", "schedule": 60.0},
        "dispatch-scheduled": {"task": "gatherx.scheduled.dispatch", "schedule": 60.0},
        "dispatch-push": {"task": "gatherx.push.dispatch", "schedule": 60.0},
        "check-push-receipts": {"task": "gatherx.push.receipts", "schedule": 900.0},
    },
)
app.task(name="gatherx.outbox.dispatch")(drain_outbox)
app.task(name="gatherx.scheduled.dispatch")(drain_scheduled)
app.task(name="gatherx.push.dispatch")(drain_push)
app.task(name="gatherx.push.receipts")(drain_receipts)
