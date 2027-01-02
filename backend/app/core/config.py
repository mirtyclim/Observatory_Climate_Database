from pathlib import Path

from pydantic import SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy.engine import URL

PROJECT_ROOT = Path(__file__).resolve().parents[3]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=PROJECT_ROOT / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    app_name: str = "Observatorio Climático"
    app_env: str = "development"
    debug: bool = False
    api_v1_prefix: str = "/api/v1"
    storage_root: Path = PROJECT_ROOT / "storage"
    viewer_allow_internal_sources: bool | None = None
    climogram_min_coverage_pct: float = 80.0

    @property
    def allow_internal_publication(self) -> bool:
        if self.viewer_allow_internal_sources is not None:
            return self.viewer_allow_internal_sources
        return self.app_env.lower() == "development"

    postgres_db: str = "observatorio_climatico"
    postgres_user: str = "observatorio_app"
    postgres_password: SecretStr = SecretStr("")
    postgres_host: str = "127.0.0.1"
    postgres_port: int = 5432
    database_url: str | None = None

    @property
    def sqlalchemy_database_url(self) -> str:
        if self.database_url:
            return self.database_url

        return URL.create(
            drivername="postgresql+psycopg",
            username=self.postgres_user,
            password=self.postgres_password.get_secret_value(),
            host=self.postgres_host,
            port=self.postgres_port,
            database=self.postgres_db,
        ).render_as_string(hide_password=False)


settings = Settings()
