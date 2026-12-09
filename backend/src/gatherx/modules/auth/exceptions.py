from gatherx.core.errors import ApiError


class RateLimited(ApiError):
    status = 429
    code = "RATE_LIMITED"
    message = "Too many attempts"
