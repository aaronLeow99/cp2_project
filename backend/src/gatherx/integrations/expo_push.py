import json
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from gatherx.core.config import get_settings

_BASE = "https://exp.host/--/api/v2/push"
# The longest lifetime Firebase accepts, 28 days in seconds. An activity can be 180 days away, and
# a push with a longer one would not be delivered at all.
MAX_TTL = 28 * 24 * 60 * 60
_ERRORS = frozenset(
    {
        "DeviceNotRegistered",
        "MessageTooBig",
        "MessageRateExceeded",
        "MismatchSenderId",
        "InvalidCredentials",
    }
)


class PushError(Exception):
    def __init__(self, code: str, *, retryable: bool = False) -> None:
        super().__init__(code)
        self.code = code
        self.retryable = retryable


def _post(route: str, body: dict[str, object]) -> object:
    headers = {"Content-Type": "application/json", "Accept": "application/json"}
    access_token = get_settings().expo_access_token
    if access_token is not None and access_token.get_secret_value():
        headers["Authorization"] = f"Bearer {access_token.get_secret_value()}"
    request = Request(f"{_BASE}/{route}", json.dumps(body).encode(), headers, method="POST")
    try:
        with urlopen(request, timeout=5) as response:
            result: object = json.load(response)
    except HTTPError as error:
        raise PushError(
            "ProviderHttpError", retryable=error.code == 429 or error.code >= 500
        ) from None
    except URLError, TimeoutError, ValueError:
        raise PushError("ProviderUnavailable", retryable=True) from None
    if not isinstance(result, dict) or "data" not in result:
        raise PushError("ProviderInvalidResponse", retryable=True)
    return result["data"]


def _successful(data: object) -> dict[str, object]:
    if not isinstance(data, dict):
        raise PushError("ProviderInvalidResponse", retryable=True)
    if data.get("status") == "ok":
        return data
    details = data.get("details")
    error = details.get("error") if isinstance(details, dict) else None
    code = error if isinstance(error, str) and error in _ERRORS else "ProviderRejected"
    raise PushError(code, retryable=code == "MessageRateExceeded")


def send(expo_token: str, *, body: str, ttl: int) -> str:
    """Hand one push to Expo; `ttl` is how many seconds it may still be delivered, cut to `MAX_TTL`.

    Priority is high for every kind: Android may hold a normal one until the phone wakes, and with
    a short `ttl` it would then never arrive. The channel is the one the App has created since its
    first version; a phone does not show a push for a channel it does not have. `data` only tells
    the App which page to open (D-29): no id, name, place or time.
    """
    data = _post(
        "send",
        {
            "to": expo_token,
            "title": "GatherX",
            "body": body,
            "channelId": "activity-updates",
            "priority": "high",
            "ttl": min(ttl, MAX_TTL),
            "data": {"open": "notifications"},
        },
    )
    ticket = _successful(data).get("id")
    if not isinstance(ticket, str) or not 1 <= len(ticket) <= 128:
        raise PushError("ProviderInvalidResponse", retryable=True)
    return ticket


def receipt(ticket: str) -> None:
    results = _post("getReceipts", {"ids": [ticket]})
    if not isinstance(results, dict) or ticket not in results:
        raise PushError("ReceiptPending", retryable=True)
    _successful(results[ticket])
