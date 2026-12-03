# ============================================================================
# SISTEMA DE INFORMACIÓN ACADÉMICA (SIA) - CUCEI / UDG
# MÓDULOS 4 Y 5 (SQL): ROUTER FASTAPI - CRUD POSTGRESQL Y CAPTURA DE TRIGGERS
# Archivo: backend/app/routers/sql_crud.router.py
# ============================================================================
# Entidades expuestas bajo /api/sql/...:
#   - estudiantes             (PK id_estudiante)
#   - inscripciones_materias  (PK compuesta id_estudiante + id_grupo)
#     El INSERT detona trg_validar_inscripcion_grupo (RAISE EXCEPTION P0001):
#     alumno no 'activo' o grupo sin cupo -> HTTP 400 con el mensaje del trigger.
#
# Conexión: DATABASE_URL o POSTGRES_HOST/PORT/DB/USER/PASSWORD (.env.example).
#
# Integración en backend/app/main.py:
#   import importlib.util, sys
#   from pathlib import Path
#   _spec = importlib.util.spec_from_file_location(
#       "sql_crud_router", Path(__file__).parent / "routers" / "sql_crud.router.py"
#   )
#   _mod = importlib.util.module_from_spec(_spec)
#   sys.modules[_spec.name] = _mod
#   _spec.loader.exec_module(_mod)
#   app.include_router(_mod.router)       # Expone rutas bajo /api/sql/...
#   _mod.registrar_manejadores_pg(app)    # Respaldo global de errores PostgreSQL
# ============================================================================

import base64
import hashlib
import hmac
import importlib.util
import json
import os
import sys
import time
from pathlib import Path
from typing import Any, Callable, Dict, Iterator, List, Optional

import psycopg
from fastapi import APIRouter, Depends, HTTPException, Path as PathParam, Query, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from psycopg import sql
from psycopg.conninfo import make_conninfo
from psycopg.rows import dict_row

# ----------------------------------------------------------------------------
# 1. Carga segura de módulos hermanos (soporta nombres con punto *.schema.py)
# ----------------------------------------------------------------------------
_APP_DIR = Path(__file__).resolve().parents[1]  # backend/app
_BACKEND_DIR = _APP_DIR.parent                  # backend
if str(_BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(_BACKEND_DIR))


def _cargar_modulo_por_ruta(nombre_modulo: str, ruta_archivo: Path) -> Any:
    if nombre_modulo in sys.modules:
        return sys.modules[nombre_modulo]
    spec = importlib.util.spec_from_file_location(nombre_modulo, ruta_archivo)
    if spec is None or spec.loader is None:
        raise ImportError(f"No fue posible cargar el módulo en {ruta_archivo}")
    modulo = importlib.util.module_from_spec(spec)
    sys.modules[nombre_modulo] = modulo
    spec.loader.exec_module(modulo)
    return modulo


try:
    from app.core.pg_errors import (
        OPERACION_ELIMINAR,
        registrar_manejadores_pg,
        traducir_error_pg,
    )
except ImportError:
    _pg_errors_mod = _cargar_modulo_por_ruta("app_core_pg_errors", _APP_DIR / "core" / "pg_errors.py")
    OPERACION_ELIMINAR = _pg_errors_mod.OPERACION_ELIMINAR
    registrar_manejadores_pg = _pg_errors_mod.registrar_manejadores_pg
    traducir_error_pg = _pg_errors_mod.traducir_error_pg

_schemas_mod = _cargar_modulo_por_ruta(
    "app_schemas_sql_crud_schema", _APP_DIR / "schemas" / "sql_crud.schema.py"
)

EstatusEscolarEnum = _schemas_mod.EstatusEscolarEnum
EstatusInscripcionEnum = _schemas_mod.EstatusInscripcionEnum
EstudianteCreate = _schemas_mod.EstudianteCreate
EstudianteUpdate = _schemas_mod.EstudianteUpdate
EstudianteResponse = _schemas_mod.EstudianteResponse
EliminarEstudianteResponse = _schemas_mod.EliminarEstudianteResponse
InscripcionCreate = _schemas_mod.InscripcionCreate
InscripcionUpdate = _schemas_mod.InscripcionUpdate
InscripcionResponse = _schemas_mod.InscripcionResponse
EliminarInscripcionResponse = _schemas_mod.EliminarInscripcionResponse
BecaCreate = _schemas_mod.BecaCreate
BecaResponse = _schemas_mod.BecaResponse
EliminarBecaResponse = _schemas_mod.EliminarBecaResponse


