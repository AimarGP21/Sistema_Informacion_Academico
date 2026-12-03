# ============================================================================
# SISTEMA DE INFORMACIÓN ACADÉMICA (SIA) - CUCEI / UDG
# MÓDULO 7 (NOSQL): ROUTER FASTAPI - CRUD PROYECTOS ($jsonSchema) Y KPIS
# Archivo: backend/app/routers/mongo_crud.router.py
# ============================================================================
# Integración en backend/app/main.py:
#   import importlib.util, sys
#   from pathlib import Path
#   _spec = importlib.util.spec_from_file_location(
#       "mongo_crud_router", Path(__file__).parent / "routers" / "mongo_crud.router.py"
#   )
#   _mod = importlib.util.module_from_spec(_spec)
#   sys.modules[_spec.name] = _mod
#   _spec.loader.exec_module(_mod)
#   app.include_router(_mod.router)  # Expone rutas bajo /api/mongo/...
# ============================================================================

import base64
import hashlib
import hmac
import importlib.util
import json
import os
import re
import sys
import time
from datetime import datetime
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional

from bson import Decimal128, ObjectId
from bson.errors import InvalidId
from fastapi import APIRouter, Body, Depends, HTTPException, Query, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pymongo import ReturnDocument
from pymongo.database import Database
from pymongo.errors import DuplicateKeyError, OperationFailure, PyMongoError, WriteError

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
    from app.core.database_mongo import (
        COLLECTION_ARTICULOS,
        COLLECTION_PROPIEDAD,
        COLLECTION_PROYECTOS,
        VIEW_KPI_FINANCIAMIENTO,
        VIEW_KPI_PRODUCCION_CUARTIL,
        check_mongo_health,
        get_mongo_db,
    )
except ImportError:
    _db_mongo_mod = _cargar_modulo_por_ruta(
        "app_core_database_mongo", _APP_DIR / "core" / "database_mongo.py"
    )
    COLLECTION_ARTICULOS = _db_mongo_mod.COLLECTION_ARTICULOS
    COLLECTION_PROPIEDAD = _db_mongo_mod.COLLECTION_PROPIEDAD
    COLLECTION_PROYECTOS = _db_mongo_mod.COLLECTION_PROYECTOS
    VIEW_KPI_FINANCIAMIENTO = _db_mongo_mod.VIEW_KPI_FINANCIAMIENTO
    VIEW_KPI_PRODUCCION_CUARTIL = _db_mongo_mod.VIEW_KPI_PRODUCCION_CUARTIL
    check_mongo_health = _db_mongo_mod.check_mongo_health
    get_mongo_db = _db_mongo_mod.get_mongo_db

_schemas_mod = _cargar_modulo_por_ruta(
    "app_schemas_mongo_crud_schema", _APP_DIR / "schemas" / "mongo_crud.schema.py"
)

OrigenFinanciamientoEnum = _schemas_mod.OrigenFinanciamientoEnum
EstatusProyectoEnum = _schemas_mod.EstatusProyectoEnum
ProyectoInvestigacionCreate = _schemas_mod.ProyectoInvestigacionCreate
ProyectoInvestigacionUpdate = _schemas_mod.ProyectoInvestigacionUpdate
ProyectoInvestigacionResponse = _schemas_mod.ProyectoInvestigacionResponse
EliminarProyectoResponse = _schemas_mod.EliminarProyectoResponse
KpiFinanciamientoItem = _schemas_mod.KpiFinanciamientoItem
KpiProduccionCuartilItem = _schemas_mod.KpiProduccionCuartilItem
KpiTopDepartamentoItem = _schemas_mod.KpiTopDepartamentoItem
KpiPropiedadIntelectualItem = _schemas_mod.KpiPropiedadIntelectualItem
KpiDashboardMongoResponse = _schemas_mod.KpiDashboardMongoResponse
convertir_a_datetime_utc = _schemas_mod.convertir_a_datetime_utc


# ----------------------------------------------------------------------------
# 2. Integración de Autenticación JWT (enlaza con app/core/security.py o fallback HS256)
# ----------------------------------------------------------------------------
_bearer_fallback = HTTPBearer(auto_error=False)


