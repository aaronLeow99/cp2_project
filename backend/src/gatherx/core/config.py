from functools import lru_cache
from pathlib import Path

from pydantic import SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str = "postgresql+psycopg://gatherx@127.0.0.1:5432/gatherx"
    redis_url: str = "redis://127.0.0.1:6379/0"
    jwt_secret: SecretStr | None = None
    expo_access_token: SecretStr | None = None
    web_origin: str = "http://localhost:5173"
    media_root: Path = Path(".local-media")
    # Capture-only by default (Mailpit from compose.yaml). No relay or credentials until T-W8.06.
    smtp_host: str = "127.0.0.1"
    smtp_port: int = 1025
    mail_from: str = "GatherX <no-reply@gatherx.localhost>"


@lru_cache
def get_settings() -> Settings:
    return Settings()
