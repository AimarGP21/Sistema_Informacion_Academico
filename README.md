# Sistema de Información Académica (SIA — CUCEI / UDG)

Plataforma integral universitaria construida bajo una arquitectura de **Persistencia Políglota (PostgreSQL + MongoDB)** con API REST en **FastAPI (Python)**, autenticación segura con **Bcrypt + JWT** e interfaz web interactiva en **React + Vite**.

El sistema modela y gestiona de extremo a extremo el control de acceso basado en roles (RBAC), la estructura multisede de la Red Universitaria UDG, la plantilla docente e investigadores, la matrícula estudiantil y becas, la oferta curricular e inscripciones, las evaluaciones y actas de calificaciones, así como la producción científica (proyectos financiados, artículos indexados y propiedad intelectual ante IMPI/INDAUTOR).

---

## 1. Guía de Instalación y Ejecución Paso a Paso

### Requisitos Previos
Asegúrate de tener instalados en tu equipo:
- **Git**
- **Python 3.11+** (con `pip`)
- **Node.js 18+** y **npm**
- **PostgreSQL 14+** (con cliente `psql` en el PATH o pgAdmin)
- **MongoDB Community Server 7+** y **MongoDB Shell (`mongosh`)**

---

### Paso 1: Clonar el repositorio y cambiar a la rama `develop`

```bash
git clone https://github.com/AimarGP21/Sistema_Informacion_Academico.git
cd Sistema_Informacion_Academico
git checkout develop
```

---

### Paso 2: Configurar las variables de entorno (`.env`)

El proyecto incluye plantillas `.env.example` listas para usar. Crea tus archivos `.env` locales (ignorados por Git):

**En Windows (PowerShell):**
```powershell
Copy-Item .env.example .env
Copy-Item frontend/.env.example frontend/.env
```

**En Linux / macOS (Bash):**
```bash
cp .env.example .env
cp frontend/.env.example frontend/.env
```

Abre el archivo `.env` de la raíz y ajusta `POSTGRES_PASSWORD` (y `DATABASE_URL`) con la contraseña de tu usuario local `postgres`:

```env
POSTGRES_HOST=127.0.0.1
POSTGRES_PORT=5432
POSTGRES_DB=sia_cucei_db
POSTGRES_USER=postgres
POSTGRES_PASSWORD=tu_password_local
DATABASE_URL=postgresql://postgres:tu_password_local@127.0.0.1:5432/sia_cucei_db

MONGO_URI=mongodb://127.0.0.1:27017
MONGO_DB_NAME=cucei_investigacion_db

JWT_SECRET_KEY=cambia_esta_clave_secreta_para_tu_entorno_local
```

---

### Paso 3: Inicializar la Base de Datos Relacional (PostgreSQL — Módulos 1 al 6)

1. Crea la base de datos `sia_cucei_db` en PostgreSQL:
   ```bash
   psql -U postgres -c "CREATE DATABASE sia_cucei_db;"
   ```
2. Desde la **raíz del repositorio**, ejecuta el script maestro orquestador (crea las 27 tablas con `IDENTITY`, inserta todos los datos semilla con hashes Bcrypt, instala las 21 vistas analíticas, los 3 triggers `RAISE EXCEPTION` y aplica los permisos DCL):
   ```bash
   psql -U postgres -d sia_cucei_db -f database/init_postgres_master.sql
   ```

> **Opcional (Regenerar datos sintéticos SQL con Faker/Bcrypt):**  
> Los archivos `DML_Modulo_1.sql` a `DML_Modulo_6.sql` ya vienen generados y listos. Si deseas regenerarlos desde Python:
> ```bash
> pip install faker bcrypt
> python Modulo_1/seeder_modulo_1.py
> python Modulo_2/seeder_modulo_2.py
> python Modulo_3/seeder_modulo_3.py
> python Modulo_4/seeder_modulo_4.py
> python Modulo_5/seeder_modulo_5.py
> python Modulo_6/seeder_modulo_6.py
> ```

---

### Paso 4: Inicializar la Base de Datos Documental (MongoDB — Módulo 7)

Asegúrate de que el servicio local de MongoDB esté activo en `mongodb://127.0.0.1:27017`.

