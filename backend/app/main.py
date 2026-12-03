import importlib.util
from pathlib import Path
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.core.config import settings

# Carga dinámica de auth.router.py (necesario por el punto en el nombre del archivo)
_auth_router_path = Path(__file__).resolve().parent / "routers" / "auth.router.py"
_spec = importlib.util.spec_from_file_location("auth_router", _auth_router_path)
_auth_router_module = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_auth_router_module)

app = FastAPI(
    title="SIA CUCEI - API Backend",
    description="Sistema de Información Académica (FastAPI + PostgreSQL + MongoDB + JWT)",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(_auth_router_module.router)


@app.get("/api/health", tags=["Sistema"])
def health_check():
    return {"status": "ok", "service": "SIA CUCEI Backend"}