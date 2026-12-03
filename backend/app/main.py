from contextlib import asynccontextmanager
import importlib.util
from pathlib import Path
import sys
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.core.config import settings
from app.core.database_mongo import close_mongo_connection
from app.core.pg_errors import registrar_manejadores_pg


def _load_router_module(module_name: str, filename: str):
    """Carga dinámica de routers *.router.py (necesario por el punto en el nombre de archivo)."""
    if module_name in sys.modules:
        return sys.modules[module_name]
    router_path = Path(__file__).resolve().parent / "routers" / filename
    spec = importlib.util.spec_from_file_location(module_name, router_path)
    if spec is None or spec.loader is None:
        raise ImportError(f"No fue posible cargar el router en {router_path}")
    module = importlib.util.module_from_spec(spec)
    sys.modules[module_name] = module
    spec.loader.exec_module(module)
    return module


_auth_router_module = _load_router_module("auth_router", "auth.router.py")
_sql_crud_router_module = _load_router_module("sql_crud_router", "sql_crud.router.py")
_mongo_crud_router_module = _load_router_module("mongo_crud_router", "mongo_crud.router.py")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    yield
    close_mongo_connection()


app = FastAPI(
    title="SIA CUCEI - API Backend",
    description="Sistema de Información Académica (FastAPI + PostgreSQL + MongoDB + JWT)",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Registro global de manejadores de excepciones de PostgreSQL (triggers RAISE EXCEPTION, FK, UNIQUE, CHECK)
registrar_manejadores_pg(app)

# Routers de los 3 dominios (Auth JWT, CRUD PostgreSQL + Triggers, CRUD MongoDB + KPIs)
app.include_router(_auth_router_module.router)
app.include_router(_sql_crud_router_module.router)
app.include_router(_mongo_crud_router_module.router)


@app.get("/api/health", tags=["Sistema"])
def health_check():
    return {
        "status": "ok",
        "service": "SIA CUCEI Backend",
        "modules": ["auth", "postgresql", "mongodb"],
    }