# ----------------------------------------------------------------------------
# 2. Configuración y conexión a PostgreSQL (sia_cucei_db)
# ----------------------------------------------------------------------------
def _cargar_env_local() -> None:
    """Carga variables desde .env en /backend o en la raíz del repositorio."""
    rutas_candidatas = [_BACKEND_DIR / ".env", _BACKEND_DIR.parent / ".env"]
    try:
        from dotenv import load_dotenv  # type: ignore

        for ruta in rutas_candidatas:
            if ruta.is_file():
                load_dotenv(dotenv_path=ruta, override=False)
        return
    except ImportError:
        pass

    for ruta in rutas_candidatas:
        if not ruta.is_file():
            continue
        for linea in ruta.read_text(encoding="utf-8").splitlines():
            limpia = linea.strip()
            if not limpia or limpia.startswith("#") or "=" not in limpia:
                continue
            clave, valor = limpia.split("=", 1)
            clave, valor = clave.strip(), valor.strip().strip("'").strip('"')
            if clave and clave not in os.environ:
                os.environ[clave] = valor


_cargar_env_local()


def _resolver_conninfo_postgres() -> str:
    """DATABASE_URL tiene prioridad; si no existe se arma con POSTGRES_* del .env."""
    url = os.getenv("DATABASE_URL")
    if url:
        return url
    return make_conninfo(
        host=os.getenv("POSTGRES_HOST", "127.0.0.1"),
        port=os.getenv("POSTGRES_PORT", "5432"),
        dbname=os.getenv("POSTGRES_DB", "sia_cucei_db"),
        user=os.getenv("POSTGRES_USER", "postgres"),
        password=os.getenv("POSTGRES_PASSWORD", ""),
    )


def obtener_conexion_pg() -> Iterator[psycopg.Connection]:
    """Dependencia FastAPI: una conexión por petición; se cierra al terminar.

    Las escrituras hacen commit explícito; si algo falla se hace rollback, de modo
    que una operación rechazada por un trigger nunca deja datos a medias.
    """
    try:
        conn = psycopg.connect(_resolver_conninfo_postgres(), row_factory=dict_row, connect_timeout=5)
    except psycopg.Error as exc:
        raise traducir_error_pg(exc) from exc
    try:
        yield conn
    finally:
        conn.close()


def _rollback_seguro(conn: psycopg.Connection) -> None:
    try:
        conn.rollback()
    except psycopg.Error:
        pass


def _consultar(conn: psycopg.Connection, consulta: Any, params: Any = None) -> List[Dict[str, Any]]:
    try:
        return conn.execute(consulta, params).fetchall()
    except psycopg.Error as exc:
        _rollback_seguro(conn)
        raise traducir_error_pg(exc) from exc


def _escribir(
    conn: psycopg.Connection,
    consulta: Any,
    params: Any = None,
    operacion: Optional[str] = None,
) -> Optional[Dict[str, Any]]:
    """Ejecuta INSERT/UPDATE/DELETE ... RETURNING, hace commit y traduce errores."""
    try:
        fila = conn.execute(consulta, params).fetchone()
        conn.commit()
        return fila
    except psycopg.Error as exc:
        _rollback_seguro(conn)
        raise traducir_error_pg(exc, operacion) from exc


# ----------------------------------------------------------------------------
# 3. Integración de Autenticación JWT (enlaza con app/core/security.py o fallback HS256)
# ----------------------------------------------------------------------------
_bearer_fallback = HTTPBearer(auto_error=False)


def _no_autorizado(detalle: str) -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail=detalle,
        headers={"WWW-Authenticate": "Bearer"},
    )


