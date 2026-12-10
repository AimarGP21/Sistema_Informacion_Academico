# ============================================================================
# SISTEMA DE INFORMACIÓN ACADÉMICA (SIA) - CUCEI / UDG
# MÓDULOS 4 Y 5 (SQL): ESQUEMAS PYDANTIC ALINEADOS CON EL DDL DE POSTGRESQL
# Archivo: backend/app/schemas/sql_crud.schema.py
# ============================================================================
# Entidades:
#   - estudiantes             (Modulo_4/Modulo_4_Alumnos_Matricula.sql)
#   - inscripciones_materias  (Modulo_5/DDL_Modulo_5_Oferta_Curricular.sql)
#     -> protegida por trg_validar_inscripcion_grupo (database/triggers_sprint4.sql)
# ============================================================================

from datetime import date
from enum import Enum
from typing import Annotated, Any, Dict, Optional

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator


# ----------------------------------------------------------------------------
# 1. Catálogos estrictos (CHECK constraints del DDL)
# ----------------------------------------------------------------------------
class EstatusEscolarEnum(str, Enum):
    """ck_estudiantes_estatus_escolar"""

    ACTIVO = "activo"
    BAJA_TEMPORAL = "baja_temporal"
    BAJA_DEFINITIVA = "baja_definitiva"
    EGRESADO = "egresado"


class EstatusInscripcionEnum(str, Enum):
    """ck_inscripciones_estatus"""

    INSCRITO = "inscrito"
    BAJA_VOLUNTARIA = "baja_voluntaria"
    ACREDITADO = "acreditado"
    NO_ACREDITADO = "no_acreditado"


# ----------------------------------------------------------------------------
# 2. Tipos reutilizables (VARCHAR(n) NOT NULL y llaves SERIAL/INT)
# ----------------------------------------------------------------------------
Matricula = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=20)]
TextoNombre = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
IdEntero = Annotated[int, Field(ge=1, le=2147483647)]


def _valores_sql(datos: Dict[str, Any]) -> Dict[str, Any]:
    """Convierte enums a su valor de texto para enviarlos como parámetros SQL."""
    return {k: (v.value if isinstance(v, Enum) else v) for k, v in datos.items()}


class _ActualizacionParcial(BaseModel):
    """Base para PUT/PATCH: solo se envían los campos presentes y ninguno puede ser NULL."""

    @model_validator(mode="after")
    def _rechazar_null_en_columnas_not_null(self) -> "_ActualizacionParcial":
        nulos = sorted(c for c in self.model_fields_set if getattr(self, c) is None)
        if nulos:
            raise ValueError(
                f"Los campos {', '.join(nulos)} son NOT NULL en PostgreSQL y no pueden enviarse como null."
            )
        return self

    def campos_enviados(self) -> Dict[str, Any]:
        return _valores_sql({c: getattr(self, c) for c in self.model_fields_set})


# ----------------------------------------------------------------------------
# 3. Esquemas CRUD para la tabla estudiantes (Módulo 4)
# ----------------------------------------------------------------------------
class EstudianteCreate(BaseModel):
    model_config = ConfigDict(
        json_schema_extra={
            "example": {
                "matricula": "219000123",
                "nombre": "Ana Sofía",
                "apellido": "López Ramírez",
                "estatus_escolar": "activo",
                "id_usuario": 95,
                "id_programa": 1,
                "id_cohorte": 1,
            }
        }
    )

    matricula: Matricula = Field(..., description="Matrícula única del alumno (máx. 20)")
    nombre: TextoNombre
    apellido: TextoNombre
    estatus_escolar: EstatusEscolarEnum = EstatusEscolarEnum.ACTIVO
    id_usuario: IdEntero = Field(..., description="FK a usuarios.id_usuario (única por alumno)")
    id_programa: IdEntero = Field(..., description="FK a programas_academicos.id_programa")
    id_cohorte: IdEntero = Field(..., description="FK a cohortes.id_cohorte")

    def campos_insercion(self) -> Dict[str, Any]:
        return _valores_sql(self.model_dump())


