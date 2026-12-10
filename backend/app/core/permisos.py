# ============================================================================
# SISTEMA DE INFORMACIÓN ACADÉMICA (SIA) - CUCEI / UDG
# CONTROL DE ACCESO POR ROL (RBAC) PARA LOS ROUTERS
# Archivo: backend/app/core/permisos.py
# ============================================================================
# Los roles viajan firmados dentro del JWT (claim "roles"), que se emite en
# /api/auth/login a partir de usuarios_roles. Un usuario con varios roles suma
# los permisos de todos ellos.
#
#   Rol                    | Control escolar | Investigación | Mi expediente
#   -----------------------+-----------------+---------------+--------------
#   Administrador          |       Sí        |      Sí       |      -
#   Control_Escolar        |       Sí        |      -        |      -
#   Coordinador_Academico  |       Sí        |      Sí       |      -
#   Profesor_Investigador  |       -         |      Sí       |      -
#   Estudiante             |       -         |      -        |  Solo lo suyo
#
# Los artículos científicos (MongoDB) los puede CONSULTAR cualquier rol, incluido
# el alumno; nadie los modifica desde la API pública.
# ============================================================================

from typing import Any, Callable, Dict, Iterable, Set

from fastapi import Depends, HTTPException, status

ROL_ADMINISTRADOR = "Administrador"
ROL_CONTROL_ESCOLAR = "Control_Escolar"
ROL_COORDINADOR = "Coordinador_Academico"
ROL_PROFESOR = "Profesor_Investigador"
ROL_ESTUDIANTE = "Estudiante"

ROLES_CONTROL_ESCOLAR = frozenset({ROL_ADMINISTRADOR, ROL_CONTROL_ESCOLAR, ROL_COORDINADOR})
ROLES_INVESTIGACION = frozenset({ROL_ADMINISTRADOR, ROL_COORDINADOR, ROL_PROFESOR})
ROLES_EXPEDIENTE = frozenset({ROL_ESTUDIANTE})
# Consulta (solo lectura) de artículos científicos: cualquier rol, incluido el alumno.
ROLES_CONSULTA_ARTICULOS = ROLES_CONTROL_ESCOLAR | ROLES_INVESTIGACION | ROLES_EXPEDIENTE


def roles_del_usuario(usuario: Any) -> Set[str]:
    """Extrae los roles del payload del JWT (acepta 'roles' como lista o 'rol' como texto)."""
    if not isinstance(usuario, dict):
        return set()
    roles = usuario.get("roles")
    if isinstance(roles, str):
        return {roles}
    if isinstance(roles, (list, tuple, set)):
        return {str(r) for r in roles}
    rol = usuario.get("rol")
    return {rol} if isinstance(rol, str) else set()


def requerir_roles(permitidos: Iterable[str], dependencia_auth: Callable[..., Any]) -> Callable[..., Dict[str, Any]]:
    """Crea una dependencia FastAPI: primero valida el JWT y luego exige alguno de los roles.

    - Sin token o token inválido -> 401 (lo resuelve dependencia_auth).
    - Token válido sin el rol requerido -> 403.
    """
    permitidos = frozenset(permitidos)

    def _verificar(usuario: Any = Depends(dependencia_auth)) -> Dict[str, Any]:
        if not roles_del_usuario(usuario) & permitidos:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Acceso denegado: tu rol no tiene permiso para este apartado "
                f"(se requiere: {', '.join(sorted(permitidos))}).",
            )
        return usuario

    return _verificar
