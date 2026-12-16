import logging

from gatherx.core.logging import OmitAccessQuery


def test_inv16_access_log_omits_search_coordinates() -> None:
    record = logging.LogRecord(
        "uvicorn.access",
        logging.INFO,
        __file__,
        1,
        '%s - "%s %s HTTP/%s" %d',
        ("local", "GET", "/api/v1/activities?latitude=3.125&longitude=101.875", "1.1", 200),
        None,
    )
    assert OmitAccessQuery().filter(record)
    assert record.getMessage() == 'local - "GET /api/v1/activities HTTP/1.1" 200'


def test_access_log_omits_the_search_term() -> None:
    record = logging.LogRecord(
        "uvicorn.access",
        logging.INFO,
        __file__,
        1,
        '%s - "%s %s HTTP/%s" %d',
        ("local", "GET", "/api/v1/activities?q=doubles%20night&area_id=x", "1.1", 200),
        None,
    )
    assert OmitAccessQuery().filter(record)
    assert "doubles" not in record.getMessage()
    assert record.getMessage() == 'local - "GET /api/v1/activities HTTP/1.1" 200'


def test_inv16_websocket_access_log_omits_query_credentials() -> None:
    record = logging.LogRecord(
        "uvicorn.error",
        logging.INFO,
        __file__,
        1,
        '%s - "WebSocket %s" 403',
        ("local", "/ws/activities/activity-id?token=fixture"),
        None,
    )
    assert OmitAccessQuery().filter(record)
    assert record.getMessage() == 'local - "WebSocket /ws/activities/activity-id" 403'
