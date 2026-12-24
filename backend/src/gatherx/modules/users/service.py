from collections.abc import Callable, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
from uuid import UUID

from psycopg.errors import ForeignKeyViolation, UniqueViolation
from sqlalchemy import Select, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from gatherx.core.errors import ApiError
from gatherx.core.security import InvalidCredentials
from gatherx.modules.regions import service as regions
from gatherx.modules.regions.exceptions import RegionNotFound
from gatherx.modules.users import repository
from gatherx.modules.users.models import User
from gatherx.modules.users.reserved import RESERVED_USERNAMES
from gatherx.modules.users.schemas import (
    CategoryPrefs,
    CategorySelection,
    Consent,
    ConsentGrant,
    DeviceRegistration,
    DeviceRegistrationView,
    Interest,
    Locale,
    Profile,
    ProfileMediaKind,
    ProfilePatch,
    ProfileVisibility,
    RankingProfile,
    Settings,
    SettingsPatch,
    Theme,
)


class InvalidInterests(ApiError):
    status = 422
    code = "VALIDATION_FAILED"
    message = "Provide distinct, valid interest categories"


class InvalidCategoryPrefs(ApiError):
    status = 422
    code = "VALIDATION_FAILED"
    message = "Pin one to three distinct, active categories"


class ConsentNotFound(ApiError):
    status = 404
    code = "PERMISSION_DENIED"
    message = "Consent record not found"


class DeviceRegistrationConflict(ApiError):
    status = 409
    code = "DEVICE_REGISTRATION_CONFLICT"
    message = "This device could not be registered for this account"


class EmailNotVerified(ApiError):
    status = 403
    code = "EMAIL_NOT_VERIFIED"
    message = "Verify your email address first"


class UsernameTaken(ApiError):
    """Also for reserved and former usernames, so neither list is exposed."""

    status = 409
    code = "USERNAME_TAKEN"
    message = "This username is not available"


class UsernameAlreadySet(ApiError):
    status = 422
    code = "VALIDATION_FAILED"
    message = "The username is already set"


class InvalidBrowseRegion(ApiError):
    status = 422
    code = "VALIDATION_FAILED"
    message = "Choose a valid browse region"


class InvalidHomeArea(ApiError):
    status = 422
    code = "VALIDATION_FAILED"
    message = "Choose an area from the region list"


class DeviceNotFound(ApiError):
    status = 404
    code = "DEVICE_NOT_FOUND"
    message = "Device registration not found"


def register_device(
    session: Session, user_id: UUID, data: DeviceRegistration
) -> DeviceRegistrationView:
    with session.begin():
        _active_user(session, user_id, lock=True)
        id_ = repository.register_device(
            session, user_id, data.expo_token.get_secret_value(), datetime.now(UTC)
        )
        if id_ is None:
            raise DeviceRegistrationConflict
        return DeviceRegistrationView(id=id_)


def revoke_device(session: Session, user_id: UUID, device_id: UUID) -> None:
    with session.begin():
        _active_user(session, user_id)
        if not repository.revoke_device(session, user_id, device_id, datetime.now(UTC)):
            raise DeviceNotFound


def delivery_registrations(session: Session, user_id: UUID) -> list[tuple[UUID, int]]:
    return [(row.id, row.generation) for row in repository.push_registrations(session, user_id)]


def delivery_token(session: Session, user_id: UUID, device_id: UUID, generation: int) -> str | None:
    return repository.push_token(session, user_id, device_id, generation)


def revoke_delivery_token(
    session: Session, user_id: UUID, device_id: UUID, generation: int
) -> None:
    repository.revoke_device(session, user_id, device_id, datetime.now(UTC), generation)


@dataclass(frozen=True)
class AccountCredentials:
    id: UUID
    password_hash: str
    active: bool
    email_verified: bool


def create_account(
    session: Session,
    email: str,
    password_hash: str,
    display_name: str,
    locale: Locale | None = None,
) -> UUID | None:
    """Create an unverified account; None if the email is taken (the caller must not reveal it).

    A locale sent at sign-up is saved with the account, so the first emails are in that language.
    """
    user_id = repository.create_user(session, email, password_hash, display_name)
    if user_id is not None and locale is not None:
        repository.write_settings(session, user_id, SettingsPatch(locale=locale))
    return user_id


@dataclass(frozen=True)
class NoticeContact:
    """What a notification email needs about its recipient (ADR 0022)."""

    email: str
    verified: bool
    locale: str | None
    email_enabled: bool


