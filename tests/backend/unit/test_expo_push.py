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
    ticket = expo_push.send("ExpoPushToken[fixture]", body="A fixed line.", ttl=590)
    expo_push.receipt(ticket)
    assert [route for route, _ in calls] == ["send", "getReceipts"]
    # The whole message: one more field would be one more thing Expo and Google can read.
    assert calls[0][1] == {
        "to": "ExpoPushToken[fixture]",
        "title": "GatherX",
        "body": "A fixed line.",
        "channelId": "activity-updates",
        "priority": "high",
        "ttl": 590,
        "data": {"open": "notifications"},
    }
    assert calls[1][1] == {"ids": ["fixture-ticket"]}


@pytest.mark.parametrize(
    ("asked", "handed_over"),
    [
        (2_419_199, 2_419_199),
        (2_419_200, 2_419_200),  # 28 days, the most Firebase accepts
        (2_419_201, 2_419_200),
        (180 * 24 * 60 * 60, 2_419_200),  # the furthest an activity can be
    ],
)
def test_a_lifetime_is_cut_to_what_firebase_accepts(
    monkeypatch: pytest.MonkeyPatch, asked: int, handed_over: int
) -> None:
    sent: list[object] = []

    def post(_route: str, body: dict[str, object]) -> object:
        sent.append(body["ttl"])
        return {"status": "ok", "id": "fixture-ticket"}

    monkeypatch.setattr(expo_push, "_post", post)
    expo_push.send("ExpoPushToken[fixture]", body="A fixed line.", ttl=asked)
    assert sent == [handed_over]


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
        expo_push.send("ExpoPushToken[fixture]", body="A fixed line.", ttl=590)
    assert str(error.value) == "DeviceNotRegistered" and not error.value.retryable
