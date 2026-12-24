from collections.abc import Collection
from datetime import datetime, timedelta
from hashlib import sha256
from typing import Literal, cast
from uuid import UUID

from redis import Redis
from redis.exceptions import RedisError

from gatherx.core.errors import ApiError
from gatherx.modules.activities.exceptions import InvalidActivity
from gatherx.modules.activities.schemas import ActivityFields

_START_FIELDS = frozenset({"starts_at", "ends_at"})
_LIMITS = {
    "title": (2, 80),
    "description": (0, 1000),
    "min_players": (1, 100),
    "max_players": (2, 100),
    "waitlist_capacity": (0, 50),
    "fee_minor_units": (0, 50_000),
}


def validate_activity(
    fields: ActivityFields,
    edited: Collection[str],
    now: datetime,
    *,
    minimum_lead: timedelta = timedelta(minutes=15),
) -> None:
    for name, (minimum, maximum) in _LIMITS.items():
        if name not in edited:
            continue
        value = getattr(fields, name)
        size = len(value) if isinstance(value, str) else value
        if not minimum <= size <= maximum or (name == "fee_minor_units" and 0 < size < 100):
            raise InvalidActivity
    if "starts_at" in edited and not (
        now + minimum_lead <= fields.starts_at <= now + timedelta(days=180)
    ):
        raise InvalidActivity
    if _START_FIELDS.intersection(edited) and fields.ends_at - fields.starts_at > timedelta(
        hours=12
    ):
        raise InvalidActivity


def validate_venue(name: str, address: str) -> None:
    if len(name) > 120 or len(address) > 300:
        raise InvalidActivity


def validate_payment_note(note: str | None) -> None:
    if note is not None and len(note) > 500:
        raise InvalidActivity


class WriteRateLimited(ApiError):
    status = 429
    code = "RATE_LIMITED"
    message = "Too many creations. Try again later."


class WriteLimitUnavailable(ApiError):
    status = 503
    code = "SERVICE_UNAVAILABLE"
    message = "Creation is temporarily unavailable."


_CREATE_LIMIT = """
local counter, limit, window, key, fingerprint = KEYS[1], tonumber(ARGV[1]),
    tonumber(ARGV[2]), ARGV[3], ARGV[4]
if key ~= '' then
    local previous = redis.call('HGET', counter, key)
    if previous then
        return previous == fingerprint and 1 or -1
    end
end
local count = tonumber(redis.call('HGET', counter, 'count') or '0')
if count >= limit then
    return 0
end
redis.call('HINCRBY', counter, 'count', 1)
if key ~= '' then
    redis.call('HSET', counter, key, fingerprint)
end
if count == 0 then
    redis.call('EXPIRE', counter, window)
end
return 1
"""


def limit_create(
    redis: Redis,
    user_id: UUID,
    resource: Literal["activity", "venue"],
    key: str | None,
    fingerprint: str,
) -> None:
    """Reserve one slot per request key and payload in the current counter window."""
    token = sha256(key.encode()).hexdigest() if key else ""
    try:
        result = cast(
            int,
            redis.eval(
                _CREATE_LIMIT,
                1,
                f"gatherx:create:{resource}:{user_id}",
                10 if resource == "activity" else 20,
                3600,
                token,
                fingerprint,
            ),
        )
    except RedisError as exc:
        raise WriteLimitUnavailable from exc
    if result == -1:
        raise InvalidActivity
    if result == 0:
        raise WriteRateLimited