def notice_contact(session: Session, user_id: UUID) -> NoticeContact | None:
    """The recipient of an email, or None for an account that is not active."""
    user = repository.get_user(session, user_id)
    if user is None or user.account_status != "active":
        return None
    settings = repository.read_settings(session, user_id)
    return NoticeContact(
        email=user.email,
        verified=user.email_verified_at is not None,
        locale=settings.locale if settings is not None else None,
        email_enabled=settings.email_notifications if settings is not None else True,
    )


def lock_research_consents(session: Session, user_ids: Sequence[UUID]) -> set[UUID]:
    """Of these users, those with active research consent, kept valid through the transaction."""
    return repository.lock_research_consents(session, user_ids)


def read_credentials(
    session: Session, email: str | None = None, *, username: str | None = None
) -> AccountCredentials | None:
    """Look an account up by email, or by username for sign-in (T-W1.06)."""
    if email is not None:
        user = repository.get_user_by_email(session, email)
    elif username is not None:
        user = repository.get_user_by_username(session, username)
    else:
        return None
    if user is None:
        return None
    return AccountCredentials(
        user.id,
        user.password_hash,
        user.account_status == "active",
        user.email_verified_at is not None,
    )


def mark_email_verified(session: Session, user_id: UUID, now: datetime) -> bool:
    """Record the first verification of an active account; False if it is not active."""
    user = repository.get_user(session, user_id, lock=True)
    if user is None or user.account_status != "active":
        return False
    if user.email_verified_at is None:
        user.email_verified_at = now
        user.updated_at = now
    return True


def set_password_hash(session: Session, user_id: UUID, password_hash: str, now: datetime) -> bool:
    """Replace the password of an active account; False if it is not active."""
    user = repository.get_user(session, user_id, lock=True)
    if user is None or user.account_status != "active":
        return False
    user.password_hash = password_hash
    user.updated_at = now
    return True


def mail_recipient(session: Session, user_id: UUID, *, unverified_only: bool) -> str | None:
    """The address to email an active account, or None (inactive, or already verified)."""
    user = repository.get_user(session, user_id)
    if user is None or user.account_status != "active":
        return None
    if unverified_only and user.email_verified_at is not None:
        return None
    return user.email


def active_account_ids(user_id: UUID | None = None) -> Select[tuple[UUID]]:
    query = select(User.id).where(User.account_status == "active")
    return query.where(User.id == user_id) if user_id is not None else query


def permits_legacy_access(session: Session, user_id: UUID) -> bool:
    return (
        session.scalar(active_account_ids(user_id).where(User.legacy_access_revoked.is_(False)))
        is not None
    )


def disable_legacy_access(session: Session, user_id: UUID) -> None:
    user = repository.get_user(session, user_id, lock=True)
    if user is not None:
        user.legacy_access_revoked = True


def disable_account(session: Session, user_id: UUID, now: datetime) -> bool:
    user = repository.get_user(session, user_id, lock=True)
    if user is None or user.account_status != "active":
        return False
    user.account_status = "disabled"
    user.legacy_access_revoked = True
    user.updated_at = now
    repository.revoke_all_devices(session, user_id, now)
    return True


def allows_session_issue(session: Session, user_id: UUID, password_hash: str) -> bool:
    user = repository.get_user(session, user_id, lock=True)
    return (
        user is not None and user.account_status == "active" and user.password_hash == password_hash
    )


def is_active_account(session: Session, user_id: UUID) -> bool:
    user = repository.get_user(session, user_id)
    return user is not None and user.account_status == "active"


def lock_account(session: Session, user_id: UUID) -> bool | None:
    user = repository.get_user(session, user_id, lock=True)
    return user.account_status == "active" if user is not None else None


def _active_user(session: Session, user_id: UUID, *, lock: bool = False) -> User:
    user = repository.get_user(session, user_id, lock=lock)
    if user is None or user.account_status != "active":
        raise InvalidCredentials
    return user


def require_verified_email(session: Session, user_id: UUID) -> None:
    """Gate for creating or joining an activity (system_design §15.1). Raises EmailNotVerified."""
    if _active_user(session, user_id).email_verified_at is None:
        raise EmailNotVerified


def is_email_verified(session: Session, user_id: UUID) -> bool:
    """The same check as `require_verified_email`, as a value (the activity viewer, T-W3.02)."""
    return _active_user(session, user_id).email_verified_at is not None


