# ============================================================================
# SISTEMA DE INFORMACIÓN ACADÉMICA (SIA) - CUCEI / UDG
# MÓDULO 7 (NOSQL): ESQUEMAS PYDANTIC ALINEADOS CON $jsonSchema DE MONGODB
# Archivo: backend/app/schemas/mongo_crud.schema.py
# ============================================================================

from datetime import date, datetime, timezone
from enum import Enum
from typing import Any, Dict, List, Optional

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    field_validator,
    model_serializer,
    model_validator,
)


# ----------------------------------------------------------------------------
# 1. Catálogos estrictos definidos en Modulo_7/Modulo_7_MongoDB.js ($jsonSchema)
# ----------------------------------------------------------------------------
class OrigenFinanciamientoEnum(str, Enum):
    INTERNO_UDG = "INTERNO_UDG"
    CONAHCYT = "CONAHCYT"
    PRODEP = "PRODEP"
    INDUSTRIA = "INDUSTRIA"
    RECURSOS_PROPIOS = "RECURSOS_PROPIOS"


class EstatusProyectoEnum(str, Enum):
    EN_REVISION = "EN_REVISION"
    APROBADO = "APROBADO"
    EN_EJECUCION = "EN_EJECUCION"
    CONCLUIDO = "CONCLUIDO"
    CANCELADO = "CANCELADO"


# ----------------------------------------------------------------------------
# 2. Utilidades de conversión para compatibilidad con BSON Date / Int / Double
# ----------------------------------------------------------------------------
def convertir_a_datetime_utc(valor: Any) -> Optional[datetime]:
    """
    Convierte cadenas ISO ('YYYY-MM-DD' o ISO-8601), objetos date o datetime
    a datetime UTC con tzinfo, requerido por MongoDB para cumplir bsonType: 'date'.
    """
    if valor is None or valor == "":
        return None

    if isinstance(valor, datetime):
        if valor.tzinfo is None:
            return valor.replace(tzinfo=timezone.utc)
        return valor.astimezone(timezone.utc)

    if isinstance(valor, date):
        return datetime(valor.year, valor.month, valor.day, tzinfo=timezone.utc)

    if isinstance(valor, str):
        texto = valor.strip()
        if not texto:
            return None
        if texto.endswith("Z"):
            texto = texto[:-1] + "+00:00"
        try:
            dt = datetime.fromisoformat(texto)
            if dt.tzinfo is None:
                return dt.replace(tzinfo=timezone.utc)
            return dt.astimezone(timezone.utc)
        except ValueError as exc:
            raise ValueError(
                f"Formato de fecha inválido '{valor}'. Use YYYY-MM-DD o ISO-8601."
            ) from exc

    raise ValueError(f"Tipo de fecha no soportado: {type(valor).__name__}")


