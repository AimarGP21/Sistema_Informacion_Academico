import importlib.util
from pathlib import Path
from typing import Any, Dict, List
import psycopg2
from fastapi import APIRouter, Depends, HTTPException, status
from app.core.database_pg import get_pg_connection
from app.core.security import (
    create_access_token,
    get_current_user,
    hash_password,
    verify_password,
)

# Carga dinámica de auth.schema.py (necesario por el punto en el nombre del archivo)
_schema_path = Path(__file__).resolve().parent.parent / "schemas" / "auth.schema.py"
_spec = importlib.util.spec_from_file_location("auth_schema", _schema_path)
_auth_schema = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_auth_schema)

RegisterRequest = _auth_schema.RegisterRequest
LoginRequest = _auth_schema.LoginRequest
UserResponse = _auth_schema.UserResponse
TokenResponse = _auth_schema.TokenResponse

ROL_REGISTRO_PUBLICO = "Estudiante"

router = APIRouter(prefix="/api/auth", tags=["Autenticación (JWT + Bcrypt)"])


def _get_user_roles(cursor, id_usuario: int) -> List[str]:
    cursor.execute(
        """
        SELECT r.nombre_rol
        FROM roles r
        INNER JOIN usuarios_roles ur ON r.id_rol = ur.id_rol
        WHERE ur.id_usuario = %s
        ORDER BY r.id_rol ASC
        """,
        (id_usuario,),
    )
    return [row["nombre_rol"] for row in cursor.fetchall()]


@router.post("/register", response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
def register_user(
    payload: RegisterRequest,
    conn: psycopg2.extensions.connection = Depends(get_pg_connection),
):
    password_hashed = hash_password(payload.password)

    try:
        with conn.cursor() as cur:
            # 1. Insertar usuario en tabla usuarios
            cur.execute(
                """
                INSERT INTO usuarios (username, email, password_hash, estatus)
                VALUES (%s, %s, %s, 'activo')
                RETURNING id_usuario, username, email, estatus
                """,
                (payload.username.strip(), payload.email.lower().strip(), password_hashed),
            )
            new_user = cur.fetchone()

            # 2. Asignar rol en usuarios_roles
            # El registro público SIEMPRE crea cuentas de Estudiante: los roles con
            # privilegios (Administrador, Control_Escolar, ...) se asignan desde la base.
            rol_asignado = ROL_REGISTRO_PUBLICO
            cur.execute("SELECT id_rol FROM roles WHERE nombre_rol = %s", (rol_asignado,))
            rol_row = cur.fetchone()
            if not rol_row:
                conn.rollback()
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"El rol '{rol_asignado}' no existe en el catálogo de roles.",
                )

            cur.execute(
                "INSERT INTO usuarios_roles (id_usuario, id_rol) VALUES (%s, %s)",
                (new_user["id_usuario"], rol_row["id_rol"]),
            )
            conn.commit()

            roles = [rol_asignado]
    except psycopg2.errors.UniqueViolation:
        conn.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="El username o el correo electrónico ya se encuentran registrados.",
        )
    except HTTPException:
        raise
    except Exception as exc:
        conn.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Error al registrar usuario: {str(exc)}",
        )

    token = create_access_token(
        {
            "sub": new_user["username"],
            "id_usuario": new_user["id_usuario"],
            "email": new_user["email"],
            "roles": roles,
        }
    )

    return TokenResponse(
        access_token=token,
        user=UserResponse(**new_user, roles=roles),
    )


@router.post("/login", response_model=TokenResponse)
def login_user(
    payload: LoginRequest,
    conn: psycopg2.extensions.connection = Depends(get_pg_connection),
):
    identifier = payload.username_or_email.strip()

    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT id_usuario, username, email, password_hash, estatus
            FROM usuarios
            WHERE username = %s OR LOWER(email) = LOWER(%s)
            LIMIT 1
            """,
            (identifier, identifier),
        )
        user = cur.fetchone()

        if not user or not verify_password(payload.password, user["password_hash"]):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Credenciales inválidas (usuario o contraseña incorrectos).",
            )

        if user["estatus"] != "activo":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Acceso denegado: la cuenta tiene estatus '{user['estatus']}'.",
            )

        roles = _get_user_roles(cur, user["id_usuario"])

    token = create_access_token(
        {
            "sub": user["username"],
            "id_usuario": user["id_usuario"],
            "email": user["email"],
            "roles": roles,
        }
    )

    return TokenResponse(
        access_token=token,
        user=UserResponse(
            id_usuario=user["id_usuario"],
            username=user["username"],
            email=user["email"],
            estatus=user["estatus"],
            roles=roles,
        ),
    )


@router.get("/me", response_model=UserResponse)
def get_me(
    current_user: Dict[str, Any] = Depends(get_current_user),
    conn: psycopg2.extensions.connection = Depends(get_pg_connection),
):
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT id_usuario, username, email, estatus
            FROM usuarios
            WHERE id_usuario = %s
            """,
            (current_user["id_usuario"],),
        )
        user = cur.fetchone()
        if not user:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Usuario no encontrado.",
            )
        roles = _get_user_roles(cur, user["id_usuario"])

    return UserResponse(**user, roles=roles)