def require_active_account(session: Session, user_id: UUID) -> None:
    """Raises InvalidCredentials (401 AUTH_REQUIRED) unless the account exists and is active.

    The account check that the role lookup used to make (ADR 0026, PR 3)."""
    _active_user(session, user_id)


def ranking_profile(session: Session, user_id: UUID) -> RankingProfile:
    """Home area, interests and explicit pins, in the caller's transaction (T-W2.02)."""
    user = _active_user(session, user_id)
    return RankingProfile(
        home_area_id=user.home_area_id,
        interests=[
            Interest.model_validate(row) for row in repository.read_interests(session, user_id)
        ],
        pins=repository.read_category_prefs(session, user_id),
    )


def get_display_names(session: Session, ids: set[UUID]) -> dict[UUID, str]:
    return repository.display_names(session, ids)


def profile_visibilities(session: Session, ids: set[UUID]) -> dict[UUID, ProfileVisibility]:
    """Each user's `profile_visibility`; `everyone` for an account that never saved settings."""
    stored = repository.profile_visibilities(session, ids) if ids else {}
    return {
        user_id: ProfileVisibility(stored.get(user_id, ProfileVisibility.EVERYONE))
        for user_id in ids
    }


@dataclass(frozen=True)
class ProfileSubject:
    """The public fields of an active account, found by username (T-W6.01)."""

    id: UUID
    username: str
    display_name: str
    bio: str | None
    home_area_id: UUID | None
    created_at: datetime
    visibility: ProfileVisibility
    avatar_media_id: UUID | None
    banner_media_id: UUID | None


def find_profile_subject(session: Session, username: str) -> ProfileSubject | None:
    """An active account by its (lowercase) username; deactivated and unknown names give None."""
    return _profile_subject(session, repository.get_user_by_username(session, username))


def find_profile_subject_by_id(session: Session, user_id: UUID) -> ProfileSubject | None:
    return _profile_subject(session, repository.get_user(session, user_id))


def _profile_subject(session: Session, user: User | None) -> ProfileSubject | None:
    if user is None or user.account_status != "active" or user.username is None:
        return None
    return ProfileSubject(
        id=user.id,
        username=user.username,
        display_name=user.display_name,
        bio=user.bio,
        home_area_id=user.home_area_id,
        created_at=user.created_at,
        visibility=profile_visibilities(session, {user.id})[user.id],
        avatar_media_id=user.avatar_media_id,
        banner_media_id=user.banner_media_id,
    )


def set_profile_media(
    session: Session, user_id: UUID, kind: ProfileMediaKind, media_id: UUID | None
) -> UUID | None:
    """Change one slot in the caller's transaction and return its previous file ID."""
    user = _active_user(session, user_id, lock=True)
    if kind is ProfileMediaKind.AVATAR:
        old, user.avatar_media_id = user.avatar_media_id, media_id
    else:
        old, user.banner_media_id = user.banner_media_id, media_id
    session.flush()
    return old


def _profile(session: Session, user: User) -> Profile:
    return Profile(
        id=user.id,
        email=user.email,
        email_verified=user.email_verified_at is not None,
        username=user.username,
        display_name=user.display_name,
        bio=user.bio,
        home_area_id=user.home_area_id,
        interests=[
            Interest.model_validate(row) for row in repository.read_interests(session, user.id)
        ],
        home_point=repository.read_location(session, user.id),
        consents=[
            Consent.model_validate(row) for row in repository.read_active_consents(session, user.id)
        ],
    )


def get_profile(session: Session, user_id: UUID) -> Profile:
    with session.begin():
        return _profile(session, _active_user(session, user_id))


def patch_profile(session: Session, user_id: UUID, patch: ProfilePatch) -> Profile:
    fields = patch.model_fields_set
    if patch.username in RESERVED_USERNAMES:
        raise UsernameTaken
    try:
        with session.begin():
            user = _active_user(session, user_id, lock=True)
            if patch.display_name is not None:
                user.display_name = patch.display_name
            if patch.username is not None and patch.username != user.username:
                if user.username is not None:
                    raise UsernameAlreadySet
                if repository.username_in_history(session, patch.username):
                    raise UsernameTaken
                user.username = patch.username
            if "bio" in fields:
                user.bio = patch.bio or None
            if "home_area_id" in fields:
                if patch.home_area_id is not None and not regions.is_area(
                    session, patch.home_area_id
                ):
                    raise InvalidHomeArea
                user.home_area_id = patch.home_area_id
            if "home_point" in fields:
                repository.write_location(session, user_id, patch.home_point)
            if fields:
                user.updated_at = datetime.now(UTC)
            session.flush()
            return _profile(session, user)
    except IntegrityError as exc:
        # Two users onboarding with the same name: the unique key decides.
        if isinstance(exc.orig, UniqueViolation) and (
            exc.orig.diag.constraint_name == "users_username_key"
        ):
            raise UsernameTaken from exc
        raise


