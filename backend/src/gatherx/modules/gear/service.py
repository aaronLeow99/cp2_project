from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Literal, cast
from uuid import UUID, uuid4

from sqlalchemy.orm import Session

from gatherx.core.gear import GearItemInput, GearKind, valid_checklist
from gatherx.integrations.task_queue import kick_activity_events
from gatherx.modules.activities import service as activities
from gatherx.modules.activities.exceptions import ActivityNotFound, ActivityPermissionDenied
from gatherx.modules.gear import repository
from gatherx.modules.gear.exceptions import (
    GearAlreadyClaimed,
    GearItemNotFound,
    GearLocked,
    InvalidGear,
)
from gatherx.modules.gear.models import GearCheck, GearClaim, GearItem
from gatherx.modules.gear.schemas import GearItemView, GearList
from gatherx.modules.rsvp import service as rsvp
from gatherx.modules.users.service import get_display_names
from gatherx.outbox.repository import enqueue_chat_notice


@dataclass(frozen=True)
class Access:
    activity: activities.GearActivity
    seats: dict[UUID, datetime]
    user_id: UUID
    now: datetime

    @property
    def host(self) -> bool:
        return self.user_id == self.activity.host_id

    @property
    def can_manage(self) -> bool:
        return self.host and (
            self.activity.status == "draft"
            or self.activity.status == "published"
            and self.now < self.activity.starts_at
        )

    @property
    def can_use(self) -> bool:
        return self.activity.status == "published" and self.now < self.activity.ends_at

    def active(self, user_id: UUID, since: datetime) -> bool:
        if user_id == self.activity.host_id:
            return True
        joined = self.seats.get(user_id)
        return joined is not None and since >= joined


def _access(session: Session, activity_id: UUID, user_id: UUID, *, write: bool) -> Access:
    activity = activities.gear_activity(session, activity_id, write=write)
    if activity is None:
        raise ActivityNotFound
    now = datetime.now(UTC)
    seats = (
        rsvp.gear_seats(session, activity_id, now)
        if activity.status in ("published", "completed")
        else {}
    )
    if user_id != activity.host_id and user_id not in seats:
        activities.require_roster_access(
            session,
            activity_id,
            user_id,
            rsvp.limited_activities(user_id),
            rsvp.historical_activities(user_id),
        )
        raise ActivityPermissionDenied
    return Access(activity, seats, user_id, now)


def _item(session: Session, activity_id: UUID, item_id: UUID) -> GearItem:
    found = repository.item(session, activity_id, item_id)
    if found is None:
        raise GearItemNotFound
    return found


def _new_item(
    activity_id: UUID, actor: UUID, data: GearItemInput, position: int, now: datetime
) -> GearItem:
    return GearItem(
        id=uuid4(),
        activity_id=activity_id,
        kind=data.kind,
        label=data.label,
        label_key=data.label.lower(),
        label_version=1,
        position=position,
        created_by=actor,
        created_at=now,
        updated_at=now,
    )


def create_initial(
    session: Session, activity_id: UUID, actor: UUID, items: list[GearItemInput]
) -> None:
    """Called in the activity creation transaction through the app composition root."""
    if not valid_checklist(items):
        raise InvalidGear
    now = datetime.now(UTC)
    session.add_all(_new_item(activity_id, actor, item, pos, now) for pos, item in enumerate(items))


def read(session: Session, activity_id: UUID, user_id: UUID) -> GearList:
    with session.begin():
        access = _access(session, activity_id, user_id, write=False)
        rows = repository.items(session, activity_id)
        ids = [item.id for item in rows]
        by_item = {
            c.item_id: c
            for c in repository.claims(session, ids)
            if access.active(c.user_id, c.claimed_at)
        }
        names = get_display_names(session, {claim.user_id for claim in by_item.values()})
        ticks = repository.checks(session, ids, user_id)
        output = []
        for item in rows:
            claim = by_item.get(item.id)
            checked_at = ticks.get(item.id)
            output.append(
                GearItemView(
                    id=item.id,
                    kind=cast(GearKind, item.kind),
                    label=item.label,
                    label_version=item.label_version,
                    checked=checked_at is not None and access.active(user_id, checked_at),
                    claimant_name=names.get(claim.user_id) if claim else None,
                    claimed_by_me=claim is not None and claim.user_id == user_id,
                    modified=claim is not None
                    and claim.user_id == user_id
                    and claim.seen_label_version < item.label_version,
                )
            )
        return GearList(items=output, can_manage=access.can_manage, can_use=access.can_use)


