import json
from uuid import uuid4

from gatherx.realtime.schemas import ChatPollUpdated, parse_chat_event


def _envelope(activity_id: object, payload: dict[str, object]) -> str:
    return json.dumps(
        {
            "event_id": str(uuid4()),
            "event_type": "chat.poll_updated",
            "event_version": 1,
            "activity_id": str(activity_id),
            "occurred_at": "2030-01-01T00:00:00+00:00",
            "payload": payload,
        }
    )


def _payload(activity_id: object, **extra: object) -> dict[str, object]:
    return {
        "activity_id": str(activity_id),
        "message_id": str(uuid4()),
        "revision": 3,
        "voters": 2,
        "options": [{"id": str(uuid4()), "votes": 2}, {"id": str(uuid4()), "votes": 0}],
    } | extra


def test_a_poll_event_carries_counts_only() -> None:
    room = uuid4()
    raw = _envelope(room, _payload(room, user_id=str(uuid4()), voters_by_option={"x": ["y"]}))
    event = parse_chat_event(raw, room)
    assert isinstance(event, ChatPollUpdated)
    # A stray field in the broker payload never reaches a client.
    assert set(event.model_dump(mode="json")["payload"]) == {
        "activity_id",
        "message_id",
        "revision",
        "voters",
        "options",
    }
    assert all(
        set(option) == {"id", "votes"}
        for option in event.model_dump(mode="json")["payload"]["options"]
    )


def test_a_poll_event_for_another_room_or_in_a_bad_shape_is_ignored() -> None:
    room, other = uuid4(), uuid4()
    assert parse_chat_event(_envelope(other, _payload(other)), room) is None
    assert parse_chat_event(_envelope(room, _payload(other)), room) is None
    assert parse_chat_event(_envelope(room, _payload(room, revision=0)), room) is None
    assert parse_chat_event(_envelope(room, _payload(room, voters=-1)), room) is None
    assert parse_chat_event(_envelope(room, _payload(room, options=[{"id": "x"}])), room) is None
    assert parse_chat_event("not json", room) is None
    assert parse_chat_event(None, room) is None
