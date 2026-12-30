from collections.abc import Sequence
from datetime import datetime
from hashlib import sha256
from uuid import UUID, uuid4

from sqlalchemy import (
    BigInteger,
    Select,
    String,
    case,
    cast,
    delete,
    func,
    literal,
    select,
    text,
    update,
)
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from gatherx.modules.users.models import (
    ConsentRecord,
    DeviceToken,
    User,
    UserCategoryPref,
    UserInterest,
    UsernameHistory,
    UserSettings,
)
from gatherx.modules.users.schemas import ConsentGrant, HomePoint, Interest, SettingsPatch


def register_device(session: Session, user_id: UUID, token: str, now: datetime) -> UUID | None:
    return session.scalar(
        insert(DeviceToken)
        .values(
            id=uuid4(),
            user_id=user_id,
            expo_token=token,
            push_capable=True,
            last_seen_at=now,
        )
        .on_conflict_do_update(
            index_elements=[DeviceToken.expo_token],
            where=(DeviceToken.user_id == user_id) | DeviceToken.revoked_at.is_not(None),
            set_={
                "user_id": user_id,
                "push_capable": True,
                "last_seen_at": now,
                "revoked_at": None,
                "generation": DeviceToken.generation
                + case((DeviceToken.revoked_at.is_not(None), 1), else_=0),
            },
        )
        .returning(DeviceToken.id)
    )


def revoke_device(
    session: Session,
    user_id: UUID,
    device_id: UUID,
    now: datetime,
    generation: int | None = None,
) -> bool:
    query = update(DeviceToken).where(DeviceToken.user_id == user_id, DeviceToken.id == device_id)
    if generation is not None:
        query = query.where(DeviceToken.generation == generation)
    return (
        session.scalar(
            query.values(
                push_capable=False,
                revoked_at=func.coalesce(DeviceToken.revoked_at, now),
            ).returning(DeviceToken.id)
        )
        is not None
    )


def revoke_devices(
    session: Session, user_id: UUID, now: datetime, *, keep: UUID | None = None
) -> None:
    query = update(DeviceToken).where(
        DeviceToken.user_id == user_id, DeviceToken.revoked_at.is_(None)
    )
    if keep is not None:
        query = query.where(DeviceToken.id != keep)
    session.execute(query.values(push_capable=False, revoked_at=now))


def push_registrations(session: Session, user_id: UUID) -> list[DeviceToken]:
    return list(
        session.scalars(
            select(DeviceToken)
            .join(User)
            .where(
                DeviceToken.user_id == user_id,
                DeviceToken.push_capable.is_(True),
                DeviceToken.revoked_at.is_(None),
                User.account_status == "active",
            )
        )
    )


def push_token(session: Session, user_id: UUID, device_id: UUID, generation: int) -> str | None:
    return session.scalar(
        select(DeviceToken.expo_token)
        .join(User)
        .where(
            DeviceToken.user_id == user_id,
            DeviceToken.push_capable.is_(True),
            DeviceToken.revoked_at.is_(None),
            User.account_status == "active",
            DeviceToken.id == device_id,
            DeviceToken.generation == generation,
        )
    )


def create_user(session: Session, email: str, password_hash: str, display_name: str) -> UUID | None:
    return session.scalar(
        insert(User)
        .values(id=uuid4(), email=email, password_hash=password_hash, display_name=display_name)
        .on_conflict_do_nothing(index_elements=[User.email])
        .returning(User.id)
    )


def get_user_by_email(session: Session, email: str) -> User | None:
    return session.scalar(select(User).where(User.email == email))


def get_user_by_username(session: Session, username: str) -> User | None:
    return session.scalar(select(User).where(User.username == username))


def get_user_by_former_username(
    session: Session, username: str, given_up_after: datetime
) -> User | None:
    return session.scalar(
        select(User)
        .join(UsernameHistory, UsernameHistory.user_id == User.id)
        .where(
            UsernameHistory.old_username == username, UsernameHistory.changed_at > given_up_after
        )
    )


def lock_usernames(session: Session, names: set[str]) -> None:
    """Queue every claim on these names until the transaction ends.

    The unique key is not enough: another account could read the history just before a change
    commits, then take the name that change gave up.
    """
    digests = (sha256(b"gatherx:username:" + name.encode()).digest() for name in names)
    for key in sorted(int.from_bytes(digest[:8], "big", signed=True) for digest in digests):
        session.execute(select(func.pg_advisory_xact_lock(literal(key, BigInteger))))


def former_username_owner(session: Session, username: str) -> UUID | None:
    return session.scalar(
        select(UsernameHistory.user_id).where(UsernameHistory.old_username == username)
    )


def record_username_change(
    session: Session, user_id: UUID, old: str, new: str, now: datetime
) -> None:
    """Reserve the name given up. A name of their own taken back is no longer a former one."""
    session.execute(delete(UsernameHistory).where(UsernameHistory.old_username == new))
    session.execute(
        insert(UsernameHistory).values(old_username=old, user_id=user_id, changed_at=now)
    )


