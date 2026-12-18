from gatherx.core.errors import ApiError


class ChatNotAllowed(ApiError):
    status = 403
    code = "CHAT_NOT_ALLOWED"
    message = "You do not have access to this chat"


class ChatReadOnly(ApiError):
    status = 409
    code = "CHAT_READ_ONLY"
    message = "This chat is read-only"


class PollClosed(ApiError):
    status = 409
    code = "POLL_CLOSED"
    message = "This poll has closed"


class PollLimitReached(ApiError):
    status = 409
    code = "POLL_LIMIT_REACHED"
    message = "This activity already has the most open polls it can have"


class InvalidPollDeadline(ApiError):
    status = 422
    code = "VALIDATION_FAILED"
    message = "A poll deadline must be at least 5 minutes ahead and before the chat closes"


class InvalidChat(ApiError):
    status = 422
    code = "VALIDATION_FAILED"
    message = "Invalid chat cursor, state or client message ID"


class ChatRateLimited(ApiError):
    status = 429
    code = "RATE_LIMITED"
    message = "Too many messages. Wait a moment and try again."


class ChatUnavailable(ApiError):
    status = 503
    code = "DEPENDENCY_UNAVAILABLE"
    message = "Chat is temporarily unavailable"
