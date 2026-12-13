import json
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from uuid import UUID

from redis.asyncio import Redis
from redis.asyncio.client import PubSub
from redis.exceptions import ConnectionError as RedisConnectionError

from gatherx.core.config import get_settings
from gatherx.core.redis_client import get_redis
from gatherx.outbox.repository import Claim

_PUBLISH_ONCE = """
if redis.call('EXISTS', KEYS[1]) == 0 then
    redis.call('PUBLISH', ARGV[1], ARGV[2])
    redis.call('SET', KEYS[1], '1', 'EX', ARGV[3])
end
"""


def activity_channel(activity_id: UUID) -> str:
    return f"gatherx:activity:{activity_id}"


@asynccontextmanager
async def subscribe_activity(activity_id: UUID) -> AsyncIterator[PubSub]:
    async with (
        Redis.from_url(
            get_settings().redis_url, socket_timeout=3, socket_connect_timeout=2
        ) as client,
        client.pubsub() as subscription,
    ):
        await subscription.subscribe(activity_channel(activity_id))
        acknowledgement = await subscription.get_message(timeout=2)
        if acknowledgement is None or acknowledgement["type"] != "subscribe":
            raise RedisConnectionError("Activity channel subscription unavailable")
        yield subscription


def publish_activity_event(claim: Claim) -> None:
    activity_id = str(UUID(str(claim.payload["activity_id"])))
    envelope = {
        "event_id": str(claim.id),
        "event_type": claim.kind,
        "event_version": claim.version,
        "activity_id": activity_id,
        "occurred_at": claim.occurred_at.isoformat(),
        "payload": claim.payload,
    }
    get_redis().eval(
        _PUBLISH_ONCE,
        1,
        f"gatherx:broker-publish:{claim.id}",
        activity_channel(UUID(activity_id)),
        json.dumps(envelope),
        7 * 24 * 60 * 60,
    )
