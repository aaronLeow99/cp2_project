import asyncio
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager, suppress
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from time import monotonic
from typing import Literal
from uuid import UUID, uuid4

import structlog
from fastapi import WebSocket
from pydantic import BaseModel, TypeAdapter, ValidationError
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool
from starlette.websockets import WebSocketDisconnect

from gatherx.core.database import get_engine
from gatherx.core.security import InvalidCredentials
from gatherx.integrations.realtime import CONTROL_CHANNEL, subscribe_multiplex
from gatherx.modules.activities import service as activities
from gatherx.modules.auth import service as auth
from gatherx.modules.rsvp import service as rsvp
from gatherx.realtime.schemas import (
    ActivityCancelled,
    ActivityEvent,
    ChatEvent,
    RsvpUpdated,
    parse_activity_event,
    parse_chat_event,
    parse_notification_event,
)

logger = structlog.get_logger()
_RETENTION = timedelta(days=30)
_SESSION_RECHECK_SECONDS = 5


class Membership(BaseModel):
    kind: Literal["membership"]
    activity_id: UUID
    user_id: UUID | None = None


class Cancelled(BaseModel):
    kind: Literal["cancelled"]
    activity_id: UUID
    version: int


class Logout(BaseModel):
    kind: Literal["logout"]
    family_id: UUID


_control = TypeAdapter(Membership | Cancelled | Logout)


@dataclass(frozen=True)
class Room:
    host: bool
    deadline: datetime


@dataclass(frozen=True)
class Frame:
    data: dict[str, object]
    room: UUID | None = None
    terminal: bool = False


@dataclass(eq=False)
class Peer:
    user: UUID
    family: UUID
    rooms: dict[UUID, Room] = field(default_factory=dict)
    output: asyncio.Queue[Frame | int] = field(default_factory=lambda: asyncio.Queue(maxsize=64))
    expires: datetime | None = None
    stopped: bool = False

    def emit(self, frame: Frame) -> None:
        if self.stopped:
            return
        try:
            self.output.put_nowait(frame)
        except asyncio.QueueFull:
            self.stop(1013)

    def stop(self, code: int) -> None:
        self.stopped = True
        while not self.output.empty():
            self.output.get_nowait()
        self.output.put_nowait(code)

    def drop(self, activity_id: UUID, terminal: Frame | None = None) -> None:
        if self.rooms.pop(activity_id, None) is None:
            return
        self.emit(
            terminal
            or Frame(
                _envelope(
                    "activity.access_changed", activity_id, {"activity_id": str(activity_id)}
                ),
                activity_id,
                True,
            )
        )


def _envelope(kind: str, activity_id: UUID, payload: dict[str, object]) -> dict[str, object]:
    return {
        "event_id": str(uuid4()),
        "event_type": kind,
        "event_version": 1,
        "activity_id": str(activity_id),
        "occurred_at": datetime.now(UTC).isoformat(),
        "payload": payload,
    }


def _live_families(peers: list[Peer]) -> dict[UUID, datetime]:
    with Session(get_engine()) as session:
        return auth.live_websocket_families(
            session, {peer.family for peer in peers}, datetime.now(UTC)
        )


def _snapshot(
    peers: list[Peer], activity_id: UUID | None
) -> tuple[dict[UUID, datetime], dict[UUID, dict[UUID, Room]]]:
    now = datetime.now(UTC)
    users = {peer.user for peer in peers}
    rooms: dict[UUID, dict[UUID, Room]] = {user: {} for user in users}
    with Session(get_engine()) as session:
        families = auth.live_websocket_families(session, {peer.family for peer in peers}, now)
        permitted = activities.socket_rooms(
            session,
            users,
            rsvp.socket_seats(users, now),
            now - _RETENTION,
            activity_id,
        )
    for user_id, room_id, host, ends_at, offer_until in permitted:
        retention_end = ends_at + _RETENTION
        deadline = min(retention_end, offer_until) if offer_until is not None else retention_end
        rooms[user_id][room_id] = Room(host, deadline)
    return families, rooms


