from gatherx.core.errors import ApiError


class TeamsLocked(ApiError):
    status = 409
    code = "TEAMS_LOCKED"
    message = "Teams are turned off or have a result, or the activity is not published or has ended"


class TeamsOutOfDate(ApiError):
    status = 409
    code = "TEAMS_OUT_OF_DATE"
    message = "The people or the teams have changed. Reload them before confirming."


class TeamsTooFewPeople(ApiError):
    status = 409
    code = "TEAMS_TOO_FEW_PEOPLE"
    message = "Teams need at least four confirmed people and two for each team"


class TeamsResultClosed(ApiError):
    status = 409
    code = "TEAMS_RESULT_CLOSED"
    message = "A result needs confirmed teams, from the start until 24 hours after the end"


class InvalidPlaces(ApiError):
    status = 422
    code = "VALIDATION_FAILED"
    message = "Send one place for each team"


class SuggestionsRateLimited(ApiError):
    status = 429
    code = "RATE_LIMITED"
    message = "Too many suggestions. Wait a few minutes and try again."


class SuggestionsUnavailable(ApiError):
    status = 503
    code = "SERVICE_UNAVAILABLE"
    message = "Suggestions are temporarily unavailable"
