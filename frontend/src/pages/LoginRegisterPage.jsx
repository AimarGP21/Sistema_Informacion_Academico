// ============================================================================
// SISTEMA DE INFORMACIÓN ACADÉMICA (SIA) - CUCEI / UDG
// Pantalla de Inicio de Sesión y Registro (JWT + Bcrypt en backend)
// Archivo: frontend/src/pages/LoginRegisterPage.jsx
// ============================================================================
import { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight, Eye, EyeOff, ServerCog, ShieldAlert } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { API_URL, getErrorMessage } from '../services/api.js';
import { Alert, Brand, Field, IconButton, Spinner, ThemeToggle } from '../components/ui.jsx';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USERNAME_RE = /^[A-Za-z0-9._-]{3,50}$/;

function validarLogin({ username, password }) {
  const e = {};
  if (!username.trim()) e.username = 'Escribe tu usuario o correo.';
  if (!password) e.password = 'Escribe tu contraseña.';
  return e;
}

function validarRegistro({ username, email, password, confirm }) {
  const e = {};
  if (!USERNAME_RE.test(username.trim()))
    e.username = 'De 3 a 50 caracteres: letras, números, punto, guion o guion bajo.';
  if (!EMAIL_RE.test(email.trim())) e.email = 'Revisa el formato del correo.';
  if (password.length < 8) e.password = 'Usa al menos 8 caracteres.';
  else if (!/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/\d/.test(password))
    e.password = 'Incluye una mayúscula, una minúscula y un número.';
  if (confirm !== password) e.confirm = 'Las contraseñas no coinciden.';
  return e;
}

function fuerzaPassword(pwd) {
  let score = 0;
  if (pwd.length >= 8) score++;
  if (pwd.length >= 12) score++;
  if (/[A-Z]/.test(pwd) && /[a-z]/.test(pwd)) score++;
  if (/\d/.test(pwd)) score++;
  if (/[^A-Za-z0-9]/.test(pwd)) score++;
  return Math.min(score, 4);
}

const FUERZA_LABEL = ['Muy débil', 'Débil', 'Aceptable', 'Buena', 'Sólida'];

const INDICE = [
  ['Control escolar', 'Estudiantes e inscripciones sobre PostgreSQL.'],
  ['Investigación', 'Proyectos, artículos y propiedad intelectual en MongoDB.'],
  ['Reglas vivas', 'Triggers que validan cada movimiento antes de guardarlo.'],
];

