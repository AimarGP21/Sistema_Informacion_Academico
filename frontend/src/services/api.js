// ============================================================================
// SISTEMA DE INFORMACIÓN ACADÉMICA (SIA) - CUCEI / UDG
// Cliente HTTP (Axios) con token Bearer JWT
// Archivo: frontend/src/services/api.js
// ============================================================================
// Endpoints consumidos (prefijo base VITE_API_URL, por defecto http://localhost:8000/api):
//   Auth      -> /auth/login, /auth/register, /auth/me          (auth.router.py)
//   SQL       -> /sql/health, /sql/estudiantes, /sql/inscripciones (sql_crud.router.py)
//   MongoDB   -> /mongo/health, /mongo/catalogos, /mongo/kpis,
//                /mongo/proyectos, /mongo/proyectos/probar-jsonschema (mongo_crud.router.py)
// ============================================================================
import axios from 'axios';

export const API_URL = (import.meta.env.VITE_API_URL || 'http://localhost:8000/api').replace(/\/+$/, '');

const AUTH_PATHS = {
  login: import.meta.env.VITE_AUTH_LOGIN_PATH || '/auth/login',
  register: import.meta.env.VITE_AUTH_REGISTER_PATH || '/auth/register',
  me: import.meta.env.VITE_AUTH_ME_PATH || '/auth/me',
};

export const TOKEN_KEY = 'sia_cucei_token';
export const USER_KEY = 'sia_cucei_user';

const api = axios.create({
  baseURL: API_URL,
  timeout: 15000,
  headers: { 'Content-Type': 'application/json' },
});

// ----------------------------------------------------------------------------
// 1. Interceptor de petición: adjunta "Authorization: Bearer <token>"
// ----------------------------------------------------------------------------
api.interceptors.request.use((config) => {
  const token = localStorage.getItem(TOKEN_KEY);
  if (token && !config.headers.Authorization) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// ----------------------------------------------------------------------------
// 2. Interceptor de respuesta: si el backend responde 401 se cierra la sesión
// ----------------------------------------------------------------------------
let unauthorizedHandler = null;

export function setUnauthorizedHandler(handler) {
  unauthorizedHandler = handler;
}

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error.response?.status;
    if (status === 401 && !error.config?.skipAuthRedirect && unauthorizedHandler) {
      unauthorizedHandler(getErrorMessage(error));
    }
    return Promise.reject(error);
  },
);

// ----------------------------------------------------------------------------
// 3. Traducción de errores (FastAPI: detail string | lista Pydantic 422)
// ----------------------------------------------------------------------------
export function getErrorMessage(error, fallback = 'Ocurrió un error inesperado.') {
  if (!error) return fallback;

  if (error.response) {
    const { status, data } = error.response;
    const detail = data?.detail ?? data?.message ?? data?.error;

    if (typeof detail === 'string' && detail.trim()) return detail;

    if (Array.isArray(detail) && detail.length) {
      return detail
        .map((item) => {
          const campo = Array.isArray(item.loc) ? item.loc.filter((p) => p !== 'body').join('.') : '';
          const msg = String(item.msg || 'valor inválido').replace(/^Value error, /, '');
          return campo ? `${campo}: ${msg}` : msg;
        })
        .join(' · ');
    }

    if (status === 404) return 'Recurso no encontrado en el servidor (404).';
    if (status >= 500) return `Error interno del servidor (${status}).`;
    return `La petición falló con estado HTTP ${status}.`;
  }

  if (error.code === 'ECONNABORTED') return 'El servidor tardó demasiado en responder (timeout).';
  if (error.request) {
    return `No hay conexión con el backend en ${API_URL}. Verifica que FastAPI esté corriendo.`;
  }
  return error.message || fallback;
}

/** Extrae el nombre del trigger del mensaje RAISE EXCEPTION: "OPERACIÓN RECHAZADA [trg_x]: ..." */
export function extractRuleName(message) {
  const match = /\[([^\]]+)\]/.exec(message || '');
  return match ? match[1] : null;
}

/** Quita el prefijo "OPERACIÓN RECHAZADA [regla]:" para mostrar solo el motivo. */
export function stripRulePrefix(message) {
  return String(message || '')
    .replace(/^OPERACI[ÓO]N RECHAZADA\s*(\[[^\]]+\])?\s*(\([^)]*\))?\s*:\s*/i, '')
    .trim();
}

/** Decodifica el payload de un JWT (sin validar firma; la validación la hace el backend). */
export function decodeJwt(token) {
  try {
    const payload = token.split('.')[1];
    const base64 = payload.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const json = decodeURIComponent(
      atob(padded)
        .split('')
        .map((c) => `%${`00${c.charCodeAt(0).toString(16)}`.slice(-2)}`)
        .join(''),
    );
    return JSON.parse(json);
  } catch {
    return null;
  }
}

/** Limpia parámetros vacíos antes de enviarlos como query string. */
function cleanParams(params = {}) {
  return Object.fromEntries(
    Object.entries(params).filter(([, v]) => v !== '' && v !== null && v !== undefined),
  );
}