class EstudianteUpdate(_ActualizacionParcial):
    matricula: Optional[Matricula] = None
    nombre: Optional[TextoNombre] = None
    apellido: Optional[TextoNombre] = None
    estatus_escolar: Optional[EstatusEscolarEnum] = None
    id_usuario: Optional[IdEntero] = None
    id_programa: Optional[IdEntero] = None
    id_cohorte: Optional[IdEntero] = None


class EstudianteResponse(BaseModel):
    id_estudiante: int
    matricula: str
    nombre: str
    apellido: str
    estatus_escolar: str
    id_usuario: int
    id_programa: int
    id_cohorte: int
    nombre_cohorte: Optional[str] = None  # calendario de ingreso, p. ej. "2026-B"


class EliminarEstudianteResponse(BaseModel):
    mensaje: str
    id_eliminado: int
    matricula: str


# ----------------------------------------------------------------------------
# 4. Esquemas CRUD para la tabla inscripciones_materias (Módulo 5)
#    PK compuesta: (id_estudiante, id_grupo)
# ----------------------------------------------------------------------------
class InscripcionCreate(BaseModel):
    model_config = ConfigDict(
        json_schema_extra={
            "example": {
                "id_estudiante": 1,
                "id_grupo": 1,
                "fecha_inscripcion": "2026-08-15",
                "estatus": "inscrito",
            }
        }
    )

    id_estudiante: IdEntero
    id_grupo: IdEntero
    fecha_inscripcion: Optional[date] = Field(
        default=None, description="Si se omite, PostgreSQL usa CURRENT_DATE"
    )
    estatus: EstatusInscripcionEnum = EstatusInscripcionEnum.INSCRITO

    def campos_insercion(self) -> Dict[str, Any]:
        return _valores_sql(self.model_dump(exclude_none=True))


class InscripcionUpdate(_ActualizacionParcial):
    fecha_inscripcion: Optional[date] = None
    estatus: Optional[EstatusInscripcionEnum] = None


class InscripcionResponse(BaseModel):
    id_estudiante: int
    id_grupo: int
    fecha_inscripcion: date
    estatus: str


class InscripcionDetalleResponse(InscripcionResponse):
    """Fila del listado: la inscripción más los nombres legibles de materia, grupo, ciclo y alumno."""

    clave_materia: Optional[str] = None
    materia: Optional[str] = None
    clave_grupo: Optional[str] = None
    ciclo: Optional[str] = None
    matricula: Optional[str] = None
    estudiante: Optional[str] = None


class EliminarInscripcionResponse(BaseModel):
    mensaje: str
    id_estudiante: int
    id_grupo: int


# ----------------------------------------------------------------------------
# 5. Esquemas CRUD para la tabla becas_asignadas (Módulo 4)
#    Protegida por trg_validar_otorgamiento_beca (RAISE EXCEPTION P0002)
# ----------------------------------------------------------------------------
NombreBeca = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]


class BecaCreate(BaseModel):
    model_config = ConfigDict(
        json_schema_extra={
            "example": {
                "nombre_beca": "Beca de Excelencia Académica",
                "porcentaje": 100,
                "fecha_inicio": "2026-08-01",
                "fecha_fin": None,
                "id_estudiante": 1,
            }
        }
    )

    nombre_beca: NombreBeca
    porcentaje: int = Field(..., ge=1, le=100, description="Porcentaje de beca entre 1 y 100")
    fecha_inicio: date
    fecha_fin: Optional[date] = None
    id_estudiante: IdEntero

    def campos_insercion(self) -> Dict[str, Any]:
        return _valores_sql(self.model_dump())


class BecaResponse(BaseModel):
    id_beca: int
    nombre_beca: str
    porcentaje: int
    fecha_inicio: date
    fecha_fin: Optional[date] = None
    id_estudiante: int


class EliminarBecaResponse(BaseModel):
    mensaje: str
    id_beca: int