def get_user(
    session: Session, user_id: UUID, *, lock: bool = False, hold: bool = False
) -> User | None:
    """`lock` is `FOR UPDATE`. `hold` is `FOR KEY SHARE`, what a foreign key to the account takes
    anyway: it only keeps the account from being deleted (L1)."""
    if hold:
        return session.get(
            User,
            user_id,
            with_for_update={"read": True, "key_share": True},
            populate_existing=True,
        )
    return session.get(User, user_id, with_for_update=lock)


def hold_active_users(session: Session, user_ids: set[UUID]) -> set[UUID]:
    """The status is read after waiting for a deletion of the account."""
    rows = session.execute(
        select(User.id, User.account_status)
        .where(User.id.in_(user_ids))
        .order_by(User.id)
        .with_for_update(read=True, key_share=True)
    )
    return {user_id for user_id, status in rows if status == "active"}


def erase_user(session: Session, user: User, now: datetime) -> None:
    """Empty the row and delete the rows only the account itself uses (ADR 0028, decision 5)."""
    if user.username is not None:
        # Reserved for good, like a name given up by a change.
        lock_usernames(session, {user.username})
        session.execute(
            insert(UsernameHistory)
            .values(old_username=user.username, user_id=user.id, changed_at=now)
            .on_conflict_do_nothing()
        )
    write_location(session, user.id, None)
    for column in (
        "email",
        "password_hash",
        "display_name",
        "username",
        "username_changed_at",
        "email_verified_at",
        "bio",
        "avatar_media_id",
        "banner_media_id",
        "home_area_id",
        "profile_location_id",
    ):
        setattr(user, column, None)
    user.account_status = "deleted"
    user.legacy_access_revoked = True
    user.deleted_at = user.updated_at = now
    session.flush()
    for table in (UserSettings, UserInterest, UserCategoryPref):
        session.execute(delete(table).where(table.user_id == user.id))


def unfinished_deletions(session: Session, deleted_before: datetime, limit: int) -> list[UUID]:
    return list(
        session.scalars(
            select(User.id)
            .where(User.deleted_at <= deleted_before, User.cleanup_finished_at.is_(None))
            .order_by(User.deleted_at, User.id)
            .limit(limit)
        )
    )


def finish_deletion(session: Session, user_id: UUID, now: datetime) -> None:
    session.execute(
        update(User)
        .where(User.id == user_id, User.deleted_at.is_not(None))
        .values(cleanup_finished_at=func.coalesce(User.cleanup_finished_at, now))
    )


def forget_devices(session: Session, user_id: UUID, referenced: Select[tuple[UUID]]) -> None:
    """Delete the push tokens. A device can also appear in the notifications of an earlier account
    on the same phone; that row stays without its token."""
    own = DeviceToken.user_id == user_id
    session.execute(
        delete(DeviceToken)
        .where(own, DeviceToken.id.not_in(referenced))
        .execution_options(synchronize_session=False)
    )
    session.execute(
        update(DeviceToken)
        .where(own)
        .values(
            expo_token=func.concat("deleted:", cast(DeviceToken.id, String)),
            push_capable=False,
            revoked_at=func.coalesce(DeviceToken.revoked_at, func.now()),
        )
        .execution_options(synchronize_session=False)
    )


def withdraw_consents(session: Session, user_id: UUID) -> None:
    session.execute(
        update(ConsentRecord)
        .where(ConsentRecord.user_id == user_id, ConsentRecord.withdrawn_at.is_(None))
        .values(withdrawn_at=func.greatest(func.now(), ConsentRecord.granted_at))
    )


def read_interests(session: Session, user_id: UUID) -> list[UserInterest]:
    return list(
        session.scalars(
            select(UserInterest)
            .where(
                UserInterest.user_id == user_id,
            )
            .order_by(UserInterest.category_id)
        )
    )


def display_names(session: Session, ids: set[UUID]) -> dict[UUID, str | None]:
    result = session.execute(select(User.id, User.display_name).where(User.id.in_(ids)))
    return {row.id: row.display_name for row in result}


def names_and_usernames(
    session: Session, ids: set[UUID]
) -> list[tuple[UUID, str | None, str | None]]:
    query = select(User.id, User.username, User.display_name).where(User.id.in_(ids))
    return list(session.execute(query).tuples())


def read_location(session: Session, user_id: UUID) -> HomePoint | None:
    point = session.execute(
        text(
            "SELECT ST_Y(home_point::geometry), ST_X(home_point::geometry) "
            "FROM users WHERE id = :user_id AND home_point IS NOT NULL"
        ),
        {"user_id": user_id},
    ).one_or_none()
    return HomePoint(latitude=point[0], longitude=point[1]) if point is not None else None


def write_location(session: Session, user_id: UUID, point: HomePoint | None) -> None:
    if point is None:
        session.execute(
            text("UPDATE users SET home_point = NULL WHERE id = :user_id"), {"user_id": user_id}
        )
    else:
        session.execute(
            text(
                "UPDATE users SET home_point = "
                "ST_SetSRID(ST_MakePoint(:longitude, :latitude), 4326)::geography "
                "WHERE id = :user_id"
            ),
            {
                "user_id": user_id,
                "latitude": round(point.latitude, 2),
                "longitude": round(point.longitude, 2),
            },
        )