def _verificar_jwt_hs256_fallback(
    credenciales: Optional[HTTPAuthorizationCredentials] = Depends(_bearer_fallback),
) -> Dict[str, Any]:
    """Validador JWT HS256 autónomo si app/core/security.py aún no está presente."""
    if credenciales is None or not credenciales.credentials:
        raise _no_autorizado("No autenticado: se requiere token Bearer JWT.")

    partes = credenciales.credentials.split(".")
    if len(partes) != 3:
        raise _no_autorizado("Formato de token JWT inválido.")

    header_b64, payload_b64, firma_b64 = partes
    secret = os.getenv("JWT_SECRET_KEY", "")
    if not secret:
        raise _no_autorizado("JWT_SECRET_KEY no está configurada en el servidor.")

    firma = hmac.new(secret.encode("utf-8"), f"{header_b64}.{payload_b64}".encode("utf-8"), hashlib.sha256).digest()
    if not hmac.compare_digest(base64.urlsafe_b64encode(firma).rstrip(b"=").decode("ascii"), firma_b64):
        raise _no_autorizado("Firma de token JWT inválida o no autorizada.")

    try:
        relleno = "=" * (-len(payload_b64) % 4)
        payload = json.loads(base64.urlsafe_b64decode(payload_b64 + relleno).decode("utf-8"))
    except Exception as exc:
        raise _no_autorizado("No fue posible decodificar el contenido del token JWT.") from exc

    exp = payload.get("exp")
    if isinstance(exp, (int, float)) and time.time() > float(exp):
        raise _no_autorizado("El token JWT ha expirado. Inicie sesión nuevamente.")
    return payload


def _resolver_dependencia_auth() -> Callable[..., Any]:
    """Conecta automáticamente con la dependencia de seguridad del Módulo Core/Auth."""
    nombres_posibles = ("get_current_user", "get_current_active_user", "verificar_token", "verify_token")
    try:
        from app.core import security as mod_sec  # type: ignore
    except Exception:
        ruta_security = _APP_DIR / "core" / "security.py"
        if not ruta_security.is_file():
            return _verificar_jwt_hs256_fallback
        try:
            mod_sec = _cargar_modulo_por_ruta("app_core_security", ruta_security)
        except Exception:
            return _verificar_jwt_hs256_fallback

    for nombre in nombres_posibles:
        dep = getattr(mod_sec, nombre, None)
        if callable(dep):
            return dep
    return _verificar_jwt_hs256_fallback


require_auth = _resolver_dependencia_auth()

# Control de acceso por rol (tipo SIIAU): el padrón, las inscripciones y las becas
# solo los administra el personal escolar; el alumno consulta únicamente lo suyo.
from app.core.permisos import ROLES_CONTROL_ESCOLAR, ROLES_EXPEDIENTE, requerir_roles  # noqa: E402

solo_control_escolar = requerir_roles(ROLES_CONTROL_ESCOLAR, require_auth)
solo_estudiante = requerir_roles(ROLES_EXPEDIENTE, require_auth)

router = APIRouter(
    prefix="/api/sql",
    tags=["Módulos 4 y 5 - PostgreSQL (Estudiantes e Inscripciones)"],
)


# ----------------------------------------------------------------------------
# 4. Constructores SQL seguros (identificadores de la lista blanca del schema)
# ----------------------------------------------------------------------------
def _sql_insert(tabla: str, campos: Dict[str, Any]) -> sql.Composed:
    return sql.SQL("INSERT INTO {} ({}) VALUES ({}) RETURNING *").format(
        sql.Identifier(tabla),
        sql.SQL(", ").join(sql.Identifier(c) for c in campos),
        sql.SQL(", ").join(sql.Placeholder(c) for c in campos),
    )


def _sql_update(tabla: str, campos: Dict[str, Any], llaves: Dict[str, Any]) -> sql.Composed:
    return sql.SQL("UPDATE {} SET {} WHERE {} RETURNING *").format(
        sql.Identifier(tabla),
        sql.SQL(", ").join(
            sql.SQL("{} = {}").format(sql.Identifier(c), sql.Placeholder(c)) for c in campos
        ),
        _sql_condicion_llaves(llaves),
    )


def _sql_condicion_llaves(llaves: Dict[str, Any]) -> sql.Composed:
    return sql.SQL(" AND ").join(
        sql.SQL("{} = {}").format(sql.Identifier(c), sql.Placeholder("llave_" + c)) for c in llaves
    )


def _params_llaves(llaves: Dict[str, Any]) -> Dict[str, Any]:
    return {"llave_" + c: v for c, v in llaves.items()}