def _verificar_jwt_hs256_fallback(
    credenciales: Optional[HTTPAuthorizationCredentials] = Depends(_bearer_fallback),
) -> Dict[str, Any]:
    """Validador JWT HS256 autónomo si app/core/security.py aún no está presente."""
    if credenciales is None or not credenciales.credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="No autenticado: se requiere token Bearer JWT.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    token = credenciales.credentials
    secret = os.getenv(
        "JWT_SECRET_KEY",
        "sia_udg_cucei_super_secret_jwt_key_2026_cambiar_en_produccion",
    )

    partes = token.split(".")
    if len(partes) != 3:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Formato de token JWT inválido.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    header_b64, payload_b64, firma_b64 = partes
    mensaje = f"{header_b64}.{payload_b64}".encode("utf-8")
    firma_esperada = hmac.new(
        secret.encode("utf-8"), mensaje, hashlib.sha256
    ).digest()
    firma_esperada_b64 = base64.urlsafe_b64encode(firma_esperada).rstrip(b"=").decode("ascii")

    if not hmac.compare_digest(firma_esperada_b64, firma_b64):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Firma de token JWT inválida o no autorizada.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    try:
        padding = "=" * (-len(payload_b64) % 4)
        payload = json.loads(
            base64.urlsafe_b64decode(payload_b64 + padding).decode("utf-8")
        )
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="No fue posible decodificar el contenido del token JWT.",
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc

    exp = payload.get("exp")
    if isinstance(exp, (int, float)) and time.time() > float(exp):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="El token JWT ha expirado. Inicie sesión nuevamente.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    return payload


def _resolver_dependencia_auth() -> Callable[..., Any]:
    """Conecta automáticamente con la dependencia de seguridad del Módulo Core/Auth."""
    nombres_posibles = (
        "get_current_user",
        "get_current_active_user",
        "verificar_token",
        "verify_token",
    )
    ruta_security = _APP_DIR / "core" / "security.py"

    try:
        from app.core import security as mod_sec  # type: ignore

        for nombre in nombres_posibles:
            dep = getattr(mod_sec, nombre, None)
            if callable(dep):
                return dep
    except Exception:
        if ruta_security.is_file():
            try:
                mod_sec = _cargar_modulo_por_ruta("app_core_security", ruta_security)
                for nombre in nombres_posibles:
                    dep = getattr(mod_sec, nombre, None)
                    if callable(dep):
                        return dep
            except Exception:
                pass

    return _verificar_jwt_hs256_fallback


require_auth = _resolver_dependencia_auth()

# Control de acceso por rol: proyectos, métricas y validador solo para
# profesores investigadores, coordinadores y administradores.
from app.core.permisos import ROLES_CONSULTA_ARTICULOS, ROLES_INVESTIGACION, requerir_roles  # noqa: E402

solo_investigacion = requerir_roles(ROLES_INVESTIGACION, require_auth)
consulta_articulos = requerir_roles(ROLES_CONSULTA_ARTICULOS, require_auth)

router = APIRouter(
    prefix="/api/mongo",
    tags=["Módulo 7 - MongoDB (Investigación y KPIs)"],
)


# ----------------------------------------------------------------------------
# 3. Utilidades de Serialización BSON y Manejo de Errores ($jsonSchema / Índices)
# ----------------------------------------------------------------------------
def _a_float(valor: Any, default: float = 0.0) -> float:
    if valor is None:
        return default
    if isinstance(valor, Decimal128):
        return float(valor.to_decimal())
    return float(valor)


def _serializar_proyecto(doc: Dict[str, Any]) -> Dict[str, Any]:
    oid_str = str(doc.get("_id", ""))
    fecha_inicio = convertir_a_datetime_utc(doc.get("fecha_inicio"))
    fecha_fin = convertir_a_datetime_utc(doc.get("fecha_fin"))

    return {
        "_id": oid_str,
        "id": oid_str,
        "codigo_proyecto": str(doc.get("codigo_proyecto", "")),
        "titulo_proyecto": str(doc.get("titulo_proyecto", "")),
        "resumen_ejecutivo": doc.get("resumen_ejecutivo"),
        "origen_financiamiento": str(doc.get("origen_financiamiento", "")),
        "monto_financiado": round(_a_float(doc.get("monto_financiado", 0.0)), 2),
        "estatus": str(doc.get("estatus", "")),
        "fecha_inicio": fecha_inicio,
        "fecha_fin": fecha_fin,
        "id_profesor_resp_sql": int(doc.get("id_profesor_resp_sql", 1)),
        "id_departamento_sql": int(doc.get("id_departamento_sql", 1)),
    }


def _construir_filtro_identificador(proyecto_id: str) -> Dict[str, Any]:
    """Permite localizar proyectos tanto por ObjectId (_id) como por codigo_proyecto."""
    limpio = proyecto_id.strip()
    if len(limpio) == 24:
        try:
            return {"_id": ObjectId(limpio)}
        except InvalidId:
            pass
    return {"codigo_proyecto": limpio}


