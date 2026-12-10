from typing import List, Literal
from pydantic import AliasChoices, BaseModel, ConfigDict, EmailStr, Field

RolValido = Literal[
    "Administrador",
    "Profesor_Investigador",
    "Estudiante",
    "Coordinador_Academico",
    "Control_Escolar",
]


class RegisterRequest(BaseModel):
    username: str = Field(..., min_length=3, max_length=50)
    email: EmailStr
    password: str = Field(..., min_length=6, max_length=100)
    # Se acepta por compatibilidad, pero el backend lo ignora: el registro público
    # siempre crea cuentas de Estudiante (ver auth.router.py).
    rol: RolValido = "Estudiante"


class LoginRequest(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    username_or_email: str = Field(
        ...,
        min_length=3,
        validation_alias=AliasChoices("username_or_email", "username", "email"),
        description="Username o correo electrónico (acepta 'username_or_email', 'username' o 'email')",
    )
    password: str = Field(..., min_length=1)


class UserResponse(BaseModel):
    id_usuario: int
    username: str
    email: str
    estatus: str
    roles: List[str] = []


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserResponse
