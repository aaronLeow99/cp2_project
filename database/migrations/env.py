from alembic import context

from gatherx.core.config import get_settings
from gatherx.core.database import get_engine


def run_migrations() -> None:
    if context.is_offline_mode():
        context.configure(url=get_settings().database_url, literal_binds=True)
        with context.begin_transaction():
            context.run_migrations()
        return
    # Tests pass an open connection to migrate a scratch database.
    supplied = context.config.attributes.get("connection")
    if supplied is not None:
        context.configure(connection=supplied)
        with context.begin_transaction():
            context.run_migrations()
        return
    with get_engine().connect() as connection:
        context.configure(connection=connection)
        with context.begin_transaction():
            context.run_migrations()


run_migrations()
