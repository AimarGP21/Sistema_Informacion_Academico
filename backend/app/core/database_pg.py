from typing import Generator
import psycopg2
from psycopg2.extras import RealDictCursor
from app.core.config import settings


def get_pg_connection() -> Generator[psycopg2.extensions.connection, None, None]:
    """
    Dependencia de FastAPI que abre una conexión a PostgreSQL por petición
    y garantiza su cierre al finalizar.
    """
    conn = psycopg2.connect(
        dsn=settings.postgres_dsn,
        cursor_factory=RealDictCursor,
    )
    try:
        yield conn
    finally:
        conn.close()