def _extraer_campos_violados_jsonschema(detalles: Dict[str, Any]) -> str:
    """Extrae de errInfo (MongoDB 7+) los campos específicos rechazados por $jsonSchema."""
    try:
        err_info = detalles.get("errInfo", {}).get("details", {})
        reglas = err_info.get("schemaRulesNotSatisfied", [])
        mensajes: List[str] = []

        for regla in reglas:
            operador = regla.get("operatorName")
            if operador == "required":
                faltantes = regla.get("missingProperties", [])
                if faltantes:
                    mensajes.append(f"campos obligatorios faltantes: {', '.join(faltantes)}")
            elif operador == "properties":
                for prop in regla.get("propertiesNotSatisfied", []):
                    nombre_prop = prop.get("propertyName", "desconocido")
                    descripcion = prop.get("description", "valor inválido")
                    mensajes.append(f"{nombre_prop} ({descripcion})")
            elif operador:
                mensajes.append(f"regla '{operador}' incumplida")

        return "; ".join(mensajes)
    except Exception:
        return ""


def _elevar_http_por_error_mongo(exc: Exception) -> None:
    """Traduce excepciones de PyMongo ($jsonSchema 121 / UNIQUE 11000) a HTTPException claras."""
    if isinstance(exc, DuplicateKeyError):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                "OPERACIÓN RECHAZADA [uq_proyectos_codigo_proyecto]: "
                "Ya existe un proyecto de investigación registrado con ese 'codigo_proyecto'."
            ),
        ) from exc

    if isinstance(exc, WriteError):
        if exc.code == 121:
            resumen = _extraer_campos_violados_jsonschema(exc.details or {})
            sufijo = f" Detalle: {resumen}." if resumen else f" Detalle motor: {exc.errmsg}"
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=(
                    "OPERACIÓN RECHAZADA [$jsonSchema MongoDB - Código 121]: "
                    f"El documento incumple el esquema estricto de 'proyectos_investigacion'.{sufijo}"
                ),
            ) from exc

        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Error de escritura en MongoDB (código {exc.code}): {exc.errmsg}",
        ) from exc

    if isinstance(exc, PyMongoError):
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"Error de comunicación con MongoDB (cucei_investigacion_db): {exc}",
        ) from exc

    raise exc


# ----------------------------------------------------------------------------
# 4. Pipelines de Respaldo y Agregaciones Analíticas (Modulo_7_MongoDB.js)
# ----------------------------------------------------------------------------
_PIPELINE_KPI_FINANCIAMIENTO: List[Dict[str, Any]] = [
    {
        "$group": {
            "_id": {
                "origen_financiamiento": "$origen_financiamiento",
                "estatus": "$estatus",
            },
            "total_proyectos": {"$sum": 1},
            "monto_total_financiado": {"$sum": "$monto_financiado"},
            "promedio_presupuesto": {"$avg": "$monto_financiado"},
            "monto_minimo": {"$min": "$monto_financiado"},
            "monto_maximo": {"$max": "$monto_financiado"},
        }
    },
    {
        "$project": {
            "_id": 0,
            "origen_financiamiento": "$_id.origen_financiamiento",
            "estatus": "$_id.estatus",
            "total_proyectos": 1,
            "monto_total_financiado": {"$round": ["$monto_total_financiado", 2]},
            "promedio_presupuesto": {"$round": ["$promedio_presupuesto", 2]},
            "monto_minimo": {"$round": ["$monto_minimo", 2]},
            "monto_maximo": {"$round": ["$monto_maximo", 2]},
        }
    },
    {"$sort": {"origen_financiamiento": 1, "monto_total_financiado": -1}},
]

_PIPELINE_KPI_PRODUCCION_CUARTIL: List[Dict[str, Any]] = [
    {
        "$group": {
            "_id": {
                "indexacion": "$revista.indexacion",
                "cuartil": "$cuartil",
            },
            "total_articulos": {"$sum": 1},
            "factor_impacto_promedio": {"$avg": "$factor_impacto"},
            "factor_impacto_maximo": {"$max": "$factor_impacto"},
            "articulos_con_afiliacion_udg": {
                "$sum": {"$cond": [{"$eq": ["$afiliacion_udg", True]}, 1, 0]}
            },
        }
    },
    {
        "$project": {
            "_id": 0,
            "indexacion": "$_id.indexacion",
            "cuartil": "$_id.cuartil",
            "total_articulos": 1,
            "articulos_con_afiliacion_udg": 1,
            "factor_impacto_promedio": {"$round": ["$factor_impacto_promedio", 3]},
            "factor_impacto_maximo": {"$round": ["$factor_impacto_maximo", 3]},
        }
    },
    {"$sort": {"indexacion": 1, "cuartil": 1}},
]

_PIPELINE_TOP_DEPARTAMENTOS: List[Dict[str, Any]] = [
    {
        "$match": {
            "estatus": {"$in": ["APROBADO", "EN_EJECUCION", "CONCLUIDO"]}
        }
    },
    {
        "$group": {
            "_id": "$id_departamento_sql",
            "proyectos_activos": {"$sum": 1},
            "presupuesto_acumulado": {"$sum": "$monto_financiado"},
        }
    },
    {
        "$project": {
            "_id": 0,
            "id_departamento_sql": "$_id",
            "proyectos_activos": 1,
            "presupuesto_acumulado": {"$round": ["$presupuesto_acumulado", 2]},
        }
    },
    {"$sort": {"presupuesto_acumulado": -1}},
    {"$limit": 5},
]

