// ============================================================================
// SISTEMA DE INFORMACIÓN ACADÉMICA (SIA) - CUCEI / UDG
// Contexto global de sesión JWT
// Archivo: frontend/src/context/AuthContext.jsx
// ============================================================================
// - Persiste el access_token en localStorage y lo restaura al recargar.
// - Cierra la sesión automáticamente cuando el token expira (claim "exp")
//   o cuando cualquier endpoint protegido responde 401.
// ============================================================================
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { authApi, decodeJwt, setUnauthorizedHandler, TOKEN_KEY, USER_KEY } from '../services/api.js';

const AuthContext = createContext(null);

function tokenExpirado(token) {
  const payload = decodeJwt(token);
  if (!payload?.exp) return false;
  return Date.now() >= payload.exp * 1000;
}

function usuarioDesdeToken(token) {
  const payload = decodeJwt(token) || {};
  return {
    username: payload.username || payload.sub || payload.email || 'usuario',
    email: payload.email || null,
    roles: payload.roles || (payload.rol ? [payload.rol] : []),
    id_usuario: payload.id_usuario || payload.user_id || null,
  };
}

function leerSesionGuardada() {
  const token = localStorage.getItem(TOKEN_KEY);
  if (!token || tokenExpirado(token)) {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    return { token: null, user: null };
  }
  let user = null;
  try {
    user = JSON.parse(localStorage.getItem(USER_KEY) || 'null');
  } catch {
    user = null;
  }
  return { token, user: user || usuarioDesdeToken(token) };
}

export function AuthProvider({ children }) {
  const [{ token, user }, setSesion] = useState(leerSesionGuardada);
  const [avisoSesion, setAvisoSesion] = useState(null);

  const guardarSesion = useCallback((nuevoToken, datosUsuario) => {
    const usuario = { ...usuarioDesdeToken(nuevoToken), ...(datosUsuario || {}) };
    localStorage.setItem(TOKEN_KEY, nuevoToken);
    localStorage.setItem(USER_KEY, JSON.stringify(usuario));
    setSesion({ token: nuevoToken, user: usuario });
    setAvisoSesion(null);
    return usuario;
  }, []);

  const logout = useCallback((motivo = null) => {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    setSesion({ token: null, user: null });
    setAvisoSesion(motivo);
  }, []);

  const login = useCallback(
    async (credenciales) => {
      const { token: nuevoToken, user: datos } = await authApi.login(credenciales);
      let perfil = datos;
      if (!perfil) {
        try {
          perfil = await authApi.me(nuevoToken);
        } catch {
          perfil = null; // /auth/me es opcional: se usan los claims del JWT
        }
      }
      return guardarSesion(nuevoToken, perfil);
    },
    [guardarSesion],
  );

  const register = useCallback(
    async ({ username, email, password }) => {
      const resultado = await authApi.register({ username, email, password });
      if (resultado.token) return guardarSesion(resultado.token, resultado.user);
      // Si el registro no devuelve token, se inicia sesión con las credenciales recién creadas
      return login({ username, password });
    },
    [guardarSesion, login],
  );

  // Cerrar sesión cuando el backend responde 401 en un endpoint protegido
  useEffect(() => {
    setUnauthorizedHandler((mensaje) => {
      logout(mensaje || 'Tu sesión expiró o el token fue rechazado. Inicia sesión nuevamente.');
    });
    return () => setUnauthorizedHandler(null);
  }, [logout]);

  // Programar el cierre automático al expirar el token
  useEffect(() => {
    if (!token) return undefined;
    const exp = decodeJwt(token)?.exp;
    if (!exp) return undefined;
    const restante = exp * 1000 - Date.now();
    if (restante <= 0) {
      logout('Tu sesión expiró. Inicia sesión nuevamente.');
      return undefined;
    }
    const timer = setTimeout(
      () => logout('Tu sesión expiró. Inicia sesión nuevamente.'),
      Math.min(restante, 2 ** 31 - 1),
    );
    return () => clearTimeout(timer);
  }, [token, logout]);

  const value = useMemo(
    () => ({
      token,
      user,
      isAuthenticated: Boolean(token),
      tokenPayload: token ? decodeJwt(token) : null,
      avisoSesion,
      limpiarAviso: () => setAvisoSesion(null),
      login,
      register,
      logout,
    }),
    [token, user, avisoSesion, login, register, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth() debe usarse dentro de <AuthProvider>.');
  return ctx;
}