# ----------------------------------------------------------------------------
# 3. Esquemas CRUD para la colección proyectos_investigacion
# ----------------------------------------------------------------------------
class ProyectoInvestigacionBase(BaseModel):
    codigo_proyecto: str = Field(
        ...,
        min_length=1,
        max_length=30,
        description="Código institucional único del proyecto (máx. 30 caracteres)",
    )
    titulo_proyecto: str = Field(
        ...,
        min_length=3,
        max_length=255,
        description="Título oficial del protocolo de investigación (máx. 255 caracteres)",
    )
    resumen_ejecutivo: Optional[str] = Field(
        default=None,
        description="Síntesis ejecutiva del protocolo y planteamiento del problema",
    )
    origen_financiamiento: OrigenFinanciamientoEnum = Field(
        ...,
        description="Fuente de financiamiento validada por $jsonSchema",
    )
    monto_financiado: float = Field(
        ...,
        ge=0,
        description="Monto financiado mayor o igual a 0.00",
    )
    estatus: EstatusProyectoEnum = Field(
        ...,
        description="Estado operativo actual del proyecto",
    )
    fecha_inicio: datetime = Field(
        ...,
        description="Fecha de inicio formal del proyecto (convertida a BSON Date UTC)",
    )
    fecha_fin: Optional[datetime] = Field(
        default=None,
        description="Fecha de conclusión programada o real (opcional, >= fecha_inicio)",
    )
    id_profesor_resp_sql: int = Field(
        ...,
        ge=1,
        le=2147483647,
        description="Referencia entera (Polyglot FK) a profesores.id_profesor en PostgreSQL",
    )
    id_departamento_sql: int = Field(
        ...,
        ge=1,
        le=2147483647,
        description="Referencia entera (Polyglot FK) a departamentos.id_departamento en PostgreSQL",
    )

    @field_validator("codigo_proyecto", "titulo_proyecto", mode="before")
    @classmethod
    def _limpiar_texto_obligatorio(cls, v: Any) -> str:
        if not isinstance(v, str) or not v.strip():
            raise ValueError("El campo de texto no puede estar vacío.")
        return v.strip()

    @field_validator("resumen_ejecutivo", mode="before")
    @classmethod
    def _limpiar_resumen(cls, v: Any) -> Optional[str]:
        if v is None:
            return None
        if isinstance(v, str):
            limpio = v.strip()
            return limpio if limpio else None
        return str(v)

    @field_validator("monto_financiado", mode="after")
    @classmethod
    def _redondear_monto(cls, v: float) -> float:
        return round(float(v), 2)

    @field_validator("fecha_inicio", mode="before")
    @classmethod
    def _validar_fecha_inicio(cls, v: Any) -> datetime:
        dt = convertir_a_datetime_utc(v)
        if dt is None:
            raise ValueError("La fecha_inicio es obligatoria.")
        return dt

    @field_validator("fecha_fin", mode="before")
    @classmethod
    def _validar_fecha_fin(cls, v: Any) -> Optional[datetime]:
        return convertir_a_datetime_utc(v)

    @model_validator(mode="after")
    def _validar_rango_fechas(self) -> "ProyectoInvestigacionBase":
        if self.fecha_fin is not None and self.fecha_fin < self.fecha_inicio:
            raise ValueError(
                "Regla de negocio violada: 'fecha_fin' no puede ser anterior a 'fecha_inicio'."
            )
        return self

    def to_bson_document(self) -> dict[str, Any]:
        """Genera el diccionario con tipos nativos exactos exigidos por $jsonSchema."""
        return {
            "codigo_proyecto": str(self.codigo_proyecto),
            "titulo_proyecto": str(self.titulo_proyecto),
            "resumen_ejecutivo": self.resumen_ejecutivo,
            "origen_financiamiento": self.origen_financiamiento.value,
            "monto_financiado": float(self.monto_financiado),
            "estatus": self.estatus.value,
            "fecha_inicio": self.fecha_inicio,
            "fecha_fin": self.fecha_fin,
            "id_profesor_resp_sql": int(self.id_profesor_resp_sql),
            "id_departamento_sql": int(self.id_departamento_sql),
        }


class ProyectoInvestigacionCreate(ProyectoInvestigacionBase):
    model_config = ConfigDict(
        json_schema_extra={
            "example": {
                "codigo_proyecto": "PROY-CUCEI-2026-2001",
                "titulo_proyecto": "Detección Temprana de Fallas en Microredes mediante IA Explicable",
                "resumen_ejecutivo": "Desarrollo de modelos híbridos neuro-simbólicos en CUCEI.",
                "origen_financiamiento": "CONAHCYT",
                "monto_financiado": 850000.50,
                "estatus": "APROBADO",
                "fecha_inicio": "2026-02-01",
                "fecha_fin": "2027-08-31",
                "id_profesor_resp_sql": 5,
                "id_departamento_sql": 1,
            }
        }
    )


