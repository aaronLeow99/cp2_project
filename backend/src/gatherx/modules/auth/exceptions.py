from gatherx.core.errors import ApiError


class RateLimited(ApiError):
    status = 429
    code = "RATE_LIMITED"
    message = "Too many attempts"


class InvalidEmailToken(ApiError):
    status = 422
    code = "VALIDATION_FAILED"
    message = "This link is invalid, expired or already used"