_PIPELINE_RESUMEN_PROPIEDAD: List[Dict[str, Any]] = [
    {
        "$group": {
            "_id": {
                "tipo_propiedad": "$tipo_propiedad",
                "estatus": "$estatus",
            },
            "total_registros": {"$sum": 1},
        }
    },
    {
        "$project": {
            "_id": 0,
            "tipo_propiedad": "$_id.tipo_propiedad",
            "estatus": "$_id.estatus",
            "total_registros": 1,
        }
    },
    {"$sort": {"tipo_propiedad": 1, "total_registros": -1}},
]


def _consultar_kpi_financiamiento(db: Database) -> List[Dict[str, Any]]:
    nombres = set(db.list_collection_names())
    if VIEW_KPI_FINANCIAMIENTO in nombres:
        cursor = db[VIEW_KPI_FINANCIAMIENTO].find({}, {"_id": 0})
    else:
        cursor = db[COLLECTION_PROYECTOS].aggregate(_PIPELINE_KPI_FINANCIAMIENTO)

    resultados: List[Dict[str, Any]] = []
    for item in cursor:
        resultados.append(
            {
                "origen_financiamiento": str(item.get("origen_financiamiento", "")),
                "estatus": str(item.get("estatus", "")),
                "total_proyectos": int(item.get("total_proyectos", 0)),
                "monto_total_financiado": _a_float(item.get("monto_total_financiado")),
                "promedio_presupuesto": _a_float(item.get("promedio_presupuesto")),
                "monto_minimo": _a_float(item.get("monto_minimo")),
                "monto_maximo": _a_float(item.get("monto_maximo")),
            }
        )
    return resultados


def _consultar_kpi_produccion_cuartil(db: Database) -> List[Dict[str, Any]]:
    nombres = set(db.list_collection_names())
    if VIEW_KPI_PRODUCCION_CUARTIL in nombres:
        cursor = db[VIEW_KPI_PRODUCCION_CUARTIL].find({}, {"_id": 0})
    else:
        cursor = db[COLLECTION_ARTICULOS].aggregate(_PIPELINE_KPI_PRODUCCION_CUARTIL)

    resultados: List[Dict[str, Any]] = []
    for item in cursor:
        fi_prom = item.get("factor_impacto_promedio")
        fi_max = item.get("factor_impacto_maximo")
        resultados.append(
            {
                "indexacion": str(item.get("indexacion", "")),
                "cuartil": item.get("cuartil"),
                "total_articulos": int(item.get("total_articulos", 0)),
                "articulos_con_afiliacion_udg": int(
                    item.get("articulos_con_afiliacion_udg", 0)
                ),
                "factor_impacto_promedio": _a_float(fi_prom) if fi_prom is not None else None,
                "factor_impacto_maximo": _a_float(fi_max) if fi_max is not None else None,
            }
        )
    return resultados


# ----------------------------------------------------------------------------
# 5. Endpoints de Diagnóstico, Catálogos y Vistas Analíticas (KPIs)
# ----------------------------------------------------------------------------
@router.get(
    "/health",
    summary="Verificar conexión en vivo con MongoDB (cucei_investigacion_db)",
)
def mongo_healthcheck() -> Dict[str, Any]:
    estado = check_mongo_health()
    if estado.get("status") != "ok":
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"MongoDB no disponible: {estado.get('detalle', 'error desconocido')}",
        )
    return estado


@router.get(
    "/catalogos",
    summary="Obtener catálogos permitidos por el validador $jsonSchema",
)
def obtener_catalogos_jsonschema(
    _usuario: Any = Depends(solo_investigacion),
) -> Dict[str, List[str]]:
    return {
        "origenes_financiamiento": [item.value for item in OrigenFinanciamientoEnum],
        "estatus_proyecto": [item.value for item in EstatusProyectoEnum],
    }