class ProyectoInvestigacionUpdate(BaseModel):
    codigo_proyecto: Optional[str] = Field(default=None, min_length=1, max_length=30)
    titulo_proyecto: Optional[str] = Field(default=None, min_length=3, max_length=255)
    resumen_ejecutivo: Optional[str] = Field(default=None)
    origen_financiamiento: Optional[OrigenFinanciamientoEnum] = Field(default=None)
    monto_financiado: Optional[float] = Field(default=None, ge=0)
    estatus: Optional[EstatusProyectoEnum] = Field(default=None)
    fecha_inicio: Optional[datetime] = Field(default=None)
    fecha_fin: Optional[datetime] = Field(default=None)
    id_profesor_resp_sql: Optional[int] = Field(default=None, ge=1, le=2147483647)
    id_departamento_sql: Optional[int] = Field(default=None, ge=1, le=2147483647)

    @field_validator("codigo_proyecto", "titulo_proyecto", mode="before")
    @classmethod
    def _limpiar_texto_opcional(cls, v: Any) -> Optional[str]:
        if v is None:
            return None
        if not isinstance(v, str) or not v.strip():
            raise ValueError("El campo de texto no puede quedar vacío.")
        return v.strip()

    @field_validator("resumen_ejecutivo", mode="before")
    @classmethod
    def _limpiar_resumen_opcional(cls, v: Any) -> Optional[str]:
        if v is None:
            return None
        if isinstance(v, str):
            limpio = v.strip()
            return limpio if limpio else None
        return str(v)

    @field_validator("monto_financiado", mode="after")
    @classmethod
    def _redondear_monto_opcional(cls, v: Optional[float]) -> Optional[float]:
        return round(float(v), 2) if v is not None else None

    @field_validator("fecha_inicio", mode="before")
    @classmethod
    def _validar_fecha_inicio_opcional(cls, v: Any) -> Optional[datetime]:
        return convertir_a_datetime_utc(v)

    @field_validator("fecha_fin", mode="before")
    @classmethod
    def _validar_fecha_fin_opcional(cls, v: Any) -> Optional[datetime]:
        return convertir_a_datetime_utc(v)

    @model_validator(mode="after")
    def _validar_fechas_en_payload(self) -> "ProyectoInvestigacionUpdate":
        if (
            self.fecha_inicio is not None
            and self.fecha_fin is not None
            and self.fecha_fin < self.fecha_inicio
        ):
            raise ValueError(
                "Regla de negocio violada: 'fecha_fin' no puede ser anterior a 'fecha_inicio'."
            )
        return self

    def to_bson_update_fields(self) -> dict[str, Any]:
        """Convierte únicamente los campos enviados en la petición a tipos BSON válidos."""
        enviados = self.model_fields_set
        cambios: dict[str, Any] = {}

        for campo in enviados:
            valor = getattr(self, campo)
            if isinstance(valor, Enum):
                cambios[campo] = valor.value
            elif campo in ("id_profesor_resp_sql", "id_departamento_sql") and valor is not None:
                cambios[campo] = int(valor)
            elif campo == "monto_financiado" and valor is not None:
                cambios[campo] = float(valor)
            else:
                cambios[campo] = valor

        return cambios


class ProyectoInvestigacionResponse(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    id: str = Field(..., description="Identificador ObjectId en formato hexadecimal")
    codigo_proyecto: str
    titulo_proyecto: str
    resumen_ejecutivo: Optional[str] = None
    origen_financiamiento: str
    monto_financiado: float
    estatus: str
    fecha_inicio: datetime
    fecha_fin: Optional[datetime] = None
    id_profesor_resp_sql: int
    id_departamento_sql: int

    @model_serializer(mode="wrap")
    def _serializar_con_ambos_ids(self, handler: Any) -> dict[str, Any]:
        """Incluye tanto 'id' como '_id' para máxima compatibilidad con el Frontend React."""
        data = handler(self)
        data["_id"] = self.id
        return data


class EliminarProyectoResponse(BaseModel):
    mensaje: str
    id_eliminado: str
    codigo_proyecto: str
    articulos_desvinculados: int = Field(
        default=0,
        description="Artículos cuya referencia id_proyecto pasó a null (ON DELETE SET NULL)",
    )
    propiedades_desvinculadas: int = Field(
        default=0,
        description="Registros IMPI/INDAUTOR cuya referencia id_proyecto pasó a null",
    )


# ----------------------------------------------------------------------------
# 4. Esquemas de Respuesta para Vistas Analíticas y KPIs del Módulo 7
# ----------------------------------------------------------------------------
class KpiFinanciamientoItem(BaseModel):
    origen_financiamiento: str
    estatus: str
    total_proyectos: int
    monto_total_financiado: float
    promedio_presupuesto: float
    monto_minimo: float
    monto_maximo: float


class KpiProduccionCuartilItem(BaseModel):
    indexacion: str
    cuartil: Optional[str] = None
    total_articulos: int
    articulos_con_afiliacion_udg: int
    factor_impacto_promedio: Optional[float] = None
    factor_impacto_maximo: Optional[float] = None


class KpiTopDepartamentoItem(BaseModel):
    id_departamento_sql: int
    proyectos_activos: int
    presupuesto_acumulado: float


class KpiPropiedadIntelectualItem(BaseModel):
    tipo_propiedad: str
    estatus: str
    total_registros: int


class ResumenGeneralInvestigacion(BaseModel):
    total_proyectos: int
    proyectos_en_ejecucion_o_aprobados: int
    presupuesto_total_registrado: float
    total_articulos_publicados: int
    total_propiedad_intelectual: int


class KpiDashboardMongoResponse(BaseModel):
    resumen_general: ResumenGeneralInvestigacion
    financiamiento_proyectos: list[KpiFinanciamientoItem]
    produccion_cientifica_cuartil: list[KpiProduccionCuartilItem]
    top_departamentos_presupuesto: list[KpiTopDepartamentoItem]
    resumen_propiedad_intelectual: list[KpiPropiedadIntelectualItem]