def _sql_where(condiciones: List[sql.Composable]) -> sql.Composable:
    if not condiciones:
        return sql.SQL("")
    return sql.SQL(" WHERE ") + sql.SQL(" AND ").join(condiciones)


def _exigir_cambios(cambios: Dict[str, Any]) -> None:
    if not cambios:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No se enviaron campos para actualizar en la petición.",
        )


# ----------------------------------------------------------------------------
# 5. Diagnóstico de conexión y triggers
# ----------------------------------------------------------------------------
@router.get("/health", summary="Verificar conexión en vivo con PostgreSQL (sia_cucei_db) y sus triggers")
def postgres_healthcheck(conn: psycopg.Connection = Depends(obtener_conexion_pg)) -> Dict[str, Any]:
    base = _consultar(conn, "SELECT current_database() AS database")[0]["database"]
    triggers = _consultar(
        conn,
        "SELECT tgname FROM pg_trigger WHERE NOT tgisinternal AND tgname LIKE 'trg\\_%' ORDER BY tgname",
    )
    return {
        "status": "ok",
        "motor": "PostgreSQL",
        "database": base,
        "triggers_presentes": [t["tgname"] for t in triggers],
    }


# ----------------------------------------------------------------------------
# 6. CRUD de estudiantes (Módulo 4)
# ----------------------------------------------------------------------------
def _buscar_estudiante(conn: psycopg.Connection, id_estudiante: int) -> Dict[str, Any]:
    filas = _consultar(conn, "SELECT * FROM estudiantes WHERE id_estudiante = %s", (id_estudiante,))
    if not filas:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"No se encontró el estudiante con id_estudiante {id_estudiante}.",
        )
    return filas[0]


@router.get(
    "/estudiantes",
    response_model=List[EstudianteResponse],
    summary="Listar estudiantes con búsqueda, filtros y paginación",
)
def listar_estudiantes(
    search: Optional[str] = Query(default=None, description="Búsqueda parcial por matrícula, nombre o apellido"),
    estatus_escolar: Optional[EstatusEscolarEnum] = Query(default=None),
    id_programa: Optional[int] = Query(default=None, ge=1),
    id_cohorte: Optional[int] = Query(default=None, ge=1),
    skip: int = Query(default=0, ge=0, description="Registros a omitir (paginación)"),
    limit: int = Query(default=100, ge=1, le=500, description="Máximo de registros"),
    conn: psycopg.Connection = Depends(obtener_conexion_pg),
    _usuario: Any = Depends(solo_control_escolar),
) -> List[Dict[str, Any]]:
    condiciones: List[sql.Composable] = []
    params: Dict[str, Any] = {"skip": skip, "limit": limit}

    if search and search.strip():
        condiciones.append(
            sql.SQL(
                "(matricula ILIKE %(patron)s OR nombre ILIKE %(patron)s OR apellido ILIKE %(patron)s "
                "OR (nombre || ' ' || apellido) ILIKE %(patron)s)"
            )
        )
        params["patron"] = f"%{search.strip()}%"
    if estatus_escolar is not None:
        condiciones.append(sql.SQL("estatus_escolar = %(estatus_escolar)s"))
        params["estatus_escolar"] = estatus_escolar.value
    if id_programa is not None:
        condiciones.append(sql.SQL("id_programa = %(id_programa)s"))
        params["id_programa"] = id_programa
    if id_cohorte is not None:
        condiciones.append(sql.SQL("id_cohorte = %(id_cohorte)s"))
        params["id_cohorte"] = id_cohorte

    consulta = (
        sql.SQL("SELECT * FROM estudiantes")
        + _sql_where(condiciones)
        + sql.SQL(" ORDER BY id_estudiante OFFSET %(skip)s LIMIT %(limit)s")
    )
    return _consultar(conn, consulta, params)


@router.get(
    "/estudiantes/{id_estudiante}",
    response_model=EstudianteResponse,
    summary="Consultar un estudiante por id_estudiante",
)
def obtener_estudiante(
    id_estudiante: int = PathParam(..., ge=1),
    conn: psycopg.Connection = Depends(obtener_conexion_pg),
    _usuario: Any = Depends(solo_control_escolar),
) -> Dict[str, Any]:
    return _buscar_estudiante(conn, id_estudiante)