@router.get(
    "/kpis",
    response_model=KpiDashboardMongoResponse,
    summary="Obtener tablero completo de KPIs y vistas analíticas de investigación",
)
def obtener_dashboard_kpis_mongo(
    db: Database = Depends(get_mongo_db),
    _usuario: Any = Depends(solo_investigacion),
) -> Dict[str, Any]:
    try:
        total_proyectos = db[COLLECTION_PROYECTOS].count_documents({})
        proyectos_activos = db[COLLECTION_PROYECTOS].count_documents(
            {"estatus": {"$in": ["APROBADO", "EN_EJECUCION"]}}
        )
        agg_presupuesto = list(
            db[COLLECTION_PROYECTOS].aggregate(
                [{"$group": {"_id": None, "total": {"$sum": "$monto_financiado"}}}]
            )
        )
        presupuesto_total = (
            round(_a_float(agg_presupuesto[0].get("total", 0.0)), 2)
            if agg_presupuesto
            else 0.0
        )

        top_deptos = [
            {
                "id_departamento_sql": int(d.get("id_departamento_sql", 0)),
                "proyectos_activos": int(d.get("proyectos_activos", 0)),
                "presupuesto_acumulado": _a_float(d.get("presupuesto_acumulado")),
            }
            for d in db[COLLECTION_PROYECTOS].aggregate(_PIPELINE_TOP_DEPARTAMENTOS)
        ]

        resumen_propiedad = [
            {
                "tipo_propiedad": str(p.get("tipo_propiedad", "")),
                "estatus": str(p.get("estatus", "")),
                "total_registros": int(p.get("total_registros", 0)),
            }
            for p in db[COLLECTION_PROPIEDAD].aggregate(_PIPELINE_RESUMEN_PROPIEDAD)
        ]

        return {
            "resumen_general": {
                "total_proyectos": total_proyectos,
                "proyectos_en_ejecucion_o_aprobados": proyectos_activos,
                "presupuesto_total_registrado": presupuesto_total,
                "total_articulos_publicados": db[COLLECTION_ARTICULOS].count_documents({}),
                "total_propiedad_intelectual": db[COLLECTION_PROPIEDAD].count_documents({}),
            },
            "financiamiento_proyectos": _consultar_kpi_financiamiento(db),
            "produccion_cientifica_cuartil": _consultar_kpi_produccion_cuartil(db),
            "top_departamentos_presupuesto": top_deptos,
            "resumen_propiedad_intelectual": resumen_propiedad,
        }
    except Exception as exc:
        _elevar_http_por_error_mongo(exc)
        raise  # pragma: no cover


@router.get(
    "/kpis/financiamiento",
    response_model=List[KpiFinanciamientoItem],
    summary="Consultar vista analítica vw_kpi_financiamiento_proyectos",
)
def listar_kpi_financiamiento(
    db: Database = Depends(get_mongo_db),
    _usuario: Any = Depends(solo_investigacion),
) -> List[Dict[str, Any]]:
    try:
        return _consultar_kpi_financiamiento(db)
    except Exception as exc:
        _elevar_http_por_error_mongo(exc)
        raise  # pragma: no cover


@router.get(
    "/kpis/produccion-cuartil",
    response_model=List[KpiProduccionCuartilItem],
    summary="Consultar vista analítica vw_kpi_produccion_cientifica_cuartil",
)
def listar_kpi_produccion_cuartil(
    db: Database = Depends(get_mongo_db),
    _usuario: Any = Depends(solo_investigacion),
) -> List[Dict[str, Any]]:
    try:
        return _consultar_kpi_produccion_cuartil(db)
    except Exception as exc:
        _elevar_http_por_error_mongo(exc)
        raise  # pragma: no cover


@router.get(
    "/kpis/top-departamentos",
    response_model=List[KpiTopDepartamentoItem],
    summary="Agregación híbrida SQL-NoSQL: Top 5 departamentos por presupuesto",
)
def listar_kpi_top_departamentos(
    db: Database = Depends(get_mongo_db),
    _usuario: Any = Depends(solo_investigacion),
) -> List[Dict[str, Any]]:
    try:
        return [
            {
                "id_departamento_sql": int(d.get("id_departamento_sql", 0)),
                "proyectos_activos": int(d.get("proyectos_activos", 0)),
                "presupuesto_acumulado": _a_float(d.get("presupuesto_acumulado")),
            }
            for d in db[COLLECTION_PROYECTOS].aggregate(_PIPELINE_TOP_DEPARTAMENTOS)
        ]
    except Exception as exc:
        _elevar_http_por_error_mongo(exc)
        raise  # pragma: no cover


@router.get(
    "/kpis/propiedad-intelectual",
    response_model=List[KpiPropiedadIntelectualItem],
    summary="Resumen analítico de Propiedad Intelectual (IMPI / INDAUTOR)",
)
def listar_kpi_propiedad_intelectual(
    db: Database = Depends(get_mongo_db),
    _usuario: Any = Depends(solo_investigacion),
) -> List[Dict[str, Any]]:
    try:
        return [
            {
                "tipo_propiedad": str(p.get("tipo_propiedad", "")),
                "estatus": str(p.get("estatus", "")),
                "total_registros": int(p.get("total_registros", 0)),
            }
            for p in db[COLLECTION_PROPIEDAD].aggregate(_PIPELINE_RESUMEN_PROPIEDAD)
        ]
    except Exception as exc:
        _elevar_http_por_error_mongo(exc)
        raise  # pragma: no cover


