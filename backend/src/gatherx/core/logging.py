from logging import Filter, LogRecord


class OmitAccessQuery(Filter):
    """Preserve Uvicorn HTTP and WebSocket access records without query parameters."""

    def filter(self, record: LogRecord) -> bool:
        args = record.args
        if isinstance(args, tuple) and len(args) == 5:
            client, method, target, protocol, status = args
            if isinstance(target, str):
                record.args = (client, method, target.partition("?")[0], protocol, status)
        elif (
            isinstance(args, tuple)
            and len(args) in (2, 3)
            and isinstance(record.msg, str)
            and record.msg.startswith('%s - "WebSocket %s"')
            and isinstance(args[1], str)
        ):
            record.args = (args[0], args[1].partition("?")[0], *args[2:])
        return True
