from collections.abc import Sequence

from gatherx.core.errors import ApiError
from gatherx.modules.account.schemas import OpenActivity


class HostingNotEnded(ApiError):
    status = 409
    code = "HOSTING_NOT_ENDED"
    message = "Cancel the activities you host, or wait until they end"

    def __init__(self, activities: Sequence[OpenActivity]) -> None:
        super().__init__(self.code)
        self.activities = list(activities)
