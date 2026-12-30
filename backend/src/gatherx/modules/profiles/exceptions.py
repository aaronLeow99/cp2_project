from gatherx.core.errors import ApiError


class ProfileNotFound(ApiError):
    """Unknown, deactivated and hidden profiles all answer this, so a name cannot be probed."""

    status = 404
    code = "PROFILE_NOT_FOUND"
    message = "Profile not found"


class InvalidHistoryCursor(ApiError):
    status = 422
    code = "VALIDATION_FAILED"
    message = "The cursor is not valid"
