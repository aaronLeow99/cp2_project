from gatherx.core.errors import ApiError


class ActivityNotFound(ApiError):
    status = 404
    code = "ACTIVITY_NOT_FOUND"
    message = "Activity not found"


class ActivityPermissionDenied(ApiError):
    status = 403
    code = "PERMISSION_DENIED"
    message = "Your account does not have permission for this activity action"


class InvalidActivity(ApiError):
    status = 422
    code = "VALIDATION_FAILED"
    message = "Invalid activity, reference or search cursor"


class StaleActivityVersion(ApiError):
    status = 409
    code = "STALE_ACTIVITY_VERSION"
    message = "The activity changed. Reload it before trying again."


class ActivityFeeIncrease(InvalidActivity):
    code = "ACTIVITY_FEE_INCREASE"
    message = "The fee cannot increase after a participant confirms."


class CancellationNotAllowed(ApiError):
    status = 409
    code = "ACTIVITY_CANCELLATION_NOT_ALLOWED"
    message = "This activity can no longer be cancelled."


class ActivityCancelled(ApiError):
    status = 409
    code = "ACTIVITY_CANCELLED"
    message = "The activity is cancelled"


class InvalidActivityTransition(ApiError):
    status = 409
    code = "VALIDATION_FAILED"
    message = "The activity state does not allow this action"


class CapacityBelowConfirmed(InvalidActivityTransition):
    code = "CAPACITY_BELOW_CONFIRMED"
    message = "Capacity cannot be smaller than the number of confirmed participants"


class CapacityBelowOccupied(InvalidActivityTransition):
    code = "CAPACITY_BELOW_OCCUPIED"
    message = "Capacity must account for confirmed participants and outstanding offers"


class CapacityBelowWaitlist(InvalidActivityTransition):
    code = "WAITLIST_FULL"
    message = "Waitlist capacity cannot be smaller than the current waitlist"


class VenueSuperseded(ApiError):
    status = 409
    code = "VENUE_SUPERSEDED"
    message = "This venue has been replaced. Reload your venues."


class VisibilityCannotNarrow(ApiError):
    status = 409
    code = "ACTIVITY_VISIBILITY_CANNOT_NARROW"
    message = "Published activity visibility may only be widened"


class InviteInvalid(ApiError):
    status = 422
    code = "INVITE_INVALID"
    message = "This invitation is not valid"


class InviteExpired(InviteInvalid):
    code = "INVITE_EXPIRED"
    message = "This invitation has expired"


class InviteRevoked(InviteInvalid):
    code = "INVITE_REVOKED"
    message = "This invitation was revoked"


class InviteExhausted(InviteInvalid):
    code = "INVITE_EXHAUSTED"
    message = "This invitation has no uses left"