# ----------------------------------------------------------------------------
# 6. Endpoints CRUD Completos sobre proyectos_investigacion ($jsonSchema)
# ----------------------------------------------------------------------------
@router.get(
    "/proyectos",
    response_model=List[ProyectoInvestigacionResponse],
    summary="Listar proyectos de investigación con filtros y búsqueda",
)
def listar_proyectos_investigacion(
    search: Optional[str] = Query(
        default=None,
        description="Búsqueda parcial por código o título del proyecto",
    ),
    estatus: Optional[EstatusProyectoEnum] = Query(
        default=None,
        description="Filtrar por estatus operativo del proyecto",
    ),
    origen_financiamiento: Optional[OrigenFinanciamientoEnum] = Query(
        default=None,
        description="Filtrar por fuente de financiamiento",
    ),
    id_departamento_sql: Optional[int] = Query(
        default=None,
        ge=1,
        description="Filtrar por ID de departamento en PostgreSQL",
    ),
    id_profesor_resp_sql: Optional[int] = Query(
        default=None,
        ge=1,
        description="Filtrar por ID de profesor responsable en PostgreSQL",
    ),
    skip: int = Query(default=0, ge=0, description="Registros a omitir (paginación)"),
    limit: int = Query(default=100, ge=1, le=500, description="Máximo de registros"),
    db: Database = Depends(get_mongo_db),
    _usuario: Any = Depends(solo_investigacion),
) -> List[Dict[str, Any]]:
    filtro: Dict[str, Any] = {}

    if search and search.strip():
        patron = re.escape(search.strip())
        filtro["$or"] = [
            {"codigo_proyecto": {"$regex": patron, "$options": "i"}},
            {"titulo_proyecto": {"$regex": patron, "$options": "i"}},
        ]

    if estatus is not None:
        filtro["estatus"] = estatus.value

    if origen_financiamiento is not None:
        filtro["origen_financiamiento"] = origen_financiamiento.value

    if id_departamento_sql is not None:
        filtro["id_departamento_sql"] = int(id_departamento_sql)

    if id_profesor_resp_sql is not None:
        filtro["id_profesor_resp_sql"] = int(id_profesor_resp_sql)

    try:
        cursor = (
            db[COLLECTION_PROYECTOS]
            .find(filtro)
            .sort([("_id", -1)])
            .skip(skip)
            .limit(limit)
        )
        return [_serializar_proyecto(doc) for doc in cursor]
    except Exception as exc:
        _elevar_http_por_error_mongo(exc)
        raise  # pragma: no cover


@router.post(
    "/proyectos/probar-jsonschema",
    summary="Demostrar en vivo el rechazo del validador estricto $jsonSchema de MongoDB",
)
def probar_validador_jsonschema_en_motor(
    documento_prueba: Dict[str, Any] = Body(
        default={
            "codigo_proyecto": "PROY-INVALIDO-DEMO",
            "titulo_proyecto": "Prueba de rechazo $jsonSchema en vivo",
            "origen_financiamiento": "FUENTE_NO_REGISTRADA",
            "monto_financiado": -5000,
            "estatus": "ESTADO_INEXISTENTE",
        }
    ),
    db: Database = Depends(get_mongo_db),
    _usuario: Any = Depends(solo_investigacion),
) -> Dict[str, Any]:
    """
    Envía un documento directo a MongoDB sin pasar por el filtro previo de Pydantic,
    permitiendo evidenciar en vivo el bloqueo de integridad del motor ($jsonSchema código 121).
    Si el documento resulta válido, se revierte inmediatamente para no alterar los datos.
    """
    copia_doc = dict(documento_prueba)
    copia_doc.pop("_id", None)

    try:
        res = db[COLLECTION_PROYECTOS].insert_one(copia_doc)
        db[COLLECTION_PROYECTOS].delete_one({"_id": res.inserted_id})
        return {
            "resultado": "ACEPTADO_POR_JSONSCHEMA",
            "mensaje": "El documento cumplió todas las reglas $jsonSchema (inserción de prueba revertida).",
        }
    except Exception as exc:
        _elevar_http_por_error_mongo(exc)
        raise  # pragma: no cover


@router.get(
    "/proyectos/{proyecto_id}",
    response_model=ProyectoInvestigacionResponse,
    summary="Consultar un proyecto por su ObjectId (_id) o codigo_proyecto",
)
def obtener_proyecto_por_id(
    proyecto_id: str,
    db: Database = Depends(get_mongo_db),
    _usuario: Any = Depends(solo_investigacion),
) -> Dict[str, Any]:
    filtro = _construir_filtro_identificador(proyecto_id)
    try:
        doc = db[COLLECTION_PROYECTOS].find_one(filtro)
    except Exception as exc:
        _elevar_http_por_error_mongo(exc)
        raise  # pragma: no cover

    if doc is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"No se encontró el proyecto de investigación con identificador '{proyecto_id}'.",
        )
    return _serializar_proyecto(doc)


