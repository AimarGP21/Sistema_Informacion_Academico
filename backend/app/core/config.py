import logging
from pathlib import Path
from typing import List
from pydantic_settings import BaseSettings, SettingsConfigDict

logger = logging.getLogger(__name__)

# Busca .env en /backend/.env o en la raíz del repositorio
BASE_DIR = Path(__file__).resolve().parent.parent.parent
ENV_FILE = BASE_DIR / ".env" if (BASE_DIR / ".env").exists() else BASE_DIR.parent / ".env"

_DEV_FALLBACK_JWT_SECRET = "dev-only-insecure-jwt-secret-set-JWT_SECRET_KEY-in-env"


class Settings(BaseSettings):
    # PostgreSQL (Módulos 1 al 6)
    POSTGRES_HOST: str = "127.0.0.1"
    POSTGRES_PORT: int = 5432
    POSTGRES_DB: str = "sia_cucei_db"
    POSTGRES_USER: str = "postgres"
    POSTGRES_PASSWORD: str = ""
    DATABASE_URL: str | None = None

    # MongoDB (Módulo 7)
    MONGO_URI: str = "mongodb://127.0.0.1:27017"
    MONGO_DB_NAME: str = "cucei_investigacion_db"

    # Seguridad / JWT / Bcrypt
    # IMPORTANTE: Definir siempre JWT_SECRET_KEY en el archivo .env local (ignorado por Git).
    # El valor por defecto solo permite ejecutar pruebas locales si .env aún no existe.
    JWT_SECRET_KEY: str = _DEV_FALLBACK_JWT_SECRET
    JWT_ALGORITHM: str = "HS256"
    JWT_ACCESS_TOKEN_EXPIRE_MINUTES: int = 120
    BCRYPT_ROUNDS: int = 12

    # Servidor y CORS
    BACKEND_HOST: str = "0.0.0.0"
    BACKEND_PORT: int = 8000
    CORS_ORIGINS: str = "http://localhost:5173,http://127.0.0.1:5173"

    model_config = SettingsConfigDict(
        env_file=str(ENV_FILE),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @property
    def cors_origins_list(self) -> List[str]:
        return [origin.strip() for origin in self.CORS_ORIGINS.split(",") if origin.strip()]

    @property
    def postgres_dsn(self) -> str:
        if self.DATABASE_URL:
            return self.DATABASE_URL
        return (
            f"postgresql://{self.POSTGRES_USER}:{self.POSTGRES_PASSWORD}"
            f"@{self.POSTGRES_HOST}:{self.POSTGRES_PORT}/{self.POSTGRES_DB}"
        )


settings = Settings()

if settings.JWT_SECRET_KEY == _DEV_FALLBACK_JWT_SECRET:
    logger.warning(
        "JWT_SECRET_KEY no está definida en .env; usando clave temporal solo para desarrollo local."
    )
