from gatherx.core.errors import ApiError


class TeamsLocked(ApiError):
    status = 409
    code = "TEAMS_LOCKED"
    message = "Teams are turned off, or the activity is not published or has ended"


class TeamsOutOfDate(ApiError):
    status = 409
    code = "TEAMS_OUT_OF_DATE"
    message = "The people or the teams have changed. Reload them before confirming."


class TeamsTooFewPeople(ApiError):
    status = 409
    code = "TEAMS_TOO_FEW_PEOPLE"
    message = "Teams need at least four confirmed people and two for each team"
