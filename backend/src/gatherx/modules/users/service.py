from collections.abc import Callable, Iterator, Sequence
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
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

# D-39: one change every 30 days; the old name leads to the profile for 90 days.
USERNAME_CHANGE_INTERVAL = timedelta(days=30)
USERNAME_REDIRECT = timedelta(days=90)
# Shown for a deleted account where the API needs a name (ADR 0028). Clients translate it: the
# same item says that the account is deleted.
DELETED_USER = "Deleted user"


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


class UsernameChangeTooSoon(ApiError):
    status = 409
    code = "USERNAME_CHANGE_TOO_SOON"
    message = "A username can change once every 30 days"


class InvalidBrowseRegion(ApiError):
    status = 422
    code = "VALIDATION_FAILED"
    message = "Choose a valid browse region"


class InvalidHomeArea(ApiError):
    status = 422
    code = "VALIDATION_FAILED"
    message = "Choose an area from the region list"


class InvalidProfileLocation(ApiError):
    status = 422
    code = "VALIDATION_FAILED"
    message = "Choose a location from the region list"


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
    """What a notification email or push needs about its recipient (ADR 0022)."""

    email: str
    verified: bool
    locale: str | None
    email_enabled: bool
    push_enabled: bool


def notice_contact(session: Session, user_id: UUID) -> NoticeContact | None:
    """The recipient of an email or a push, or None for an account that is not active."""
    user = repository.get_user(session, user_id)
    if user is None or user.account_status != "active":
        return None
    assert user.email is not None  # ck_users_personal_data
    settings = repository.read_settings(session, user_id)
    return NoticeContact(
        email=user.email,
        verified=user.email_verified_at is not None,
        locale=settings.locale if settings is not None else None,
        email_enabled=settings.email_notifications if settings is not None else True,
        push_enabled=settings.push_notifications if settings is not None else True,
    )


def lock_research_consents(session: Session, user_ids: Sequence[UUID]) -> set[UUID]:
    """Of these users, those with active research consent, kept valid through the transaction."""
    return repository.lock_research_consents(session, user_ids)


def read_credentials(
    session: Session,
    email: str | None = None,
    *,
    username: str | None = None,
    user_id: UUID | None = None,
) -> AccountCredentials | None:
    """Look an account up by email, by username for sign-in (T-W1.06), or by id."""
    if email is not None:
        user = repository.get_user_by_email(session, email)
    elif username is not None:
        user = repository.get_user_by_username(session, username)
    elif user_id is not None:
        user = repository.get_user(session, user_id)
    else:
        return None
    if user is None or user.password_hash is None:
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


def deleted_account_ids() -> Select[tuple[UUID]]:
    return select(User.id).where(User.deleted_at.is_not(None))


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
    repository.revoke_devices(session, user_id, now)
    return True


def enable_account(session: Session, user_id: UUID, now: datetime) -> bool:
    """Undo `disable_account`; False unless the account is deactivated. Old logins stay ended."""
    user = repository.get_user(session, user_id, lock=True)
    if user is None or user.account_status != "disabled":
        return False
    user.account_status = "active"
    user.updated_at = now
    return True


@dataclass(frozen=True)
class OperatorAccount:
    """What the owner's server commands need to know about an account (T-W8.05)."""

    id: UUID
    username: str | None
    email: str
    display_name: str
    status: str


def operator_account(session: Session, reference: str) -> OperatorAccount | None:
    """An account that is not deleted, by username or email, for the server commands only."""
    key = reference.strip().lower()
    find = repository.get_user_by_email if "@" in key else repository.get_user_by_username
    user = find(session, key)
    if user is None or user.email is None or user.display_name is None:
        return None
    return OperatorAccount(
        user.id, user.username, user.email, user.display_name, user.account_status
    )


def operator_labels(session: Session, ids: set[UUID]) -> dict[UUID, str]:
    """`Name (@username)` for each account, for the owner's server commands only."""
    return {
        user_id: DELETED_USER if name is None else f"{name} (@{username})" if username else name
        for user_id, username, name in repository.names_and_usernames(session, ids)
    }