@router.post(
    "/proyectos",
    response_model=ProyectoInvestigacionResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Crear un nuevo proyecto de investigación cumpliendo $jsonSchema",
)
def crear_proyecto_investigacion(
    payload: ProyectoInvestigacionCreate,
    db: Database = Depends(get_mongo_db),
    _usuario: Any = Depends(solo_investigacion),
) -> Dict[str, Any]:
    documento_bson = payload.to_bson_document()
    try:
        resultado = db[COLLECTION_PROYECTOS].insert_one(documento_bson)
        creado = db[COLLECTION_PROYECTOS].find_one({"_id": resultado.inserted_id})
        if creado is None:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="El proyecto fue insertado pero no pudo recuperarse.",
            )
        return _serializar_proyecto(creado)
    except HTTPException:
        raise
    except Exception as exc:
        _elevar_http_por_error_mongo(exc)
        raise  # pragma: no cover


def _ejecutar_actualizacion_proyecto(
    proyecto_id: str,
    payload: ProyectoInvestigacionUpdate,
    db: Database,
) -> Dict[str, Any]:
    cambios = payload.to_bson_update_fields()
    if not cambios:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No se enviaron campos para actualizar en la petición.",
        )

    filtro = _construir_filtro_identificador(proyecto_id)
    try:
        actual = db[COLLECTION_PROYECTOS].find_one(filtro)
    except Exception as exc:
        _elevar_http_por_error_mongo(exc)
        raise  # pragma: no cover

    if actual is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"No se encontró el proyecto de investigación con identificador '{proyecto_id}'.",
        )

    # Validar consistencia cruzada de fechas (fecha_fin >= fecha_inicio) contra el documento actual
    fecha_inicio_final: Optional[datetime] = (
        cambios["fecha_inicio"]
        if "fecha_inicio" in cambios
        else convertir_a_datetime_utc(actual.get("fecha_inicio"))
    )
    fecha_fin_final: Optional[datetime] = (
        cambios["fecha_fin"]
        if "fecha_fin" in cambios
        else convertir_a_datetime_utc(actual.get("fecha_fin"))
    )

    if fecha_inicio_final is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="El campo 'fecha_inicio' es obligatorio y no puede ser nulo.",
        )

    if fecha_fin_final is not None and fecha_fin_final < fecha_inicio_final:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Regla de negocio violada: 'fecha_fin' no puede ser anterior a 'fecha_inicio'.",
        )

    try:
        actualizado = db[COLLECTION_PROYECTOS].find_one_and_update(
            {"_id": actual["_id"]},
            {"$set": cambios},
            return_document=ReturnDocument.AFTER,
        )
        if actualizado is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"El proyecto '{proyecto_id}' ya no existe.",
            )
        return _serializar_proyecto(actualizado)
    except HTTPException:
        raise
    except Exception as exc:
        _elevar_http_por_error_mongo(exc)
        raise  # pragma: no cover


@router.put(
    "/proyectos/{proyecto_id}",
    response_model=ProyectoInvestigacionResponse,
    summary="Actualizar un proyecto de investigación existente (PUT)",
)
def actualizar_proyecto_put(
    proyecto_id: str,
    payload: ProyectoInvestigacionUpdate,
    db: Database = Depends(get_mongo_db),
    _usuario: Any = Depends(solo_investigacion),
) -> Dict[str, Any]:
    return _ejecutar_actualizacion_proyecto(proyecto_id, payload, db)


@router.patch(
    "/proyectos/{proyecto_id}",
    response_model=ProyectoInvestigacionResponse,
    summary="Actualizar parcialmente un proyecto de investigación (PATCH)",
)
def actualizar_proyecto_patch(
    proyecto_id: str,
    payload: ProyectoInvestigacionUpdate,
    db: Database = Depends(get_mongo_db),
    _usuario: Any = Depends(solo_investigacion),
) -> Dict[str, Any]:
    return _ejecutar_actualizacion_proyecto(proyecto_id, payload, db)


