import re

from gatherx.modules.activities.models import new_public_slug


def test_public_slug_is_ten_base62_characters_and_not_repeated() -> None:
    slugs = [new_public_slug() for _ in range(5000)]

    assert all(re.fullmatch(r"[0-9A-Za-z]{10}", slug) for slug in slugs)
    assert len(set(slugs)) == len(slugs)
    # Every character class shows up: the alphabet is the full base62 set.
    joined = "".join(slugs)
    assert re.search(r"[0-9]", joined) and re.search(r"[A-Z]", joined)
    assert re.search(r"[a-z]", joined)
