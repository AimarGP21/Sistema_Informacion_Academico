# ============================================================================
# SISTEMA DE INFORMACIÓN ACADÉMICA (SIA) - CUCEI / UDG
# MÓDULO 7 (NOSQL): CONEXIÓN Y CLIENTE MONGODB PARA FASTAPI
# Archivo: backend/app/core/database_mongo.py
# ============================================================================

from __future__ import annotations

import os
from pathlib import Path
from typing import Any

from pymongo import MongoClient
from pymongo.database import Database
from pymongo.errors import PyMongoError

# ----------------------------------------------------------------------------
# 1. Carga resiliente de variables de entorno (.env y app.core.config)
# ----------------------------------------------------------------------------
def _cargar_env_local() -> None:
    """Carga variables desde .env en /backend o en la raíz del repositorio."""
    rutas_candidatas = [
        Path(__file__).resolve().parents[2] / ".env",  # backend/.env
        Path(__file__).resolve().parents[3] / ".env",  # raíz/.env
    ]

    try:
        from dotenv import load_dotenv  # type: ignore

        for ruta in rutas_candidatas:
            if ruta.is_file():
                load_dotenv(dotenv_path=ruta, override=False)
        return
    except ImportError:
        pass

    # Fallback ligero en caso de que python-dotenv no esté instalado
    for ruta in rutas_candidatas:
        if not ruta.is_file():
            continue
        for linea in ruta.read_text(encoding="utf-8").splitlines():
            limpia = linea.strip()
            if not limpia or limpia.startswith("#") or "=" not in limpia:
                continue
            clave, valor = limpia.split("=", 1)
            clave = clave.strip()
            valor = valor.strip().strip("'").strip('"')
            if clave and clave not in os.environ:
                os.environ[clave] = valor


_cargar_env_local()


def _resolver_configuracion_mongo() -> tuple[str, str]:
    """Obtiene MONGO_URI y MONGO_DB_NAME desde app.core.config o variables de entorno."""
    uri_default = "mongodb://127.0.0.1:27017"
    db_default = "cucei_investigacion_db"

    try:
        from app.core import config as core_config  # type: ignore

        settings = getattr(core_config, "settings", core_config)
        uri = (
            getattr(settings, "MONGO_URI", None)
            or getattr(settings, "mongo_uri", None)
            or os.getenv("MONGO_URI", uri_default)
        )
        db_name = (
            getattr(settings, "MONGO_DB_NAME", None)
            or getattr(settings, "mongo_db_name", None)
            or os.getenv("MONGO_DB_NAME", db_default)
        )
        return str(uri), str(db_name)
    except Exception:
        return (
            os.getenv("MONGO_URI", uri_default),
            os.getenv("MONGO_DB_NAME", db_default),
        )


MONGO_URI, MONGO_DB_NAME = _resolver_configuracion_mongo()

# ----------------------------------------------------------------------------
# 2. Constantes oficiales de colecciones y vistas (Modulo_7_MongoDB.js)
# ----------------------------------------------------------------------------
COLLECTION_PROYECTOS = "proyectos_investigacion"
COLLECTION_ARTICULOS = "articulos_publicados"
COLLECTION_PROPIEDAD = "propiedad_intelectual"

VIEW_KPI_FINANCIAMIENTO = "vw_kpi_financiamiento_proyectos"
VIEW_KPI_PRODUCCION_CUARTIL = "vw_kpi_produccion_cientifica_cuartil"

_mongo_client: MongoClient | None = None


# ----------------------------------------------------------------------------
# 3. Gestión de ciclo de vida e inyección de dependencias para FastAPI
# ----------------------------------------------------------------------------
def get_mongo_client() -> MongoClient:
    """Retorna una instancia singleton de MongoClient con timeouts acotados."""
    global _mongo_client
    if _mongo_client is None:
        _mongo_client = MongoClient(
            MONGO_URI,
            connectTimeoutMS=5000,
            serverSelectionTimeoutMS=5000,
            tz_aware=True,
        )
    return _mongo_client


def get_mongo_db() -> Database:
    """Dependencia FastAPI que entrega la base de datos documental cucei_investigacion_db."""
    client = get_mongo_client()
    return client[MONGO_DB_NAME]


def connect_to_mongo() -> Database:
    """Verifica conectividad activa con ping al motor MongoDB (útil en startup/lifespan)."""
    client = get_mongo_client()
    client.admin.command("ping")
    return client[MONGO_DB_NAME]


def close_mongo_connection() -> None:
    """Cierra limpiamente el pool de conexiones de MongoDB (útil en shutdown/lifespan)."""
    global _mongo_client
    if _mongo_client is not None:
        _mongo_client.close()
        _mongo_client = None


def check_mongo_health() -> dict[str, Any]:
    """Inspecciona el estado en vivo de MongoDB, sus colecciones y vistas analíticas."""
    try:
        db = connect_to_mongo()
        nombres_objetos = set(db.list_collection_names())
        return {
            "status": "ok",
            "motor": "MongoDB",
            "database": MONGO_DB_NAME,
            "colecciones_presentes": sorted(
                c
                for c in [
                    COLLECTION_PROYECTOS,
                    COLLECTION_ARTICULOS,
                    COLLECTION_PROPIEDAD,
                ]
                if c in nombres_objetos
            ),
            "vistas_kpi_presentes": sorted(
                v
                for v in [
                    VIEW_KPI_FINANCIAMIENTO,
                    VIEW_KPI_PRODUCCION_CUARTIL,
                ]
                if v in nombres_objetos
            ),
            "conteo_documentos": {
                COLLECTION_PROYECTOS: db[COLLECTION_PROYECTOS].count_documents({}),
                COLLECTION_ARTICULOS: db[COLLECTION_ARTICULOS].count_documents({}),
                COLLECTION_PROPIEDAD: db[COLLECTION_PROPIEDAD].count_documents({}),
            },
        }
    except PyMongoError as exc:
        return {
            "status": "error",
            "motor": "MongoDB",
            "database": MONGO_DB_NAME,
            "detalle": str(exc),
        }
