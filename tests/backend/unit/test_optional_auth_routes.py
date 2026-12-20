"""Only visibility-checked profile and media reads may use optional authentication."""

from fastapi.dependencies.models import Dependant
from fastapi.routing import APIRoute

from gatherx.core.security import optional_user_id, require_user_id
from gatherx.main import app

# Every route that takes `optional_user_id`: a signed-out browser may read these.
ALLOWED = {
    ("GET", "/api/v1/users/{username}"),
    ("GET", "/api/v1/users/{username}/stats"),
    ("GET", "/api/v1/users/{username}/history"),
    ("GET", "/api/v1/users/{username}/badges"),
    ("GET", "/media/{kind}/{file_id}.webp"),
}


def _uses(dependant: Dependant, target: object) -> bool:
    return dependant.call is target or any(_uses(sub, target) for sub in dependant.dependencies)


def _routes() -> list[tuple[str, str, Dependant]]:
    # FastAPI keeps each included router whole: read its routes (main adds no prefix).
    found = [
        (method, route.path, route.dependant)
        for included in app.routes
        for route in (
            included.original_router.routes if hasattr(included, "original_router") else [included]
        )
        if isinstance(route, APIRoute)
        for method in route.methods or ()
    ]
    assert len(found) > 60, "the route walk found too few routes to mean anything"
    return found


def test_only_the_public_profile_reads_take_an_optional_user() -> None:
    found = {(m, p) for m, p, dependant in _routes() if _uses(dependant, optional_user_id)}
    assert found == ALLOWED


def test_no_route_takes_both_a_required_and_an_optional_user() -> None:
    both = [
        (m, p)
        for m, p, dependant in _routes()
        if _uses(dependant, optional_user_id) and _uses(dependant, require_user_id)
    ]
    assert both == []
