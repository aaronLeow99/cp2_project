from gatherx.core.errors import ApiError


class GearItemNotFound(ApiError):
    status = 404
    code = "ACTIVITY_NOT_FOUND"
    message = "Gear item not found"


class InvalidGear(ApiError):
    status = 422
    code = "VALIDATION_FAILED"
    message = "Invalid gear item, duplicate name or checklist limit"


class GearLocked(ApiError):
    status = 409
    code = "VALIDATION_FAILED"
    message = "The gear checklist no longer allows this action"


class GearAlreadyClaimed(ApiError):
    status = 409
    code = "GEAR_ALREADY_CLAIMED"
    message = "Another member has claimed this item"
