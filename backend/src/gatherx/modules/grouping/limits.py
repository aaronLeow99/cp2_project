from typing import cast
from uuid import UUID

from redis import Redis
from redis.exceptions import RedisError

from gatherx.modules.grouping.exceptions import SuggestionsRateLimited, SuggestionsUnavailable

# Every suggestion is a search on the server. Per host, for all their activities together.
SUGGESTIONS = 30
WINDOW_SECONDS = 600
_COUNT = """
local count = redis.call('INCR', KEYS[1])
if count == 1 then
    redis.call('EXPIRE', KEYS[1], ARGV[1])
end
return count
"""


def count_suggestion(redis: Redis, host_id: UUID) -> None:
    try:
        count = cast(
            int, redis.eval(_COUNT, 1, f"gatherx:teams:suggestion:{host_id}", WINDOW_SECONDS)
        )
    except RedisError as error:
        raise SuggestionsUnavailable from error
    if count > SUGGESTIONS:
        raise SuggestionsRateLimited