class Hub:
    """One Redis subscriber per API process, active only while Web peers exist."""

    def __init__(self) -> None:
        self.peers: set[Peer] = set()
        self.lock = asyncio.Lock()
        self.listener: asyncio.Task[None] | None = None

    @asynccontextmanager
    async def connect(self, peer: Peer) -> AsyncIterator[None]:
        async with self.lock:
            try:
                if self.listener is None or self.listener.done():
                    ready = asyncio.get_running_loop().create_future()
                    self.listener = asyncio.create_task(self._listen(ready))
                    await ready
                families, rooms = await run_in_threadpool(_snapshot, [peer], None)
                peer.expires = families.get(peer.family)
                if peer.expires is None:
                    raise InvalidCredentials
                peer.rooms = rooms[peer.user]
                self.peers.add(peer)
            except BaseException:
                if not self.peers:
                    await self.close()
                raise
        try:
            yield
        finally:
            async with self.lock:
                self.peers.discard(peer)
                if not self.peers:
                    await self.close()

    async def close(self) -> None:
        if self.listener:
            self.listener.cancel()
            with suppress(asyncio.CancelledError):
                await self.listener
            self.listener = None

    async def _listen(self, ready: asyncio.Future[None]) -> None:
        try:
            async with subscribe_multiplex() as sub:
                ready.set_result(None)
                next_session_check = monotonic() + _SESSION_RECHECK_SECONDS
                while True:
                    message = await sub.get_message(ignore_subscribe_messages=True, timeout=0.5)
                    async with self.lock:
                        if message is not None:
                            await self._handle(message["channel"], message["data"])
                        await self._expire()
                        if monotonic() >= next_session_check:
                            await self._check_sessions(
                                [peer for peer in self.peers if not peer.stopped]
                            )
                            next_session_check = monotonic() + _SESSION_RECHECK_SECONDS
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            if not ready.done():
                ready.set_exception(exc)
            logger.warning("socket_subscription_failed", error_type=type(exc).__name__)
            for peer in self.peers:
                peer.stop(1013)

    async def _expire(self) -> None:
        now = datetime.now(UTC)
        expired = [
            peer
            for peer in self.peers
            if not peer.stopped
            and (
                (peer.expires is not None and peer.expires <= now)
                or any(room.deadline <= now for room in peer.rooms.values())
            )
        ]
        if not expired:
            return
        families, rooms = await run_in_threadpool(_snapshot, expired, None)
        for peer in expired:
            peer.expires = families.get(peer.family)
            if peer.expires is None:
                peer.stop(1008)
                continue
            for room_id in peer.rooms.keys() - rooms[peer.user].keys():
                peer.drop(room_id)
            peer.rooms.update(rooms[peer.user])

    async def _handle(self, channel: bytes, raw: bytes) -> None:
        if channel == CONTROL_CHANNEL.encode("ascii"):
            try:
                signal = _control.validate_json(raw)
            except ValidationError:
                return
            if isinstance(signal, Logout):
                for peer in self.peers:
                    if peer.family == signal.family_id:
                        peer.stop(1008)
                return
            if isinstance(signal, Membership):
                await self._dispatch(signal.activity_id, signal.user_id)
            else:
                frame = Frame(
                    _envelope(
                        "activity.cancelled",
                        signal.activity_id,
                        {
                            "activity_id": str(signal.activity_id),
                            "status": "cancelled",
                            "version": signal.version,
                        },
                    ),
                    signal.activity_id,
                    True,
                )
                await self._dispatch(signal.activity_id, terminal=frame)
            return
        try:
            activity_id = UUID(channel.decode("ascii").rsplit(":", 1)[1])
        except ValueError, IndexError:
            return
        notice = parse_notification_event(raw, activity_id)
        if notice is not None:
            await self._notify(notice.payload.user_id, notice.model_dump(mode="json"))
            return
        event = parse_activity_event(raw, activity_id)
        if event is None:
            chat = parse_chat_event(raw, activity_id)
            if chat is not None:
                await self._dispatch(activity_id, event=chat)
            return
        if isinstance(event, ActivityCancelled):
            frame = Frame(event.model_dump(mode="json"), activity_id, True)
            await self._dispatch(activity_id, terminal=frame)
            return
        target = event.payload.user_id if isinstance(event, RsvpUpdated) else None
        await self._dispatch(activity_id, target, event=event)

    async def _check_sessions(self, peers: list[Peer]) -> None:
        if not peers:
            return
        families = await run_in_threadpool(_live_families, peers)
        for peer in peers:
            peer.expires = families.get(peer.family)
            if peer.expires is None:
                peer.stop(1008)

    async def _notify(self, user_id: UUID, data: dict[str, object]) -> None:
        peers = [peer for peer in self.peers if not peer.stopped and peer.user == user_id]
        await self._check_sessions(peers)
        for peer in peers:
            peer.emit(Frame(data))

    async def _dispatch(
        self,
        activity_id: UUID,
        target: UUID | None = None,
        *,
        event: ActivityEvent | ChatEvent | None = None,
        terminal: Frame | None = None,
    ) -> None:
        peers = [
            peer
            for peer in self.peers
            if not peer.stopped and (activity_id in peer.rooms or peer.user == target)
        ]
        if not peers:
            return
        families, rooms = await run_in_threadpool(_snapshot, peers, activity_id)
        for peer in peers:
            peer.expires = families.get(peer.family)
            if peer.expires is None:
                peer.stop(1008)
                continue
            room = rooms[peer.user].get(activity_id)
            if room is None:
                peer.drop(activity_id, terminal)
                continue
            peer.rooms[activity_id] = room
            if event is not None and (
                not isinstance(event, RsvpUpdated) or room.host or peer.user == target
            ):
                peer.emit(Frame(event.model_dump(mode="json"), activity_id))


async def serve(socket: WebSocket, peer: Peer) -> None:
    async def outgoing() -> None:
        while True:
            frame = await peer.output.get()
            if isinstance(frame, int):
                await socket.close(frame)
                return
            if not peer.stopped and (
                frame.room is None or frame.terminal or frame.room in peer.rooms
            ):
                await socket.send_json(frame.data)

    async def incoming() -> None:
        while True:
            packet = await socket.receive()
            if packet["type"] == "websocket.disconnect":
                return
            if packet.get("text") == "ping" and not peer.stopped:
                families = await run_in_threadpool(_live_families, [peer])
                if peer.family in families:
                    peer.emit(Frame({"type": "pong"}))
                else:
                    peer.stop(1008)

    tasks = [asyncio.create_task(outgoing()), asyncio.create_task(incoming())]
    try:
        done, _ = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
        for task in done:
            task.result()
    except WebSocketDisconnect:
        pass
    finally:
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