export default function LoginRegisterPage() {
  const { isAuthenticated, login, register, avisoSesion, limpiarAviso } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const desde = location.state?.from;
  const destino = desde?.pathname ? `${desde.pathname}${desde.search || ''}` : '/inicio';

  const [modo, setModo] = useState('login');
  const [form, setForm] = useState({ username: '', email: '', password: '', confirm: '' });
  const [errores, setErrores] = useState({});
  const [errorServidor, setErrorServidor] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [verPassword, setVerPassword] = useState(false);

  if (isAuthenticated) return <Navigate to={destino} replace />;

  const cambiar = (campo) => (e) => {
    setForm((f) => ({ ...f, [campo]: e.target.value }));
    setErrores((er) => ({ ...er, [campo]: undefined }));
    setErrorServidor('');
  };

  const cambiarModo = (nuevo) => {
    setModo(nuevo);
    setErrores({});
    setErrorServidor('');
    limpiarAviso();
  };

  const enviar = async (e) => {
    e.preventDefault();
    const v = modo === 'login' ? validarLogin(form) : validarRegistro(form);
    setErrores(v);
    if (Object.keys(v).length) return;

    setEnviando(true);
    setErrorServidor('');
    try {
      if (modo === 'login') {
        await login({ username: form.username.trim(), password: form.password });
      } else {
        await register({ username: form.username.trim(), email: form.email.trim(), password: form.password });
      }
      navigate(destino, { replace: true });
    } catch (err) {
      setErrorServidor(getErrorMessage(err));
    } finally {
      setEnviando(false);
    }
  };

  const fuerza = fuerzaPassword(form.password);
  const esLogin = modo === 'login';

  return (
    <div className="auth-screen">
      <section className="auth-aside" aria-label="Presentación">
        <Brand />

        <div className="auth-hero">
          <h1>
            La vida académica del CUCEI, <em>en orden.</em>
          </h1>
          <p>
            Un solo lugar para consultar y mantener la información escolar y la producción científica, con reglas que
            cuidan la integridad de cada registro.
          </p>
          <ol className="auth-index">
            {INDICE.map(([titulo, texto], i) => (
              <li key={titulo}>
                <b>{String(i + 1).padStart(2, '0')}</b>
                <strong>{titulo}</strong>
                <span>{texto}</span>
              </li>
            ))}
          </ol>
        </div>

        <div className="auth-preview" aria-hidden="true">
          <div className="preview-card a">
            <div className="pc-head">
              <ShieldAlert size={15} strokeWidth={2} /> Inscripción rechazada
            </div>
            <code>trg_validar_inscripcion_grupo</code>
            <p>Sobrecupo en el grupo D02: cupo de 30 alumnos alcanzado.</p>
          </div>
          <div className="preview-card b">
            <span className="pc-label">Presupuesto de investigación</span>
            <span className="pc-value">$4.38 M</span>
            <div className="preview-bars">
              {[38, 62, 45, 80, 56, 92, 70].map((h, i) => (
                <i key={i} style={{ height: `${h}%` }} />
              ))}
            </div>
          </div>
        </div>

        <p className="auth-footer">Universidad de Guadalajara · Centro Universitario de Ciencias Exactas e Ingenierías</p>
      </section>

      <section className="auth-main">
        <ThemeToggle />

        <div className="auth-panel">
          <div>
            <h2>{esLogin ? 'Inicia sesión' : 'Crea tu cuenta'}</h2>
            <p className="lead">
              {esLogin
                ? 'Usa tu usuario institucional o tu correo.'
                : 'Tu contraseña se guarda cifrada; nadie más puede leerla.'}
            </p>
          </div>

          <div className="segmented" role="tablist" aria-label="Tipo de acceso">
            <button role="tab" aria-selected={esLogin} onClick={() => cambiarModo('login')}>
              Ya tengo cuenta
            </button>
            <button role="tab" aria-selected={!esLogin} onClick={() => cambiarModo('registro')}>
              Soy nuevo
            </button>
          </div>

          <form onSubmit={enviar} noValidate className="form-stack">
            {avisoSesion && <Alert tone="warn">{avisoSesion}</Alert>}
            {errorServidor && <Alert tone="error">{errorServidor}</Alert>}

            <Field label={esLogin ? 'Usuario o correo' : 'Usuario'} error={errores.username}>
              <input
                autoFocus
                autoComplete="username"
                value={form.username}
                onChange={cambiar('username')}
                placeholder={esLogin ? 'usuario o nombre@udg.mx' : 'gustavo.bonilla'}
              />
            </Field>

            {!esLogin && (
              <Field label="Correo electrónico" error={errores.email}>
                <input
                  type="email"
                  autoComplete="email"
                  value={form.email}
                  onChange={cambiar('email')}
                  placeholder="nombre@alumnos.udg.mx"
                />
              </Field>
            )}

            <Field label="Contraseña" error={errores.password}>
              <div className="input-group">
                <input
                  type={verPassword ? 'text' : 'password'}
                  autoComplete={esLogin ? 'current-password' : 'new-password'}
                  value={form.password}
                  onChange={cambiar('password')}
                  placeholder="Tu contraseña"
                />
                <IconButton
                  icon={verPassword ? EyeOff : Eye}
                  label={verPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                  onClick={() => setVerPassword((v) => !v)}
                />
              </div>
            </Field>

            {!esLogin && (
              <>
                {form.password && (
                  <div className="strength" aria-live="polite">
                    <div className="strength-bar">
                      {[0, 1, 2, 3].map((i) => (
                        <span key={i} className={i < fuerza ? `on s${fuerza}` : ''} />
                      ))}
                    </div>
                    <span>{FUERZA_LABEL[fuerza]}</span>
                  </div>
                )}
                <Field label="Confirma la contraseña" error={errores.confirm}>
                  <input
                    type={verPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={form.confirm}
                    onChange={cambiar('confirm')}
                    placeholder="Repite tu contraseña"
                  />
                </Field>
              </>
            )}

            <button className="btn btn-primary btn-lg btn-block" type="submit" disabled={enviando}>
              {enviando ? <Spinner small /> : null}
              {esLogin ? 'Entrar' : 'Crear cuenta'}
              {!enviando && <ArrowRight size={16} strokeWidth={2} />}
            </button>
          </form>

          <p className="auth-api">
            <ServerCog size={14} strokeWidth={1.8} /> Servidor: <code>{API_URL}</code>
          </p>
        </div>
      </section>
    </div>
  );
}