// ----------------------------------------------------------------------------
// 4. Autenticación JWT (Bcrypt en backend)
// ----------------------------------------------------------------------------
function extractToken(data) {
  return data?.access_token || data?.token || data?.accessToken || null;
}

export const authApi = {
  /**
   * Login con usuario o correo. Envía JSON {username_or_email, password} alineado con auth.schema.py;
   * si el backend usa OAuth2PasswordRequestForm (form-urlencoded) y responde 422, reintenta en ese formato.
   */
  async login({ username, password }) {
    let data;
    try {
      ({ data } = await api.post(
        AUTH_PATHS.login,
        { username_or_email: username, password },
        { skipAuthRedirect: true },
      ));
    } catch (error) {
      if (error.response?.status !== 422) throw error;
      const form = new URLSearchParams({ username, password });
      ({ data } = await api.post(AUTH_PATHS.login, form, {
        skipAuthRedirect: true,
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      }));
    }

    const token = extractToken(data);
    if (!token) throw new Error('El backend no devolvió un access_token en la respuesta de login.');
    return { token, user: data?.user || data?.usuario || null };
  },

  async register({ username, email, password }) {
    const { data } = await api.post(
      AUTH_PATHS.register,
      { username, email, password },
      { skipAuthRedirect: true },
    );
    return { token: extractToken(data), user: data?.user || data?.usuario || data || null };
  },

  async me(token) {
    const { data } = await api.get(AUTH_PATHS.me, {
      skipAuthRedirect: true,
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    });
    return data;
  },
};

// ----------------------------------------------------------------------------
// 5. PostgreSQL (Módulos 4 y 5): estudiantes e inscripciones_materias
// ----------------------------------------------------------------------------
export const sqlApi = {
  health: () => api.get('/sql/health', { skipAuthRedirect: true }).then((r) => r.data),

  listEstudiantes: (params) => api.get('/sql/estudiantes', { params: cleanParams(params) }).then((r) => r.data),
  getEstudiante: (id) => api.get(`/sql/estudiantes/${id}`).then((r) => r.data),
  createEstudiante: (payload) => api.post('/sql/estudiantes', payload).then((r) => r.data),
  updateEstudiante: (id, payload) => api.patch(`/sql/estudiantes/${id}`, payload).then((r) => r.data),
  deleteEstudiante: (id) => api.delete(`/sql/estudiantes/${id}`).then((r) => r.data),

  listInscripciones: (params) =>
    api.get('/sql/inscripciones', { params: cleanParams(params) }).then((r) => r.data),
  createInscripcion: (payload) => api.post('/sql/inscripciones', payload).then((r) => r.data),
  updateInscripcion: (idEstudiante, idGrupo, payload) =>
    api.patch(`/sql/inscripciones/${idEstudiante}/${idGrupo}`, payload).then((r) => r.data),
  deleteInscripcion: (idEstudiante, idGrupo) =>
    api.delete(`/sql/inscripciones/${idEstudiante}/${idGrupo}`).then((r) => r.data),

  listBecas: (params) => api.get('/sql/becas', { params: cleanParams(params) }).then((r) => r.data),
  candidatosBecaTrigger: () => api.get('/sql/becas/candidatos-trigger').then((r) => r.data),
  createBeca: (payload) => api.post('/sql/becas', payload).then((r) => r.data),
  deleteBeca: (idBeca) => api.delete(`/sql/becas/${idBeca}`).then((r) => r.data),

  // Portal del alumno: solo sus propios datos (el backend lo identifica por el JWT)
  miExpediente: () => api.get('/sql/mi-expediente').then((r) => r.data),
};

// ----------------------------------------------------------------------------
// 6. MongoDB (Módulo 7): proyectos_investigacion + KPIs
// ----------------------------------------------------------------------------
export const mongoApi = {
  health: () => api.get('/mongo/health', { skipAuthRedirect: true }).then((r) => r.data),
  catalogos: () => api.get('/mongo/catalogos').then((r) => r.data),
  kpis: () => api.get('/mongo/kpis').then((r) => r.data),

  listProyectos: (params) => api.get('/mongo/proyectos', { params: cleanParams(params) }).then((r) => r.data),
  getProyecto: (id) => api.get(`/mongo/proyectos/${encodeURIComponent(id)}`).then((r) => r.data),
  createProyecto: (payload) => api.post('/mongo/proyectos', payload).then((r) => r.data),
  updateProyecto: (id, payload) =>
    api.patch(`/mongo/proyectos/${encodeURIComponent(id)}`, payload).then((r) => r.data),
  deleteProyecto: (id) => api.delete(`/mongo/proyectos/${encodeURIComponent(id)}`).then((r) => r.data),

  probarJsonSchema: (documento) => api.post('/mongo/proyectos/probar-jsonschema', documento).then((r) => r.data),

  // Artículos científicos: solo lectura, búsqueda por DOI / título / revista
  listArticulos: (params) => api.get('/mongo/articulos', { params: cleanParams(params) }).then((r) => r.data),
};

export default api;