**Opción A — Automática en Windows (PowerShell):**
```powershell
cd Modulo_7
.\run_modulo7.ps1
cd ..
```

**Opción B — Paso a paso (Windows / Linux / macOS):**
```bash
cd Modulo_7
npm install
npm run seed
mongosh "mongodb://127.0.0.1:27017/cucei_investigacion_db" --file Modulo_7_MongoDB.js
npm run seed:mongo
npm run queries
cd ..
```
*(Esto crea las 3 colecciones con validación estricta `$jsonSchema`, los 6 índices, las 2 vistas analíticas NoSQL e inserta los 110 documentos semilla).*

---

### Paso 5: Instalar y Ejecutar el Backend (FastAPI)

Abre una terminal en la raíz del proyecto:

**En Windows (PowerShell):**
```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
python -m uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

**En Linux / macOS (Bash):**
```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

- **API Base:** `http://localhost:8000/api`
- **Documentación interactiva Swagger UI:** `http://localhost:8000/docs`
- **Healthchecks:** `http://localhost:8000/api/health`, `/api/sql/health` y `/api/mongo/health`

---

### Paso 6: Instalar y Ejecutar el Frontend (React + Vite)

Abre una **segunda terminal** en la raíz del proyecto:

```bash
cd frontend
npm install
npm run dev
```

Abre en tu navegador: **`http://localhost:5173`**

---

### Credenciales de Prueba para Iniciar Sesión

Puedes registrar un usuario nuevo desde la pestaña **Crear cuenta** en la pantalla de inicio, o iniciar sesión con cualquiera de los 101 usuarios semilla precargados en PostgreSQL:

| Campo | Valor de prueba |
| :--- | :--- |
| **Usuario o correo** | `dr.roberto.castaneda` o `roberto.castaneda@academicos.udg.mx` |
| **Contraseña** | `SIA_Udg2026!` |

---

## 2. Estructura Completa de Carpetas del Proyecto