@router.post(
    "/estudiantes",
    response_model=EstudianteResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Registrar un nuevo estudiante",
)
def crear_estudiante(
    payload: EstudianteCreate,
    conn: psycopg.Connection = Depends(obtener_conexion_pg),
    _usuario: Any = Depends(solo_control_escolar),
) -> Dict[str, Any]:
    campos = payload.campos_insercion()
    return _escribir(conn, _sql_insert("estudiantes", campos), campos)


def _actualizar_estudiante(id_estudiante: int, payload: Any, conn: psycopg.Connection) -> Dict[str, Any]:
    cambios = payload.campos_enviados()
    _exigir_cambios(cambios)
    llaves = {"id_estudiante": id_estudiante}
    fila = _escribir(conn, _sql_update("estudiantes", cambios, llaves), {**cambios, **_params_llaves(llaves)})
    if fila is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"No se encontró el estudiante con id_estudiante {id_estudiante}.",
        )
    return fila


@router.put(
    "/estudiantes/{id_estudiante}",
    response_model=EstudianteResponse,
    summary="Actualizar un estudiante existente (PUT)",
)
def actualizar_estudiante_put(
    payload: EstudianteUpdate,
    id_estudiante: int = PathParam(..., ge=1),
    conn: psycopg.Connection = Depends(obtener_conexion_pg),
    _usuario: Any = Depends(solo_control_escolar),
) -> Dict[str, Any]:
    return _actualizar_estudiante(id_estudiante, payload, conn)


@router.patch(
    "/estudiantes/{id_estudiante}",
    response_model=EstudianteResponse,
    summary="Actualizar parcialmente un estudiante (PATCH)",
)
def actualizar_estudiante_patch(
    payload: EstudianteUpdate,
    id_estudiante: int = PathParam(..., ge=1),
    conn: psycopg.Connection = Depends(obtener_conexion_pg),
    _usuario: Any = Depends(solo_control_escolar),
) -> Dict[str, Any]:
    return _actualizar_estudiante(id_estudiante, payload, conn)


@router.delete(
    "/estudiantes/{id_estudiante}",
    response_model=EliminarEstudianteResponse,
    summary="Eliminar un estudiante (expediente, becas e inscripciones se eliminan en CASCADE)",
)
def eliminar_estudiante(
    id_estudiante: int = PathParam(..., ge=1),
    conn: psycopg.Connection = Depends(obtener_conexion_pg),
    _usuario: Any = Depends(solo_control_escolar),
) -> Dict[str, Any]:
    fila = _escribir(
        conn,
        "DELETE FROM estudiantes WHERE id_estudiante = %s RETURNING id_estudiante, matricula",
        (id_estudiante,),
        operacion=OPERACION_ELIMINAR,
    )
    if fila is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"No se encontró el estudiante con id_estudiante {id_estudiante}.",
        )
    return {
        "mensaje": f"Estudiante '{fila['matricula']}' eliminado correctamente de PostgreSQL.",
        "id_eliminado": fila["id_estudiante"],
        "matricula": fila["matricula"],
    }


# ----------------------------------------------------------------------------
# 7. CRUD de inscripciones_materias (Módulo 5) - protegido por trg_validar_inscripcion_grupo
# ----------------------------------------------------------------------------
def _no_encontrada(id_estudiante: int, id_grupo: int) -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_404_NOT_FOUND,
        detail=f"No existe la inscripción del estudiante {id_estudiante} en el grupo {id_grupo}.",
    )