def _require_manage(access: Access) -> None:
    if not access.host:
        raise ActivityPermissionDenied
    if not access.can_manage:
        raise GearLocked


def add(session: Session, activity_id: UUID, user_id: UUID, data: GearItemInput) -> UUID:
    with session.begin():
        access = _access(session, activity_id, user_id, write=True)
        _require_manage(access)
        rows = repository.items(session, activity_id)
        checklist = [GearItemInput(kind=cast(GearKind, row.kind), label=row.label) for row in rows]
        if not valid_checklist([*checklist, data]):
            raise InvalidGear
        position = rows[-1].position + 1 if rows else 0
        item = _new_item(activity_id, user_id, data, position, access.now)
        session.add(item)
        return item.id


def rename(
    session: Session,
    activity_id: UUID,
    user_id: UUID,
    item_id: UUID,
    label: str,
    request_id: str,
) -> None:
    notice_queued = False
    with session.begin():
        access = _access(session, activity_id, user_id, write=True)
        _require_manage(access)
        item = _item(session, activity_id, item_id)
        if item.label == label:
            return
        key = label.lower()
        if any(
            row.id != item_id and row.label_key == key
            for row in repository.items(session, activity_id)
        ):
            raise InvalidGear
        previous = item.label
        item.label = label
        item.label_key = key
        item.label_version += 1
        item.updated_at = access.now
        claim = session.get(GearClaim, item_id)
        if claim is not None and access.active(claim.user_id, claim.claimed_at):
            # A live claim means someone promised to bring the old name (ADR 0019): tell the chat.
            enqueue_chat_notice(
                session,
                activity_id,
                "gear_renamed",
                {"from": previous, "to": label},
                f"{item_id}:chat.gear_renamed:{item.label_version}",
                request_id,
            )
            notice_queued = True
    if notice_queued:
        # After the commit, so the dispatcher finds the event; the minute scan covers a miss.
        kick_activity_events(request_id)


def remove(session: Session, activity_id: UUID, user_id: UUID, item_id: UUID) -> None:
    with session.begin():
        _require_manage(_access(session, activity_id, user_id, write=True))
        session.delete(_item(session, activity_id, item_id))


def use_item(
    session: Session,
    activity_id: UUID,
    user_id: UUID,
    item_id: UUID,
    kind: Literal["personal", "shared"],
    enabled: bool,
) -> None:
    with session.begin():
        access = _access(session, activity_id, user_id, write=True)
        if not access.can_use:
            raise GearLocked
        item = _item(session, activity_id, item_id)
        if item.kind != kind:
            raise InvalidGear
        if kind == "personal":
            if enabled:
                repository.put_check(session, item_id, user_id, access.now)
            elif (check := session.get(GearCheck, (item_id, user_id))) is not None:
                session.delete(check)
            return

        claim = session.get(GearClaim, item_id)
        if claim is not None and access.active(claim.user_id, claim.claimed_at):
            if claim.user_id == user_id:
                if not enabled:
                    session.delete(claim)
                return
            if enabled:
                raise GearAlreadyClaimed
            raise ActivityPermissionDenied
        if enabled:
            if claim is not None:
                session.delete(claim)
                session.flush()
            if not repository.put_claim(session, item, user_id, access.now):
                raise GearAlreadyClaimed


def seen(session: Session, activity_id: UUID, user_id: UUID, item_id: UUID, version: int) -> None:
    with session.begin():
        access = _access(session, activity_id, user_id, write=True)
        item = _item(session, activity_id, item_id)
        claim = session.get(GearClaim, item_id)
        if (
            claim is None
            or claim.user_id != user_id
            or not access.active(user_id, claim.claimed_at)
        ):
            return
        if version <= item.label_version:
            claim.seen_label_version = max(claim.seen_label_version, version)


def clear_after_rsvp_change(session: Session, activity_id: UUID, user_id: UUID) -> None:
    with session.begin():
        activity = activities.gear_activity(session, activity_id, write=True)
        if activity is None or user_id == activity.host_id:
            return
        now = datetime.now(UTC)
        since = (
            rsvp.gear_seats(session, activity_id, now).get(user_id)
            if activity.status in ("published", "completed")
            else None
        )
        repository.clear_user(session, activity_id, user_id, since)


def forget_user(session: Session, user_id: UUID) -> None:
    """Delete a deleted account's ticks and claims in every activity."""
    repository.delete_user(session, user_id)


def purge(session: Session, now: datetime) -> int:
    with session.begin():
        return repository.purge(session, activities.finished_activities(now - timedelta(days=30)))