def reminder_defaults(session: Session, user_id: UUID) -> list[int]:
    """The account's default offsets for a newly confirmed booking."""
    row = repository.read_settings(session, user_id)
    return sorted(set(row.extra_reminder_offsets)) if row else []


def browse_region_id(session: Session, user_id: UUID) -> UUID | None:
    """Read the viewer's browse preference inside the caller's transaction."""
    settings = repository.read_settings(session, user_id)
    return settings.browse_region_id if settings is not None else None


def get_settings(session: Session, user_id: UUID) -> Settings:
    with session.begin():
        _active_user(session, user_id)
        row = repository.read_settings(session, user_id)
        if row is None:
            return Settings(locale=None, theme=Theme.SYSTEM, email_notifications=True)
        return Settings.model_validate(row, from_attributes=True)


def patch_settings(session: Session, user_id: UUID, patch: SettingsPatch) -> Settings:
    with session.begin():
        _active_user(session, user_id, lock=True)
        if "browse_region_id" in patch.model_fields_set:
            try:
                region_id = regions.normalize_browse_region(session, patch.browse_region_id)
            except RegionNotFound as exc:
                raise InvalidBrowseRegion from exc
            patch = patch.model_copy(update={"browse_region_id": region_id})
        row = repository.write_settings(session, user_id, patch)
        return Settings.model_validate(row, from_attributes=True)


def set_interests(session: Session, user_id: UUID, interests: list[Interest]) -> list[Interest]:
    if len({interest.category_id for interest in interests}) != len(interests):
        raise InvalidInterests
    try:
        with session.begin():
            _active_user(session, user_id, lock=True)
            repository.replace_interests(session, user_id, interests)
    except IntegrityError as exc:
        if isinstance(exc.orig, ForeignKeyViolation) and (
            exc.orig.diag.constraint_name == "fk_user_interests_category"
        ):
            raise InvalidInterests from exc
        raise
    return interests


def replace_category_prefs(
    session: Session, user_id: UUID, category_ids: list[UUID]
) -> CategoryPrefs:
    """Replace the explicit pins, in order, in the caller's transaction; the caller checks the
    categories (activities owns them). Concurrent calls serialise on the user row."""
    _active_user(session, user_id, lock=True)
    repository.replace_category_prefs(session, user_id, category_ids)
    return CategoryPrefs(category_ids=repository.read_category_prefs(session, user_id))


def replace_category_selection(
    session: Session, user_id: UUID, selection: CategorySelection
) -> CategorySelection:
    """Write both user-owned lists under one account lock in the caller's transaction."""
    _active_user(session, user_id, lock=True)
    repository.replace_interests(session, user_id, selection.interests)
    repository.replace_category_prefs(session, user_id, selection.pins)
    return selection


def lock_research_consent(session: Session, user_id: UUID) -> bool:
    """Keep active research consent valid through the caller's snapshot transaction."""
    return repository.lock_research_consent(session, user_id)


def grant_consent(session: Session, user_id: UUID, data: ConsentGrant) -> Consent:
    with session.begin():
        _active_user(session, user_id, lock=True)
        return Consent.model_validate(repository.grant_consent(session, user_id, data))


@dataclass(frozen=True)
class ConsentHooks:
    """Wired in main.py: modules above users that hold research data (ADR 0014)."""

    research_withdrawn: Callable[[Session, UUID], None]


def withdraw_consent(
    session: Session, user_id: UUID, consent_id: UUID, hooks: ConsentHooks
) -> None:
    """Withdrawing research consent deletes the user's research data in the same transaction."""
    with session.begin():
        _active_user(session, user_id, lock=True)
        consent_type = repository.withdraw_consent(session, user_id, consent_id)
        if consent_type is None:
            raise ConsentNotFound
        if consent_type == "research":
            hooks.research_withdrawn(session, user_id)
