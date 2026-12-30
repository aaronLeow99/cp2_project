from typing import cast
from uuid import UUID

from redis import Redis
from redis.exceptions import RedisError

from gatherx.modules.media.exceptions import MediaRateLimited, MediaUnavailable

# 10 uploads per hour per user (system_design §15.2, ADR 0031 decision 3).
UPLOAD_LIMIT = 10
UPLOAD_WINDOW_SECONDS = 3600
_COUNT = """
local count = redis.call('INCR', KEYS[1])
if count == 1 then
    redis.call('EXPIRE', KEYS[1], ARGV[1])
end
return count
"""


def limit_upload(redis: Redis, user_id: UUID) -> None:
    try:
        count = cast(
            int,
            redis.eval(_COUNT, 1, f"gatherx:media:upload:{user_id}", UPLOAD_WINDOW_SECONDS),
        )
    except RedisError as exc:
        raise MediaUnavailable from exc
    if count > UPLOAD_LIMIT:
        raise MediaRateLimited
