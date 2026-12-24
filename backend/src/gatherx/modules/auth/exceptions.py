from gatherx.core.errors import ApiError


class RateLimited(ApiError):
    status = 429
    code = "RATE_LIMITED"
    message = "Too many attempts"


class WrongPassword(ApiError):
    """Not a 401: the session is still good, and clients sign out on a 401."""

    status = 422
    code = "WRONG_PASSWORD"
    message = "The current password is not correct"


class InvalidEmailToken(ApiError):
    status = 422
    code = "VALIDATION_FAILED"
    message = "This link is invalid, expired or already used"