@router.get(
    "/inscripciones",
    response_model=List[InscripcionResponse],
    summary="Listar inscripciones a materias con filtros y paginación",
)
def listar_inscripciones(
    id_estudiante: Optional[int] = Query(default=None, ge=1),
    id_grupo: Optional[int] = Query(default=None, ge=1),
    estatus: Optional[EstatusInscripcionEnum] = Query(default=None),
    skip: int = Query(default=0, ge=0),
    limit: int = Query(default=100, ge=1, le=500),
    conn: psycopg.Connection = Depends(obtener_conexion_pg),
    _usuario: Any = Depends(solo_control_escolar),
) -> List[Dict[str, Any]]:
    condiciones: List[sql.Composable] = []
    params: Dict[str, Any] = {"skip": skip, "limit": limit}

    if id_estudiante is not None:
        condiciones.append(sql.SQL("id_estudiante = %(id_estudiante)s"))
        params["id_estudiante"] = id_estudiante
    if id_grupo is not None:
        condiciones.append(sql.SQL("id_grupo = %(id_grupo)s"))
        params["id_grupo"] = id_grupo
    if estatus is not None:
        condiciones.append(sql.SQL("estatus = %(estatus)s"))
        params["estatus"] = estatus.value

    consulta = (
        sql.SQL("SELECT * FROM inscripciones_materias")
        + _sql_where(condiciones)
        + sql.SQL(" ORDER BY id_grupo, id_estudiante OFFSET %(skip)s LIMIT %(limit)s")
    )
    return _consultar(conn, consulta, params)


@router.get(
    "/inscripciones/{id_estudiante}/{id_grupo}",
    response_model=InscripcionResponse,
    summary="Consultar una inscripción por su llave compuesta",
)
def obtener_inscripcion(
    id_estudiante: int = PathParam(..., ge=1),
    id_grupo: int = PathParam(..., ge=1),
    conn: psycopg.Connection = Depends(obtener_conexion_pg),
    _usuario: Any = Depends(solo_control_escolar),
) -> Dict[str, Any]:
    filas = _consultar(
        conn,
        "SELECT * FROM inscripciones_materias WHERE id_estudiante = %s AND id_grupo = %s",
        (id_estudiante, id_grupo),
    )
    if not filas:
        raise _no_encontrada(id_estudiante, id_grupo)
    return filas[0]


@router.post(
    "/inscripciones",
    response_model=InscripcionResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Inscribir a un estudiante en un grupo (valida estatus y cupo vía trigger)",
    responses={400: {"description": "Rechazado por trg_validar_inscripcion_grupo u otra regla de integridad"}},
)
def crear_inscripcion(
    payload: InscripcionCreate,
    conn: psycopg.Connection = Depends(obtener_conexion_pg),
    _usuario: Any = Depends(solo_control_escolar),
) -> Dict[str, Any]:
    campos = payload.campos_insercion()
    return _escribir(conn, _sql_insert("inscripciones_materias", campos), campos)


def _actualizar_inscripcion(
    id_estudiante: int, id_grupo: int, payload: Any, conn: psycopg.Connection
) -> Dict[str, Any]:
    cambios = payload.campos_enviados()
    _exigir_cambios(cambios)
    llaves = {"id_estudiante": id_estudiante, "id_grupo": id_grupo}
    fila = _escribir(
        conn,
        _sql_update("inscripciones_materias", cambios, llaves),
        {**cambios, **_params_llaves(llaves)},
    )
    if fila is None:
        raise _no_encontrada(id_estudiante, id_grupo)
    return fila


@router.put(
    "/inscripciones/{id_estudiante}/{id_grupo}",
    response_model=InscripcionResponse,
    summary="Actualizar una inscripción (PUT)",
)
def actualizar_inscripcion_put(
    payload: InscripcionUpdate,
    id_estudiante: int = PathParam(..., ge=1),
    id_grupo: int = PathParam(..., ge=1),
    conn: psycopg.Connection = Depends(obtener_conexion_pg),
    _usuario: Any = Depends(solo_control_escolar),
) -> Dict[str, Any]:
    return _actualizar_inscripcion(id_estudiante, id_grupo, payload, conn)


@router.patch(
    "/inscripciones/{id_estudiante}/{id_grupo}",
    response_model=InscripcionResponse,
    summary="Actualizar parcialmente una inscripción (PATCH), p. ej. registrar baja voluntaria",
)
def actualizar_inscripcion_patch(
    payload: InscripcionUpdate,
    id_estudiante: int = PathParam(..., ge=1),
    id_grupo: int = PathParam(..., ge=1),
    conn: psycopg.Connection = Depends(obtener_conexion_pg),
    _usuario: Any = Depends(solo_control_escolar),
) -> Dict[str, Any]:
    return _actualizar_inscripcion(id_estudiante, id_grupo, payload, conn)


