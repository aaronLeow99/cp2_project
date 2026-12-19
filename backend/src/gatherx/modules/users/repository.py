from collections.abc import Sequence
from datetime import datetime
from uuid import UUID, uuid4

from sqlalchemy import case, delete, func, select, text, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from gatherx.modules.users.models import (
    ConsentRecord,
    DeviceToken,
    User,
    UserCategoryPref,
    UserInterest,
    UsernameHistory,
    UserRole,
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
    user_id = session.scalar(
        insert(User)
        .values(id=uuid4(), email=email, password_hash=password_hash, display_name=display_name)
        .on_conflict_do_nothing(index_elements=[User.email])
        .returning(User.id)
    )
    if user_id is not None:
        session.add(UserRole(user_id=user_id, role="participant"))
    return user_id


def get_user_by_email(session: Session, email: str) -> User | None:
    return session.scalar(select(User).where(User.email == email))


def get_user_by_username(session: Session, username: str) -> User | None:
    return session.scalar(select(User).where(User.username == username))


def username_in_history(session: Session, username: str) -> bool:
    return session.get(UsernameHistory, username) is not None


def get_user(session: Session, user_id: UUID, *, lock: bool = False) -> User | None:
    return session.get(User, user_id, with_for_update=lock)


def read_roles(session: Session, user_id: UUID) -> list[str]:
    return list(
        session.scalars(
            select(UserRole.role)
            .where(
                UserRole.user_id == user_id,
            )
            .order_by(UserRole.role)
        )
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


def read_category_skill(session: Session, user_id: UUID, category_id: UUID) -> int | None:
    return session.scalar(
        select(UserInterest.self_skill).where(
            UserInterest.user_id == user_id,
            UserInterest.category_id == category_id,
        )
    )


def display_names(session: Session, ids: set[UUID]) -> dict[UUID, str]:
    result = session.execute(select(User.id, User.display_name).where(User.id.in_(ids)))
    return {row.id: row.display_name for row in result}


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
        UserInterest(
            user_id=user_id, category_id=interest.category_id, self_skill=interest.self_skill
        )
        for interest in interests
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
