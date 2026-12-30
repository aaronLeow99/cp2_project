from gatherx.core.errors import ApiError


class RsvpBlockedByOrganiser(ApiError):
    status = 409
    code = "RSVP_BLOCKED_BY_ORGANISER"
    message = "The host removed you from this activity"


class HostCannotLeave(ApiError):
    status = 409
    code = "HOST_CANNOT_LEAVE"
    message = "Cancel the activity to leave your host seat"


class ActivityFull(ApiError):
    status = 409
    code = "ACTIVITY_FULL"
    message = "This activity has no available seats"


class WaitlistFull(ApiError):
    status = 409
    code = "WAITLIST_FULL"
    message = "This activity's waitlist is full"


class InvalidRsvpTransition(ApiError):
    status = 409
    code = "RSVP_INVALID_TRANSITION"
    message = "This RSVP cannot change to the requested state"


class OfferExpired(ApiError):
    status = 409
    code = "OFFER_EXPIRED"
    message = "This offer is no longer available"


class RsvpNotFound(ApiError):
    status = 404
    code = "PERMISSION_DENIED"
    message = "RSVP not found"


class RsvpTimeConflict(ApiError):
    status = 409
    code = "RSVP_TIME_CONFLICT"
    message = "This time overlaps another confirmed RSVP or active offer"


class LevelRequired(ApiError):
    status = 422
    code = "LEVEL_REQUIRED"
    message = "This activity's category asks for your level"


class LevelNotAsked(ApiError):
    status = 422
    code = "LEVEL_NOT_ASKED"
    message = "This activity's category asks for no level"


class IdempotencyLevelConflict(ApiError):
    status = 409
    code = "IDEMPOTENCY_CONFLICT"
    message = "This Idempotency-Key was already used with a different level"


class IdempotencyConflict(ApiError):
    status = 422
    code = "VALIDATION_FAILED"
    message = "This Idempotency-Key was already used for a different request"