def erase_account(session: Session, user_id: UUID, now: datetime) -> None:
    """Turn the account into a tombstone in the caller's transaction, which holds its lock."""
    repository.erase_user(session, _active_user(session, user_id, lock=True), now)
    repository.revoke_devices(session, user_id, now)


def deletion_to_finish(session: Session, user_id: UUID) -> datetime | None:
    """When the account was deleted, while there is still something of it to clean up."""
    user = repository.get_user(session, user_id)
    return user.deleted_at if user is not None and user.cleanup_finished_at is None else None


def unfinished_deletions(session: Session, deleted_before: datetime, limit: int) -> list[UUID]:
    return repository.unfinished_deletions(session, deleted_before, limit)


def finish_deletion(session: Session, user_id: UUID, now: datetime) -> None:
    repository.finish_deletion(session, user_id, now)


def forget_devices(session: Session, user_id: UUID, referenced: Select[tuple[UUID]]) -> None:
    repository.forget_devices(session, user_id, referenced)


def withdraw_consents(session: Session, user_id: UUID) -> None:
    """Withdraw every consent of a deleted account; the caller deletes the research data."""
    repository.get_user(session, user_id, lock=True)  # the order of a withdrawal
    repository.withdraw_consents(session, user_id)


def revoke_other_devices(
    session: Session, user_id: UUID, now: datetime, *, keep: UUID | None
) -> None:
    """Stop push on every device of the account but `keep`, in the caller's transaction."""
    repository.revoke_devices(session, user_id, now, keep=keep)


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


def hold_active_account(session: Session, user_id: UUID) -> bool:
    """Whether the account is active, and keep it so until the caller's transaction ends (L1)."""
    user = repository.get_user(session, user_id, hold=True)
    return user is not None and user.account_status == "active"


def hold_active_accounts(session: Session, user_ids: set[UUID]) -> set[UUID]:
    """The active accounts among these, held like `hold_active_account`, in id order (L1)."""
    return repository.hold_active_users(session, user_ids)


def _active_user(
    session: Session, user_id: UUID, *, lock: bool = False, hold: bool = False
) -> User:
    user = repository.get_user(session, user_id, lock=lock, hold=hold)
    if user is None or user.account_status != "active":
        raise InvalidCredentials
    return user


def require_verified_email(session: Session, user_id: UUID) -> None:
    """Gate for creating or joining an activity (system_design §15.1). Raises EmailNotVerified.

    The account cannot be deleted before the caller's transaction ends (ADR 0028)."""
    if _active_user(session, user_id, hold=True).email_verified_at is None:
        raise EmailNotVerified


def is_email_verified(session: Session, user_id: UUID) -> bool:
    """The same check as `require_verified_email`, as a value (the activity viewer, T-W3.02)."""
    return _active_user(session, user_id).email_verified_at is not None


def require_active_account(session: Session, user_id: UUID, *, hold: bool = False) -> None:
    """Raises InvalidCredentials (401 AUTH_REQUIRED) unless the account exists and is active.

    The account check that the role lookup used to make (ADR 0026, PR 3). `hold` keeps it active
    until the caller's transaction ends, for a write that a deletion must not miss."""
    _active_user(session, user_id, hold=hold)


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


def get_display_names(session: Session, ids: set[UUID]) -> dict[UUID, str | None]:
    """The names of these accounts; None for a deleted one (ADR 0028)."""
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
    location_id: UUID | None
    created_at: datetime
    visibility: ProfileVisibility
    avatar_media_id: UUID | None
    banner_media_id: UUID | None


def find_profile_subject(session: Session, username: str) -> ProfileSubject | None:
    """An active account by its (lowercase) username, or by a name it gave up in the last 90 days
    (D-39). Deactivated and unknown names give None."""
    user = repository.get_user_by_username(session, username)
    if user is None:
        user = repository.get_user_by_former_username(
            session, username, datetime.now(UTC) - USERNAME_REDIRECT
        )
    return _profile_subject(session, user)


