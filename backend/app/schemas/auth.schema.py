from typing import List, Literal
from pydantic import BaseModel, EmailStr, Field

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
    rol: RolValido = "Estudiante"


class LoginRequest(BaseModel):
    username_or_email: str = Field(..., min_length=3, description="Username o correo electrónico")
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