def replace_interests(session: Session, user_id: UUID, interests: list[Interest]) -> None:
    session.execute(delete(UserInterest).where(UserInterest.user_id == user_id))
    session.add_all(
        UserInterest(user_id=user_id, category_id=interest.category_id) for interest in interests
    )
    session.flush()


def profile_visibilities(session: Session, ids: set[UUID]) -> dict[UUID, str]:
    """Stored values only: an account without a settings row is absent (the default applies)."""
    rows = session.execute(
        select(UserSettings.user_id, UserSettings.profile_visibility).where(
            UserSettings.user_id.in_(ids)
        )
    )
    return {row.user_id: row.profile_visibility for row in rows}


def read_settings(session: Session, user_id: UUID) -> UserSettings | None:
    return session.get(UserSettings, user_id)


def write_settings(session: Session, user_id: UUID, patch: SettingsPatch) -> UserSettings:
    values = patch.model_dump(mode="json", exclude_unset=True)
    if "browse_region_id" in values:
        values["browse_region_id"] = patch.browse_region_id
    statement = insert(UserSettings).values(user_id=user_id, **values)
    if values:
        statement = statement.on_conflict_do_update(index_elements=["user_id"], set_=values)
    else:
        statement = statement.on_conflict_do_nothing(index_elements=["user_id"])
    session.execute(statement)
    row = session.get(UserSettings, user_id, populate_existing=True)
    assert row is not None
    return row


def read_category_prefs(session: Session, user_id: UUID) -> list[UUID]:
    return list(
        session.scalars(
            select(UserCategoryPref.category_id)
            .where(UserCategoryPref.user_id == user_id)
            .order_by(UserCategoryPref.position)
        )
    )


def replace_category_prefs(session: Session, user_id: UUID, category_ids: list[UUID]) -> None:
    session.execute(delete(UserCategoryPref).where(UserCategoryPref.user_id == user_id))
    session.flush()
    session.add_all(
        UserCategoryPref(user_id=user_id, category_id=category_id, position=position)
        for position, category_id in enumerate(category_ids, start=1)
    )
    session.flush()


def grant_consent(session: Session, user_id: UUID, grant: ConsentGrant) -> ConsentRecord:
    existing = session.scalar(
        select(ConsentRecord).where(
            ConsentRecord.user_id == user_id,
            ConsentRecord.consent_type == grant.consent_type,
            ConsentRecord.consent_version == grant.consent_version,
            ConsentRecord.withdrawn_at.is_(None),
        )
    )
    if existing is not None:
        return existing
    result = ConsentRecord(
        id=uuid4(),
        user_id=user_id,
        consent_type=grant.consent_type,
        consent_version=grant.consent_version,
    )
    session.add(result)
    session.flush()
    return result


def read_active_consents(session: Session, user_id: UUID) -> list[ConsentRecord]:
    return list(
        session.scalars(
            select(ConsentRecord)
            .where(ConsentRecord.user_id == user_id, ConsentRecord.withdrawn_at.is_(None))
            .order_by(ConsentRecord.granted_at, ConsentRecord.id)
        )
    )


def lock_research_consent(session: Session, user_id: UUID) -> bool:
    # Withdrawal locks the user first. Take the same lock order as withdrawal, including
    # the key-share lock that a recommendation insert would otherwise take at its FK check.
    session.execute(
        select(User.id).where(User.id == user_id).with_for_update(read=True, key_share=True)
    )
    records = session.scalars(
        select(ConsentRecord.id)
        .where(
            ConsentRecord.user_id == user_id,
            ConsentRecord.consent_type == "research",
            ConsentRecord.withdrawn_at.is_(None),
        )
        .order_by(ConsentRecord.id)
        .with_for_update(read=True)
    ).all()
    return bool(records)


def withdraw_consent(session: Session, user_id: UUID, consent_id: UUID) -> str | None:
    """The withdrawn consent's type, or None when the user has no such consent."""
    return session.scalar(
        update(ConsentRecord)
        .where(ConsentRecord.id == consent_id, ConsentRecord.user_id == user_id)
        .values(
            withdrawn_at=func.coalesce(
                ConsentRecord.withdrawn_at,
                func.greatest(func.now(), ConsentRecord.granted_at),
            )
        )
        .returning(ConsentRecord.consent_type)
    )


def lock_research_consents(session: Session, user_ids: Sequence[UUID]) -> set[UUID]:
    """The users among `user_ids` with active research consent, held valid by the caller's
    transaction. Same lock order as withdrawal (user row, then consent rows)."""
    session.execute(
        select(User.id)
        .where(User.id.in_(user_ids))
        .order_by(User.id)
        .with_for_update(read=True, key_share=True)
    )
    return set(
        session.scalars(
            select(ConsentRecord.user_id)
            .where(
                ConsentRecord.user_id.in_(user_ids),
                ConsentRecord.consent_type == "research",
                ConsentRecord.withdrawn_at.is_(None),
            )
            .order_by(ConsentRecord.id)
            .with_for_update(read=True)
        )
    )
