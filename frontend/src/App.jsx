// ============================================================================
// SISTEMA DE INFORMACIÓN ACADÉMICA (SIA) - CUCEI / UDG
// Componente raíz: rutas, sesión JWT, tema y layout principal
// Archivo: frontend/src/App.jsx
// ============================================================================
import { BrowserRouter, Link, Navigate, NavLink, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { Clock, House, LogOut } from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext.jsx';
import { Brand, IconButton, ThemeProvider, ThemeToggle, ToastProvider } from './components/ui.jsx';
import { MODULOS, rutaApartado, vistaActiva } from './components/modulos.js';
import InicioPage from './pages/InicioPage.jsx';
import LoginRegisterPage from './pages/LoginRegisterPage.jsx';
import PostgresCrudPage from './pages/PostgresCrudPage.jsx';
import MongoCrudPage from './pages/MongoCrudPage.jsx';

function RutaProtegida() {
  const { isAuthenticated } = useAuth();
  const location = useLocation();
  if (!isAuthenticated) return <Navigate to="/login" replace state={{ from: location }} />;
  return <Outlet />;
}

function tiempoRestante(exp) {
  if (!exp) return null;
  const min = Math.max(0, Math.round((exp * 1000 - Date.now()) / 60000));
  if (min < 60) return `${min} min`;
  return min % 60 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${min / 60} h`;
}

function MenuPrincipal() {
  const location = useLocation();
  const vista = new URLSearchParams(location.search).get('vista');

  return (
    <nav className="nav" aria-label="Menú principal">
      <NavLink to="/inicio" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`} title="Inicio">
        <span className="tile-icon tone-stone">
          <House size={15} strokeWidth={1.8} />
        </span>
        <span className="nav-label">Inicio</span>
      </NavLink>

      {MODULOS.map((modulo) => (
        <div key={modulo.key} className="nav-group" role="group" aria-labelledby={`nav-${modulo.key}`}>
          <span className="nav-section" id={`nav-${modulo.key}`}>
            <i className={`eyebrow-dot tone-${modulo.tone}`} aria-hidden="true" />
            {modulo.titulo}
          </span>
          {modulo.apartados.map((apartado) => {
            const Icono = apartado.icon;
            const activo = location.pathname === modulo.ruta && vistaActiva(modulo, vista) === apartado.vista;
            return (
              <Link
                key={apartado.vista}
                to={rutaApartado(modulo, apartado)}
                className={`nav-link ${activo ? 'active' : ''}`}
                aria-current={activo ? 'page' : undefined}
                title={apartado.titulo}
              >
                <span className={`tile-icon tone-${apartado.tone}`}>
                  <Icono size={15} strokeWidth={1.8} />
                </span>
                <span className="nav-label">{apartado.titulo}</span>
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}

function Layout() {
  const { user, logout, tokenPayload } = useAuth();
  const nombre = user?.username || user?.email || 'usuario';
  const roles = Array.isArray(user?.roles) ? user.roles : [];

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <Link to="/inicio" className="brand-link" aria-label="SIA CUCEI, ir al inicio">
          <Brand />
        </Link>

        <MenuPrincipal />

        <div className="sidebar-footer">
          <div className="session-card">
            <div className="session-user">
              <span className="avatar" aria-hidden="true">
                {nombre.slice(0, 1).toUpperCase()}
              </span>
              <div className="session-info">
                <strong title={nombre}>{nombre}</strong>
                <span>{roles.length ? roles.join(', ') : 'Sesión activa'}</span>
              </div>
            </div>
            <div className="session-meta">
              <span title={tokenPayload?.exp ? `La sesión expira en ${tiempoRestante(tokenPayload.exp)}` : undefined}>
                {tokenPayload?.exp && (
                  <>
                    <Clock size={13} strokeWidth={1.8} aria-hidden="true" />
                    <span className="sr-only">La sesión expira en</span>
                    {tiempoRestante(tokenPayload.exp)}
                  </>
                )}
              </span>
              <div className="session-actions">
                <ThemeToggle />
                <IconButton icon={LogOut} label="Cerrar sesión" onClick={() => logout()} />
              </div>
            </div>
          </div>
        </div>
      </aside>

      <main className="main">
        <Outlet />
      </main>
    </div>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <BrowserRouter>
        <AuthProvider>
          <ToastProvider>
            <Routes>
              <Route path="/login" element={<LoginRegisterPage />} />
              <Route element={<RutaProtegida />}>
                <Route element={<Layout />}>
                  <Route path="/inicio" element={<InicioPage />} />
                  <Route path="/postgres" element={<PostgresCrudPage />} />
                  <Route path="/mongo" element={<MongoCrudPage />} />
                </Route>
              </Route>
              <Route path="*" element={<Navigate to="/inicio" replace />} />
            </Routes>
          </ToastProvider>
        </AuthProvider>
      </BrowserRouter>
    </ThemeProvider>
  );
}