```text
Sistema_Informacion_Academico/
├── .env.example                             # Plantilla global de variables de entorno (PG, Mongo, JWT, CORS)
├── .gitignore                               # Reglas de exclusión (.env*, node_modules/, dist/, .venv/)
├── README.md                                # Documentación general y guía de instalación paso a paso
│
├── database/                                # Orquestación y reglas activas de PostgreSQL (Sprint 4)
│   ├── init_postgres_master.sql             # Script maestro: ejecuta DDL + DML + Vistas + Triggers + DCL en orden
│   └── triggers_sprint4.sql                 # 3 Triggers PL/pgSQL con RAISE EXCEPTION (P0001, P0002, P0003)
│
├── Modulo_1/                                # Autenticación y Control de Acceso Basado en Roles (RBAC)
│   ├── Modulo_1_RBAC.sql                    # DDL: usuarios, roles, permisos, roles_permisos, usuarios_roles
│   ├── seeder_modulo_1.py                   # Generador Faker (es_MX) con correos únicos y hashing Bcrypt ($2b$12$)
│   ├── DML_Modulo_1.sql                     # Datos semilla (101 usuarios con Bcrypt, roles y matriz de permisos)
│   ├── Vistas_Analiticas_Modulo_1.sql       # 2 vistas KPI de usuarios activos y cobertura de permisos
│   └── DCL_Modulo_1.sql                     # Seguridad Zero Trust (rol_app_backend sin DELETE físico, rol_auditor)
│
├── Modulo_2/                                # Estructura Organizacional Multisede (Red UDG)
│   ├── Modulo_2_Estructura.sql              # DDL: campus, facultades, departamentos, programas_academicos
│   ├── seeder_modulo_2.py                   # Generador de los 15 Centros Universitarios y 155 programas UDG
│   ├── DML_Modulo_2.sql                     # Datos semilla institucionales + UPDATE masivo + transacción ACID
│   └── Vistas_Analiticas_Modulo_2.sql       # 4 vistas KPI (cobertura de posgrado y ranking con RANK() OVER)
│
├── Modulo_3/                                # Personal Docente, LGAC y Cuerpos Académicos PRODEP
│   ├── Modulo_3_Personal_Docente.sql        # DDL: lineas_investigacion, cuerpos_academicos, profesores, profesores_linea
│   ├── seeder_modulo_3.py                   # Generador de 17 LGAC, 16 cuerpos PRODEP y 31 profesores
│   ├── DML_Modulo_3.sql                     # Datos semilla docentes vinculados 1:1 con usuarios y departamentos
│   ├── Vistas_Analiticas_Modulo_3.sql       # 3 vistas KPI de plantilla docente y madurez investigadora
│   └── README.md                            # Documentación específica del Módulo 3
│
├── Modulo_4/                                # Alumnos, Matrícula, Expedientes y Becas
│   ├── Modulo_4_Alumnos_Matricula.sql       # DDL: cohortes, estudiantes, expedientes_academicos, becas_asignadas
│   ├── seeder_modulo_4.py                   # Generador con simulación Gaussiana de promedios y reglas de becas
│   ├── DML_Modulo_4.sql                     # Datos semilla (22 cohortes, 59 estudiantes/kardex, 131 becas)
│   └── Vistas_Analiticas_Modulo_4.sql       # 4 vistas KPI (retención/deserción por cohorte y resumen de becas)
│
├── Modulo_5/                                # Oferta Curricular, Grupos e Inscripciones
│   ├── DDL_Modulo_5_Oferta_Curricular.sql   # DDL: materias, prerrequisitos, ciclos_escolares, grupos_clase, inscripciones_materias
│   ├── seeder_modulo_5.py                   # Generador de 15 materias, 6 ciclos, 141 grupos y 1,606 inscripciones
│   ├── DML_Modulo_5.sql                     # Datos semilla curriculares e inscripciones históricas/activas
│   └── Vistas_Analiticas_Modulo_5.sql       # 4 vistas KPI (ocupación de aulas, aprobación y mapa de seriación)
│
├── Modulo_6/                                # Evaluaciones, Calificaciones, Actas y Evaluación Docente
│   ├── DDL_Modulo_6_Evaluaciones.sql        # DDL: tipos_evaluacion, esquemas_evaluacion, calificaciones_evaluacion, actas, eval_docentes
│   ├── seeder_modulo_6.py                   # Generador sincronizado con M5 (424 esquemas, 4,582 notas, 141 actas, 806 encuestas)
│   ├── DML_Modulo_6.sql                     # Datos semilla 100% íntegros con las llaves compuestas de inscripciones_materias
│   └── Vistas_Analiticas_Modulo_6.sql       # 4 vistas KPI (promedio ponderado con CTE, STDDEV y cierre de actas)
│
├── Modulo_7/                                # Investigación y Producción Científica (MongoDB NoSQL)
│   ├── Modulo_7_MongoDB.js                  # Creación de 3 colecciones con $jsonSchema estricto, 6 índices y 2 vistas NoSQL
│   ├── run_modulo7.ps1                      # Script automatizado de despliegue e inserción en PowerShell
│   ├── package.json                         # Scripts NPM (seed, seed:mongo, queries) y dependencias (@faker-js/faker, mongodb)
│   ├── proyectos.json                       # Semilla generada: 30 proyectos con referencias híbridas a PostgreSQL
│   ├── articulos.json                       # Semilla generada: 60 artículos con revista embebida y autores polimórficos
│   ├── propiedad.json                       # Semilla generada: 20 patentes/registros ante IMPI e INDAUTOR
│   └── src/
│       ├── config/database.js               # Cliente de conexión a MongoDB (cucei_investigacion_db)
│       ├── seeders/                         # Orquestador seed_modulo_7.js y generadores modulares con Faker es_MX
│       └── queries/kpi_investigacion.queries.js # Consultas analíticas y pipelines híbridos SQL-NoSQL
│
├── backend/                                 # API REST Híbrida en Python + FastAPI
│   ├── requirements.txt                     # Dependencias (FastAPI, Uvicorn, psycopg v3, psycopg2, PyMongo, Bcrypt, PyJWT)
│   └── app/
│       ├── main.py                          # Punto de entrada FastAPI, CORS, lifespan Mongo y montaje de los 3 routers
│       ├── core/
│       │   ├── config.py                    # Configuración centralizada desde .env (Pydantic Settings)
│       │   ├── database_pg.py               # Conexión PostgreSQL para autenticación
│       │   ├── database_mongo.py            # Cliente singleton PyMongo y healthcheck documental
│       │   ├── pg_errors.py                 # Traductor de excepciones SQL/Triggers (P0001/P0002/P0003) a respuestas HTTP
│       │   └── security.py                  # Hashing Bcrypt, firma/validación de tokens JWT HS256 y guardia Bearer
│       ├── schemas/
│       │   ├── auth.schema.py               # Modelos Pydantic de Login, Registro y Token JWT
│       │   ├── sql_crud.schema.py           # Modelos Pydantic de Estudiantes, Inscripciones y Becas
│       │   └── mongo_crud.schema.py         # Modelos Pydantic espejo del validador $jsonSchema de MongoDB
│       └── routers/
│           ├── auth.router.py               # Rutas /api/auth/register, /api/auth/login y /api/auth/me
│           ├── sql_crud.router.py           # Rutas CRUD /api/sql/estudiantes, /api/sql/inscripciones y /api/sql/becas
│           └── mongo_crud.router.py         # Rutas CRUD /api/mongo/proyectos, /api/mongo/kpis y probador $jsonSchema
│
└── frontend/                                # Interfaz Web en React 19 + Vite 6
    ├── .env.example                         # Variables VITE_API_URL y rutas de autenticación
    ├── package.json                         # Dependencias React, React Router, Axios y Lucide Icons
    ├── vite.config.js                       # Configuración del servidor de desarrollo y proxy Vite
    └── src/
        ├── App.jsx                          # Enrutador principal con rutas protegidas por sesión JWT
        ├── styles.css                       # Sistema de diseño visual (modo claro/oscuro)
        ├── context/AuthContext.jsx          # Gestión global de sesión JWT, persistencia y expiración automática
        ├── services/api.js                  # Cliente Axios con interceptor Bearer y helpers de reglas SQL/Mongo
        ├── components/                      # Componentes UI reutilizables (Modal, Tablas, Alertas, Toasts, Badges)
        └── pages/
            ├── LoginRegisterPage.jsx        # Inicio de sesión y registro con indicador de fortaleza de contraseña
            ├── InicioPage.jsx               # Panel principal con estado en vivo de PostgreSQL y MongoDB
            ├── PostgresCrudPage.jsx         # CRUD de Estudiantes/Inscripciones + Laboratorio en Vivo de Triggers 1 y 2
            └── MongoCrudPage.jsx            # CRUD de Proyectos de Investigación + Dashboard KPIs + Probador $jsonSchema
```

