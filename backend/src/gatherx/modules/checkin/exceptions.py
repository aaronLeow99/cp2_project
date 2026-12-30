from gatherx.core.errors import ApiError


class AttendanceNotFound(ApiError):
    status = 404
    code = "ATTENDANCE_NOT_FOUND"
    message = "Confirmed attendance record not found"


class VerificationClosed(ApiError):
    status = 409
    code = "ATTENDANCE_VERIFICATION_CLOSED"
    message = "Verification is available for 24 hours after the activity ends"


class StaleAttendance(ApiError):
    status = 409
    code = "STALE_ATTENDANCE_VERSION"
    message = "Attendance changed. Reload it before trying again."


class InvalidAttendanceEvidence(ApiError):
    status = 422
    code = "VALIDATION_FAILED"
    message = "Provide a reason when correcting a label. Check-ins remain locked as present."


class AttendanceAlreadyRecorded(ApiError):
    status = 409
    code = "ATTENDANCE_ALREADY_RECORDED"
    message = "The activity time cannot change after attendance has been recorded"