@router.delete(
    "/proyectos/{proyecto_id}",
    response_model=EliminarProyectoResponse,
    summary="Eliminar un proyecto preservando artículos y patentes derivadas (SET NULL)",
)
def eliminar_proyecto_investigacion(
    proyecto_id: str,
    db: Database = Depends(get_mongo_db),
    _usuario: Any = Depends(solo_investigacion),
) -> Dict[str, Any]:
    filtro = _construir_filtro_identificador(proyecto_id)
    try:
        doc = db[COLLECTION_PROYECTOS].find_one(filtro)
        if doc is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"No se encontró el proyecto de investigación con identificador '{proyecto_id}'.",
            )

        oid = doc["_id"]
        codigo = str(doc.get("codigo_proyecto", ""))

        # Regla de Negocio (Módulo 7): Preservación de la Producción Derivada (ON DELETE SET NULL)
        res_articulos = db[COLLECTION_ARTICULOS].update_many(
            {"id_proyecto": oid},
            {"$set": {"id_proyecto": None}},
        )
        res_propiedad = db[COLLECTION_PROPIEDAD].update_many(
            {"id_proyecto": oid},
            {"$set": {"id_proyecto": None}},
        )

        db[COLLECTION_PROYECTOS].delete_one({"_id": oid})

        return {
            "mensaje": f"Proyecto '{codigo}' eliminado correctamente de MongoDB.",
            "id_eliminado": str(oid),
            "codigo_proyecto": codigo,
            "articulos_desvinculados": int(res_articulos.modified_count),
            "propiedades_desvinculadas": int(res_propiedad.modified_count),
        }
    except HTTPException:
        raise
    except OperationFailure as exc:
        _elevar_http_por_error_mongo(exc)
        raise  # pragma: no cover
    except Exception as exc:
        _elevar_http_por_error_mongo(exc)
        raise  # pragma: no cover


# ============================================================================
# CONSULTA DE ARTÍCULOS CIENTÍFICOS (solo lectura, cualquier rol incluido alumno)
#   GET /api/mongo/articulos?doi=10.1109/CUCEI.2021&search=...&cuartil=Q1
#   La búsqueda por DOI es parcial y no distingue mayúsculas; el texto del
#   usuario se escapa con re.escape, así que no se interpreta como regex.
# ============================================================================
def _serializar_articulo(doc: Dict[str, Any]) -> Dict[str, Any]:
    revista = doc.get("revista") or {}
    autores = sorted(doc.get("autores") or [], key=lambda a: a.get("orden_autoria") or 0)
    return {
        "id": str(doc.get("_id", "")),
        "doi": str(doc.get("doi", "")),
        "titulo_articulo": str(doc.get("titulo_articulo", "")),
        "abstract": doc.get("abstract"),
        "anio_publicacion": doc.get("anio_publicacion"),
        "cuartil": doc.get("cuartil"),
        "factor_impacto": round(_a_float(doc.get("factor_impacto"), 0.0), 3),
        "afiliacion_udg": bool(doc.get("afiliacion_udg", False)),
        "revista": {
            "nombre_revista": revista.get("nombre_revista"),
            "issn": revista.get("issn"),
            "indexacion": revista.get("indexacion"),
            "pais_revista": revista.get("pais_revista"),
            "sitio_web": revista.get("sitio_web"),
        },
        "autores": [
            {
                "orden_autoria": a.get("orden_autoria"),
                "tipo_autor": a.get("tipo_autor"),
                "nombre": a.get("nombre_autor_externo") or a.get("codigo_udg"),
                "filiacion": a.get("filiacion_externa") or ("CUCEI · UdeG" if a.get("codigo_udg") else None),
                "es_autor_correspondencia": bool(a.get("es_autor_correspondencia", False)),
            }
            for a in autores
        ],
    }


@router.get(
    "/articulos",
    summary="Consultar artículos científicos (solo lectura) con búsqueda por DOI",
)
def consultar_articulos(
    doi: Optional[str] = Query(default=None, max_length=200, description="DOI completo o parcial"),
    search: Optional[str] = Query(default=None, max_length=200, description="Texto en el título o la revista"),
    cuartil: Optional[str] = Query(default=None, pattern="^(Q1|Q2|Q3|Q4|NA)$"),
    skip: int = Query(default=0, ge=0),
    limit: int = Query(default=50, ge=1, le=200),
    db: Database = Depends(get_mongo_db),
    _usuario: Any = Depends(consulta_articulos),
) -> List[Dict[str, Any]]:
    filtro: Dict[str, Any] = {}
    if doi and doi.strip():
        filtro["doi"] = {"$regex": re.escape(doi.strip()), "$options": "i"}
    if search and search.strip():
        patron = re.escape(search.strip())
        filtro["$or"] = [
            {"titulo_articulo": {"$regex": patron, "$options": "i"}},
            {"revista.nombre_revista": {"$regex": patron, "$options": "i"}},
        ]
    if cuartil:
        filtro["cuartil"] = cuartil

    try:
        cursor = (
            db[COLLECTION_ARTICULOS]
            .find(filtro)
            .sort([("anio_publicacion", -1), ("doi", 1)])
            .skip(skip)
            .limit(limit)
        )
        return [_serializar_articulo(doc) for doc in cursor]
    except Exception as exc:
        _elevar_http_por_error_mongo(exc)
        raise  # pragma: no cover