---

## 3. Resumen Funcional para Demostración en Vivo

1. **Autenticación Segura (`/acceso`):** Registro de cuentas con contraseña hasheada en **Bcrypt (`$2b$12$`)** e inicio de sesión por usuario o correo electrónico con emisión de token **JWT Bearer**.
2. **Control Escolar — CRUD PostgreSQL (`/escolar`):**
   - Alta, consulta filtrada, edición y eliminación de **Estudiantes** (`estudiantes`) e **Inscripciones** (`inscripciones_materias`).
   - **Laboratorio de Triggers en Vivo:** Permite detonar con un clic las reglas PL/pgSQL `trg_validar_inscripcion_grupo` (`P0001`: rechazo por alumno inactivo o grupo sin cupo) y `trg_validar_otorgamiento_beca` (`P0002`: rechazo de *Beca de Excelencia Académica* con promedio `< 8.50` o alumno inactivo), mostrando en pantalla el mensaje exacto del `RAISE EXCEPTION` devuelto por PostgreSQL.
3. **Investigación — CRUD MongoDB (`/investigacion`):**
   - Alta, consulta, actualización y baja lógica relacional (`SET NULL` en artículos y patentes derivadas) sobre `proyectos_investigacion`, manteniendo llaves híbridas hacia PostgreSQL (`id_profesor_resp_sql`, `id_departamento_sql`).
   - **Tablero de KPIs NoSQL** (`vw_kpi_financiamiento_proyectos`, `vw_kpi_produccion_cientifica_cuartil`) y **Probador en vivo del validador `$jsonSchema`** (código de error `121` de MongoDB).