@router.delete(
    "/inscripciones/{id_estudiante}/{id_grupo}",
    response_model=EliminarInscripcionResponse,
    summary="Eliminar una inscripción",
)
def eliminar_inscripcion(
    id_estudiante: int = PathParam(..., ge=1),
    id_grupo: int = PathParam(..., ge=1),
    conn: psycopg.Connection = Depends(obtener_conexion_pg),
    _usuario: Any = Depends(solo_control_escolar),
) -> Dict[str, Any]:
    fila = _escribir(
        conn,
        "DELETE FROM inscripciones_materias WHERE id_estudiante = %s AND id_grupo = %s "
        "RETURNING id_estudiante, id_grupo",
        (id_estudiante, id_grupo),
        operacion=OPERACION_ELIMINAR,
    )
    if fila is None:
        raise _no_encontrada(id_estudiante, id_grupo)
    return {
        "mensaje": f"Inscripción del estudiante {id_estudiante} en el grupo {id_grupo} eliminada correctamente.",
        "id_estudiante": fila["id_estudiante"],
        "id_grupo": fila["id_grupo"],
    }


# ============================================================================
# 7. ENDPOINTS DE BECAS (MÓDULO 4) Y TRIGGER 2 (trg_validar_otorgamiento_beca)
# ============================================================================
@router.get(
    "/becas",
    response_model=List[BecaResponse],
    summary="Listar becas asignadas",
)
def listar_becas(
    id_estudiante: Optional[int] = Query(default=None, ge=1),
    nombre_beca: Optional[str] = Query(default=None),
    skip: int = Query(default=0, ge=0),
    limit: int = Query(default=100, ge=1, le=500),
    conn: psycopg.Connection = Depends(obtener_conexion_pg),
    _usuario: Any = Depends(solo_control_escolar),
) -> List[Dict[str, Any]]:
    condiciones: List[sql.Composable] = []
    params: Dict[str, Any] = {"skip": skip, "limit": limit}

    if id_estudiante is not None:
        condiciones.append(sql.SQL("id_estudiante = %(id_estudiante)s"))
        params["id_estudiante"] = id_estudiante
    if nombre_beca is not None:
        condiciones.append(sql.SQL("nombre_beca ILIKE %(nombre_beca)s"))
        params["nombre_beca"] = f"%{nombre_beca.strip()}%"

    consulta = (
        sql.SQL("SELECT * FROM becas_asignadas")
        + _sql_where(condiciones)
        + sql.SQL(" ORDER BY id_beca DESC OFFSET %(skip)s LIMIT %(limit)s")
    )
    return _consultar(conn, consulta, params)


@router.get(
    "/becas/candidatos-trigger",
    summary="Obtener estudiantes de ejemplo para probar trg_validar_otorgamiento_beca en vivo",
)
def obtener_candidatos_trigger_beca(
    conn: psycopg.Connection = Depends(obtener_conexion_pg),
    _usuario: Any = Depends(solo_control_escolar),
) -> Dict[str, Any]:
    promedio_bajo = _consultar(
        conn,
        """
        SELECT e.id_estudiante, e.matricula, e.nombre, e.apellido, e.estatus_escolar,
               COALESCE(x.promedio, 0.00)::FLOAT AS promedio
        FROM estudiantes e
        LEFT JOIN expedientes_academicos x ON e.id_estudiante = x.id_estudiante
        WHERE e.estatus_escolar = 'activo' AND COALESCE(x.promedio, 0.00) < 8.50
        ORDER BY COALESCE(x.promedio, 0.00) ASC
        LIMIT 1
        """,
    )
    no_activo = _consultar(
        conn,
        """
        SELECT e.id_estudiante, e.matricula, e.nombre, e.apellido, e.estatus_escolar,
               COALESCE(x.promedio, 0.00)::FLOAT AS promedio
        FROM estudiantes e
        LEFT JOIN expedientes_academicos x ON e.id_estudiante = x.id_estudiante
        WHERE e.estatus_escolar <> 'activo'
        ORDER BY e.id_estudiante ASC
        LIMIT 1
        """,
    )
    return {
        "activo_promedio_bajo": promedio_bajo[0] if promedio_bajo else None,
        "no_activo": no_activo[0] if no_activo else None,
    }


