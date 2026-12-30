from collections.abc import Callable
from functools import wraps
from inspect import signature
from typing import Concatenate

import structlog
from psycopg.errors import DeadlockDetected
from sqlalchemy.exc import DBAPIError
from sqlalchemy.orm import Session

_logger = structlog.get_logger(__name__)


def retry_on_deadlock[**P, T](
    operation: Callable[Concatenate[Session, P], T],
) -> Callable[Concatenate[Session, P], T]:
    call_signature = signature(operation)

    @wraps(operation)
    def retry(session: Session, /, *args: P.args, **kwargs: P.kwargs) -> T:
        try:
            return operation(session, *args, **kwargs)
        except DBAPIError as error:
            if not isinstance(error.orig, DeadlockDetected):
                raise
            session.rollback()
            request_id = call_signature.bind(session, *args, **kwargs).arguments["request_id"]
            _logger.warning("deadlock_retry", operation=operation.__name__, request_id=request_id)
        return operation(session, *args, **kwargs)

    return retry
