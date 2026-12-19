from gatherx.core.errors import ApiError


class NotificationNotFound(ApiError):
    """Also for another user's notification, so an id says nothing about anyone else."""

    status = 404
    code = "NOTIFICATION_NOT_FOUND"
    message = "Notification not found"


class InvalidNotificationCursor(ApiError):
    status = 422
    code = "VALIDATION_FAILED"
    message = "Invalid notification cursor"
