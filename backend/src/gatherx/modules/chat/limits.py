from typing import cast
from uuid import UUID

from redis import Redis
from redis.exceptions import RedisError

from gatherx.modules.chat.exceptions import ChatRateLimited, ChatUnavailable

# Redis runs both sliding windows atomically against its own clock.
_RESERVE = """
local time = redis.call('TIME')
local now = tonumber(time[1]) * 1000 + math.floor(tonumber(time[2]) / 1000)
local windows = {10000, 60000}
local quotas = {10, 20}
for i, key in ipairs(KEYS) do
  redis.call('ZREMRANGEBYSCORE', key, '-inf', now - windows[i])
  if not redis.call('ZSCORE', key, ARGV[1]) and redis.call('ZCARD', key) >= quotas[i] then
    return 0
  end
end
for i, key in ipairs(KEYS) do
  redis.call('ZADD', key, 'NX', now, ARGV[1])
  redis.call('PEXPIRE', key, windows[i])
end
return 1
"""


def reserve(redis: Redis, user_id: UUID, activity_id: UUID, key: UUID) -> None:
    prefix = f"chat:send:{{{user_id}}}"
    try:
        allowed = cast(
            int, redis.eval(_RESERVE, 2, f"{prefix}:{activity_id}", prefix, f"{activity_id}:{key}")
        )
    except RedisError as error:
        raise ChatUnavailable from error
    if allowed == 0:
        raise ChatRateLimited
