from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Header, Request, Response
from fastapi.responses import JSONResponse
from redis import Redis
from sqlalchemy.orm import Session

from gatherx.core.database import get_session
from gatherx.core.errors import ErrorBody, ErrorEnvelope
from gatherx.core.redis_client import get_redis
from gatherx.core.security import AccessSession, require_access
from gatherx.core.web_session import CLIENT_HEADER, clear_session
from gatherx.modules.account import service
from gatherx.modules.account.exceptions import HostingNotEnded
from gatherx.modules.account.schemas import AccountDeletion, HostingNotEndedEnvelope

router = APIRouter(
    prefix="/api/v1",
    tags=["users"],
    responses={code: {"model": ErrorEnvelope} for code in (401, 403, 422, 429, 503)},
)


@router.delete("/users/me", status_code=204, responses={409: {"model": HostingNotEndedEnvelope}})
def delete_account(
    data: AccountDeletion,
    request: Request,
    session: Annotated[Session, Depends(get_session)],
    redis: Annotated[Redis, Depends(get_redis)],
    access: Annotated[AccessSession, Depends(require_access)],
    client: Annotated[Literal["web"] | None, Header(alias=CLIENT_HEADER)] = None,
) -> Response:
    """Delete the signed-in account for good, confirmed with its password.

    422 `WRONG_PASSWORD` when the password is not correct. 409 `HOSTING_NOT_ENDED` while the
    person hosts an activity that has not ended, with those activities. Every login, link and
    push registration stops working at once; the server removes the rest by itself.
    """
    try:
        service.delete_account(
            session, redis, access.user_id, data.password, request.state.request_id
        )
    except HostingNotEnded as error:
        body = HostingNotEndedEnvelope(
            error=ErrorBody(
                code=error.code, message=error.message, request_id=request.state.request_id
            ),
            activities=error.activities,
        )
        return JSONResponse(
            status_code=error.status, content=body.model_dump(mode="json", exclude_none=True)
        )
    response = Response(status_code=204, headers={"Cache-Control": "no-store"})
    if client == "web":
        clear_session(response)
    return response