def find_profile_subject_by_id(session: Session, user_id: UUID) -> ProfileSubject | None:
    return _profile_subject(session, repository.get_user(session, user_id))


def _profile_subject(session: Session, user: User | None) -> ProfileSubject | None:
    if user is None or user.account_status != "active" or user.username is None:
        return None
    assert user.display_name is not None  # ck_users_personal_data
    return ProfileSubject(
        id=user.id,
        username=user.username,
        display_name=user.display_name,
        bio=user.bio,
        home_area_id=user.home_area_id,
        location_id=user.profile_location_id,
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


def _username_changeable_at(user: User, now: datetime) -> datetime | None:
    """When the username may change again, or None when it may change now."""
    if user.username_changed_at is None:
        return None
    changeable_at = user.username_changed_at + USERNAME_CHANGE_INTERVAL
    return changeable_at if changeable_at > now else None


def _profile(session: Session, user: User) -> Profile:
    assert user.email is not None and user.display_name is not None  # ck_users_personal_data
    return Profile(
        id=user.id,
        email=user.email,
        email_verified=user.email_verified_at is not None,
        username=user.username,
        username_changeable_at=_username_changeable_at(user, datetime.now(UTC)),
        display_name=user.display_name,
        bio=user.bio,
        home_area_id=user.home_area_id,
        profile_location_id=user.profile_location_id,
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


@contextmanager
def _username_conflicts() -> Iterator[None]:
    """Two accounts asking for one name: the unique key decides."""
    try:
        yield
    except IntegrityError as exc:
        if isinstance(exc.orig, UniqueViolation) and (
            exc.orig.diag.constraint_name == "users_username_key"
        ):
            raise UsernameTaken from exc
        raise


def _claim_username(session: Session, user: User, name: str) -> None:
    """Take a name that no other account has or ever had."""
    repository.lock_usernames(session, {name, user.username or name})
    if repository.former_username_owner(session, name) not in (None, user.id):
        raise UsernameTaken
    user.username = name


def patch_profile(session: Session, user_id: UUID, patch: ProfilePatch) -> Profile:
    fields = patch.model_fields_set
    if patch.username in RESERVED_USERNAMES:
        raise UsernameTaken
    with _username_conflicts(), session.begin():
        user = _active_user(session, user_id, lock=True)
        if patch.display_name is not None:
            user.display_name = patch.display_name
        if patch.username is not None and patch.username != user.username:
            if user.username is not None:
                raise UsernameAlreadySet
            _claim_username(session, user, patch.username)
        if "bio" in fields:
            user.bio = patch.bio or None
        if "home_area_id" in fields:
            if patch.home_area_id is not None and not regions.is_area(session, patch.home_area_id):
                raise InvalidHomeArea
            user.home_area_id = patch.home_area_id
        if "profile_location_id" in fields:
            location = patch.profile_location_id
            if location is not None and regions.region_name(session, location) is None:
                raise InvalidProfileLocation
            user.profile_location_id = location
        if "home_point" in fields:
            repository.write_location(session, user_id, patch.home_point)
        if fields:
            user.updated_at = datetime.now(UTC)
        session.flush()
        return _profile(session, user)


def change_username(session: Session, user_id: UUID, name: str) -> Profile:
    """Move the account to a new username, once every 30 days (D-39).

    The old name is never given to anyone else. Its owner may take it back at a later change.
    """
    with _username_conflicts(), session.begin():
        user = _active_user(session, user_id, lock=True)
        old, now = user.username, datetime.now(UTC)
        if name != old:
            # The first name, chosen at onboarding, is not a change.
            if old is not None and _username_changeable_at(user, now) is not None:
                raise UsernameChangeTooSoon
            if name in RESERVED_USERNAMES:
                raise UsernameTaken
            _claim_username(session, user, name)
            if old is not None:
                repository.record_username_change(session, user.id, old, name, now)
                user.username_changed_at = now
            user.updated_at = now
            session.flush()
        return _profile(session, user)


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
