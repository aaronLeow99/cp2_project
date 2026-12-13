import pytest

from gatherx.integrations import expo_push


def test_expo_ticket_and_receipt_are_separate(monkeypatch: pytest.MonkeyPatch) -> None:
    calls: list[tuple[str, dict[str, object]]] = []

    def post(route: str, body: dict[str, object]) -> object:
        calls.append((route, body))
        if route == "send":
            return {"status": "ok", "id": "fixture-ticket"}
        return {"fixture-ticket": {"status": "ok"}}

    monkeypatch.setattr(expo_push, "_post", post)
    ticket = expo_push.send("ExpoPushToken[fixture]")
    expo_push.receipt(ticket)
    assert [route for route, _ in calls] == ["send", "getReceipts"]
    assert calls[0][1]["channelId"] == "activity-updates"
    assert calls[1][1] == {"ids": ["fixture-ticket"]}


def test_absent_receipt_is_retryable(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(expo_push, "_post", lambda _route, _body: {})
    with pytest.raises(expo_push.PushError) as error:
        expo_push.receipt("pending")
    assert error.value.code == "ReceiptPending" and error.value.retryable


def test_rejection_never_exposes_provider_message(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(
        expo_push,
        "_post",
        lambda _route, _body: {
            "status": "error",
            "message": "fixture secret",
            "details": {"error": "DeviceNotRegistered"},
        },
    )
    with pytest.raises(expo_push.PushError) as error:
        expo_push.send("ExpoPushToken[fixture]")
    assert str(error.value) == "DeviceNotRegistered" and not error.value.retryable