@router.post(
    "/becas",
    response_model=BecaResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Asignar una beca a un estudiante (detona trg_validar_otorgamiento_beca / P0002)",
    responses={400: {"description": "Rechazado por trg_validar_otorgamiento_beca u otra regla de integridad"}},
)
def crear_beca(
    payload: BecaCreate,
    conn: psycopg.Connection = Depends(obtener_conexion_pg),
    _usuario: Any = Depends(solo_control_escolar),
) -> Dict[str, Any]:
    campos = payload.campos_insercion()
    return _escribir(conn, _sql_insert("becas_asignadas", campos), campos)


@router.delete(
    "/becas/{id_beca}",
    response_model=EliminarBecaResponse,
    summary="Eliminar una beca asignada por su ID",
)
def eliminar_beca(
    id_beca: int = PathParam(..., ge=1),
    conn: psycopg.Connection = Depends(obtener_conexion_pg),
    _usuario: Any = Depends(solo_control_escolar),
) -> Dict[str, Any]:
    fila = _escribir(
        conn,
        "DELETE FROM becas_asignadas WHERE id_beca = %s RETURNING id_beca",
        (id_beca,),
        operacion=OPERACION_ELIMINAR,
    )
    if fila is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"No se encontró la beca con ID {id_beca}.",
        )
    return {
        "mensaje": f"Beca ID {id_beca} eliminada correctamente.",
        "id_beca": fila["id_beca"],
    }


# ============================================================================
# 8. PORTAL DEL ALUMNO: "MI EXPEDIENTE" (solo lectura, solo sus propios datos)
#    El alumno se identifica por el id_usuario firmado en su JWT, nunca por un
#    parámetro de la URL, así que no puede consultar el expediente de otro.
# ============================================================================
@router.get(
    "/mi-expediente",
    summary="Expediente del alumno autenticado: datos, materias inscritas y becas",
)
def consultar_mi_expediente(
    conn: psycopg.Connection = Depends(obtener_conexion_pg),
    usuario: Dict[str, Any] = Depends(solo_estudiante),
) -> Dict[str, Any]:
    alumno = _consultar(
        conn,
        """
        SELECT e.id_estudiante, e.matricula, e.nombre, e.apellido, e.estatus_escolar,
               p.nombre AS programa, p.nivel, c.nombre_cohorte,
               x.creditos_cursados, x.promedio::FLOAT AS promedio
          FROM estudiantes e
          JOIN programas_academicos p ON p.id_programa = e.id_programa
          JOIN cohortes c ON c.id_cohorte = e.id_cohorte
          LEFT JOIN expedientes_academicos x ON x.id_estudiante = e.id_estudiante
         WHERE e.id_usuario = %s
        """,
        (usuario.get("id_usuario"),),
    )
    if not alumno:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Tu cuenta no está vinculada a un registro de alumno. Acude a Control Escolar.",
        )
    id_estudiante = alumno[0]["id_estudiante"]

    materias = _consultar(
        conn,
        """
        SELECT i.id_grupo, i.fecha_inscripcion, i.estatus,
               m.clave_materia, m.nombre AS materia, m.creditos,
               g.clave_grupo, g.aula, ce.nombre_ciclo AS ciclo,
               (SELECT ROUND(SUM(ca.calificacion * es.porcentaje / 100), 2)::FLOAT
                  FROM calificaciones_evaluacion ca
                  JOIN esquemas_evaluacion es ON es.id_esquema = ca.id_esquema
                 WHERE ca.id_estudiante = i.id_estudiante AND ca.id_grupo = i.id_grupo) AS calificacion
          FROM inscripciones_materias i
          JOIN grupos_clase g ON g.id_grupo = i.id_grupo
          JOIN materias m ON m.id_materia = g.id_materia
          JOIN ciclos_escolares ce ON ce.id_ciclo = g.id_ciclo
         WHERE i.id_estudiante = %s
         ORDER BY ce.fecha_inicio DESC, m.nombre
        """,
        (id_estudiante,),
    )
    becas = _consultar(
        conn,
        "SELECT id_beca, nombre_beca, porcentaje, fecha_inicio, fecha_fin "
        "FROM becas_asignadas WHERE id_estudiante = %s ORDER BY fecha_inicio DESC",
        (id_estudiante,),
    )
    return {"estudiante": alumno[0], "materias": materias, "becas": becas}
