# ============================================================================
# SISTEMA DE INFORMACIÓN ACADÉMICA (SIA) - CUCEI / UDG
# MÓDULOS 1-6 (SQL): MANEJADOR DE EXCEPCIONES DE POSTGRESQL PARA FASTAPI
# Archivo: backend/app/core/pg_errors.py
# ============================================================================
# Traduce errores de psycopg (PostgreSQL) a respuestas HTTP claras:
#   - RAISE EXCEPTION de triggers (SQLSTATE clase P0: P0001/P0002/P0003) -> 400
#   - Duplicado de llave primaria / UNIQUE (23505)                      -> 409
#   - Llave foránea inexistente al insertar/actualizar (23503)          -> 400
#   - Llave foránea que impide eliminar (23503 + operacion="eliminar")  -> 409
#   - CHECK / NOT NULL / datos con formato inválido (23514, 23502, 22*) -> 400
#   - Motor caído o conexión rechazada (OperationalError, clase 08)     -> 503
#   - Cualquier otro error                                              -> 500
#
# Uso en un endpoint:
#   try:
#       ...
#   except psycopg.Error as exc:
#       raise traducir_error_pg(exc) from exc
#
# Uso global en backend/app/main.py (respaldo para errores no capturados):
#   registrar_manejadores_pg(app)
# ============================================================================

from __future__ import annotations

from typing import Optional

import psycopg
from fastapi import FastAPI, HTTPException, Request, status
from fastapi.responses import JSONResponse

SQLSTATE_UNIQUE_VIOLATION = "23505"
SQLSTATE_FOREIGN_KEY_VIOLATION = "23503"
SQLSTATE_CHECK_VIOLATION = "23514"
SQLSTATE_NOT_NULL_VIOLATION = "23502"

OPERACION_ELIMINAR = "eliminar"


def _sqlstate(exc: psycopg.Error) -> Optional[str]:
    diag = getattr(exc, "diag", None)
    return (diag.sqlstate if diag is not None else None) or getattr(exc, "sqlstate", None)


def _mensaje_principal(exc: psycopg.Error) -> str:
    """Mensaje primario del motor, sin CONTEXT ni trazas internas de PL/pgSQL."""
    diag = getattr(exc, "diag", None)
    mensaje = diag.message_primary if diag is not None else None
    return (mensaje or str(exc).splitlines()[0]).strip()


def _restriccion(exc: psycopg.Error) -> str:
    diag = getattr(exc, "diag", None)
    return (diag.constraint_name if diag is not None else None) or "restricción de integridad"


def traducir_error_pg(exc: psycopg.Error, operacion: Optional[str] = None) -> HTTPException:
    """
    Convierte una excepción de psycopg en HTTPException con mensaje claro en español.

    operacion: indique "eliminar" en endpoints DELETE para que una violación de
    llave foránea se reporte como conflicto (409) y no como dato inválido (400).
    """
    sqlstate = _sqlstate(exc) or ""

    # 1. RAISE EXCEPTION de los triggers del Sprint 4 (database/triggers_sprint4.sql)
    if sqlstate.startswith("P0"):
        return HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=_mensaje_principal(exc),
        )

    # 2. Violaciones de integridad declarativa
    if sqlstate == SQLSTATE_UNIQUE_VIOLATION:
        return HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"OPERACIÓN RECHAZADA [{_restriccion(exc)}]: "
                "Ya existe un registro con esos datos únicos."
            ),
        )

    if sqlstate == SQLSTATE_FOREIGN_KEY_VIOLATION:
        if operacion == OPERACION_ELIMINAR:
            return HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=(
                    f"OPERACIÓN RECHAZADA [{_restriccion(exc)}]: "
                    "No se puede eliminar el registro porque otros registros dependen de él."
                ),
            )
        return HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                f"OPERACIÓN RECHAZADA [{_restriccion(exc)}]: "
                "Uno de los identificadores enviados no existe en la tabla relacionada."
            ),
        )

    if sqlstate == SQLSTATE_CHECK_VIOLATION:
        return HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                f"OPERACIÓN RECHAZADA [{_restriccion(exc)}]: "
                "El valor enviado no cumple la regla de validación de la base de datos."
            ),
        )

    if sqlstate == SQLSTATE_NOT_NULL_VIOLATION:
        diag = getattr(exc, "diag", None)
        columna = (diag.column_name if diag is not None else None) or "desconocida"
        return HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"OPERACIÓN RECHAZADA: El campo obligatorio '{columna}' no puede ser nulo.",
        )

    if sqlstate.startswith("22"):
        return HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                f"OPERACIÓN RECHAZADA (SQLSTATE {sqlstate}): "
                "Un dato enviado tiene formato, tamaño o rango inválido."
            ),
        )

    # 3. Motor no disponible (conexión rechazada, timeout, servidor apagándose)
    if isinstance(exc, psycopg.OperationalError) or sqlstate.startswith("08"):
        return HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="La base de datos PostgreSQL (sia_cucei_db) no está disponible en este momento.",
        )

    # 4. Error no contemplado: no se exponen detalles internos (nombres de columnas, SQL)
    return HTTPException(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        detail=f"Error interno de base de datos (SQLSTATE {sqlstate or 'N/D'}).",
    )


async def _manejar_error_psycopg(_request: Request, exc: psycopg.Error) -> JSONResponse:
    http = traducir_error_pg(exc)
    return JSONResponse(status_code=http.status_code, content={"detail": http.detail})


def registrar_manejadores_pg(app: FastAPI) -> None:
    """Registra el manejador global para cualquier psycopg.Error no capturado."""
    app.add_exception_handler(psycopg.Error, _manejar_error_psycopg)
