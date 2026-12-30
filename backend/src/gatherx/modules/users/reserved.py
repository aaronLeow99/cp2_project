"""Usernames nobody may take (T-W1.06, owner list of 2026-12-11).

A reserved name answers 409 USERNAME_TAKEN like a taken one, so the list is not exposed.
Web first path segments are included (hyphens as underscores) so a profile URL never looks like
an app page; tests/backend/unit/test_reserved_usernames.py keeps this in step with the routes.
"""

RESERVED_USERNAMES = frozenset(
    {
        # Owner list.
        "admin",
        "administrator",
        "api",
        "gatherx",
        "help",
        "moderator",
        "null",
        "official",
        "root",
        "staff",
        "support",
        "system",
        "undefined",
        # Web first path segments (router.tsx and web_architecture §4) and served paths.
        "calendar",
        "chat",
        "checkin",
        "create",
        "dev",
        "explore",
        "forgot_password",
        "history",
        "hosted",
        "login",
        "media",
        "notifications",
        "onboarding",
        "reset_password",
        "search",
        "settings",
        "share",
        "signup",
        "status",
        "verify_email",
    }
)
