from uuid import UUID, uuid4

from gatherx.modules.rsvp.repository import join_lock_key

BIGINT = range(-(2**63), 2**63)


def test_the_key_is_per_user_and_fits_a_bigint() -> None:
    user = uuid4()
    assert join_lock_key(user) == join_lock_key(UUID(str(user)))
    keys = {join_lock_key(uuid4()) for _ in range(1000)}
    assert len(keys) == 1000
    assert all(key in BIGINT for key in keys)


def test_the_key_is_pinned_because_every_server_version_must_derive_the_same_one() -> None:
    # Changing the derivation lets two versions run side by side without queuing each other's
    # joins during a rolling deploy: change these values only on purpose.
    assert join_lock_key(UUID(int=0)) == -7958645638960130197
    assert join_lock_key(UUID("5455816d-0d92-4826-ac84-ec6292bd7331")) == -7567824423246854710
