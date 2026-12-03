// ============================================================================
// SIA CUCEI - Componentes de interfaz compartidos
// Tema (claro / oscuro), Toasts, Modal, Badge, Alert, Field, Pagination...
// ============================================================================
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  Info,
  Inbox,
  Moon,
  RotateCw,
  Search,
  Sun,
  TriangleAlert,
  X,
} from 'lucide-react';

// ----------------------------------------------------------------------------
// Etiquetas legibles para los catálogos de la base de datos
// ----------------------------------------------------------------------------
const LABELS = {
  activo: 'Activo',
  baja_temporal: 'Baja temporal',
  baja_definitiva: 'Baja definitiva',
  egresado: 'Egresado',
  inscrito: 'Inscrito',
  baja_voluntaria: 'Baja voluntaria',
  acreditado: 'Acreditado',
  no_acreditado: 'No acreditado',
  EN_REVISION: 'En revisión',
  APROBADO: 'Aprobado',
  EN_EJECUCION: 'En ejecución',
  CONCLUIDO: 'Concluido',
  CANCELADO: 'Cancelado',
  INTERNO_UDG: 'Interno UdeG',
  CONAHCYT: 'CONAHCYT',
  PRODEP: 'PRODEP',
  INDUSTRIA: 'Industria',
  RECURSOS_PROPIOS: 'Recursos propios',
  EN_TRAMITE: 'En trámite',
  OTORGADA: 'Otorgada',
  OTORGADO: 'Otorgado',
  MODELO_UTILIDAD: 'Modelo de utilidad',
  DISENO_INDUSTRIAL: 'Diseño industrial',
  DERECHO_AUTOR: 'Derecho de autor',
};

export function label(value) {
  if (value === null || value === undefined || value === '') return '—';
  if (LABELS[value]) return LABELS[value];
  const texto = String(value).replaceAll('_', ' ').toLowerCase();
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

// ----------------------------------------------------------------------------
// Marca
// ----------------------------------------------------------------------------
export function Brand() {
  return (
    <div className="brand">
      <span className="brand-mark" aria-hidden="true">
        SIA
      </span>
      <div className="brand-text">
        <strong>SIA</strong>
        <span>Universidad de Guadalajara</span>
      </div>
    </div>
  );
}

// ----------------------------------------------------------------------------
// Tema claro / oscuro
// ----------------------------------------------------------------------------
const THEME_KEY = 'sia_cucei_theme';
const ThemeContext = createContext({ theme: 'light', toggle: () => {} });

export function ThemeProvider({ children }) {
  const [theme, setTheme] = useState(() => localStorage.getItem(THEME_KEY) || 'light');

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem(THEME_KEY, theme);
  }, [theme]);

  const value = useMemo(
    () => ({ theme, toggle: () => setTheme((t) => (t === 'light' ? 'dark' : 'light')) }),
    [theme],
  );
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function ThemeToggle({ className = '' }) {
  const { theme, toggle } = useContext(ThemeContext);
  const oscuro = theme === 'dark';
  return (
    <IconButton
      className={className}
      label={oscuro ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
      onClick={toggle}
      icon={oscuro ? Sun : Moon}
    />
  );
}

// ----------------------------------------------------------------------------
// Toasts (notificaciones)
// ----------------------------------------------------------------------------
const ToastContext = createContext(null);
const TOAST_ICON = { success: CircleCheck, error: CircleAlert, info: Info };

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const idRef = useRef(0);

  const remove = useCallback((id) => setToasts((t) => t.filter((x) => x.id !== id)), []);

  const push = useCallback(
    (type, message, title) => {
      const id = ++idRef.current;
      setToasts((t) => [...t.slice(-3), { id, type, message, title }]);
      setTimeout(() => remove(id), type === 'error' ? 7000 : 4200);
    },
    [remove],
  );

  const value = useMemo(
    () => ({
      success: (m, t) => push('success', m, t),
      error: (m, t) => push('error', m, t),
      info: (m, t) => push('info', m, t),
    }),
    [push],
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="toast-stack" role="status" aria-live="polite">
        {toasts.map((t) => {
          const Icono = TOAST_ICON[t.type];
          return (
            <div key={t.id} className={`toast toast-${t.type}`}>
              <span className="toast-icon">
                <Icono size={16} strokeWidth={2} />
              </span>
              <div className="toast-body">
                {t.title && <strong>{t.title}</strong>}
                <span>{t.message}</span>
              </div>
              <button className="toast-close" onClick={() => remove(t.id)} aria-label="Cerrar notificación">
                <X size={14} />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast() debe usarse dentro de <ToastProvider>.');
  return ctx;
}

// ----------------------------------------------------------------------------
// Botones
// ----------------------------------------------------------------------------
export function IconButton({ icon: Icono, label: texto, onClick, disabled, tone, className = '', size = 16, spin }) {
  return (
    <button
      type="button"
      className={`icon-btn ${tone ? `icon-btn-${tone}` : ''} ${className}`}
      onClick={onClick}
      disabled={disabled}
      aria-label={texto}
      title={texto}
    >
      <Icono size={size} strokeWidth={1.8} className={spin ? 'spin' : undefined} />
    </button>
  );
}

export function RefreshButton({ onClick, loading, label: texto = 'Actualizar' }) {
  return <IconButton icon={RotateCw} label={texto} onClick={onClick} disabled={loading} spin={loading} />;
}

// ----------------------------------------------------------------------------
// Modal
// ----------------------------------------------------------------------------
export function Modal({ open, title, subtitle, onClose, children, footer, size = 'md' }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === 'Escape' && onClose?.();
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className={`modal modal-${size}`} role="dialog" aria-modal="true" aria-label={title}>
        <header className="modal-header">
          <div>
            <h3>{title}</h3>
            {subtitle && <p className="modal-kicker">{subtitle}</p>}
          </div>
          <IconButton icon={X} label="Cerrar" onClick={onClose} />
        </header>
        <div className="modal-body">{children}</div>
        {footer && <footer className="modal-footer">{footer}</footer>}
      </div>
    </div>
  );
}

export function ConfirmDialog({ open, title, message, confirmText = 'Eliminar', onConfirm, onCancel, busy }) {
  return (
    <Modal
      open={open}
      title={title}
      subtitle="Confirmar acción"
      onClose={onCancel}
      size="sm"
      footer={
        <>
          <button className="btn btn-ghost" onClick={onCancel} disabled={busy}>
            Cancelar
          </button>
          <button className="btn btn-danger" onClick={onConfirm} disabled={busy}>
            {busy && <Spinner small />} {confirmText}
          </button>
        </>
      }
    >
      <p className="confirm-text">{message}</p>
    </Modal>
  );
}

// ----------------------------------------------------------------------------
// Estados, etiquetas y avisos
// ----------------------------------------------------------------------------
export function Spinner({ small = false }) {
  return <span className={`spinner ${small ? 'spinner-sm' : ''}`} aria-hidden="true" />;
}

const BADGE_TONES = {
  activo: 'sage',
  inscrito: 'sky',
  acreditado: 'sage',
  no_acreditado: 'peach',
  baja_voluntaria: 'butter',
  baja_temporal: 'butter',
  baja_definitiva: 'peach',
  egresado: 'lilac',
  EN_REVISION: 'butter',
  APROBADO: 'sky',
  EN_EJECUCION: 'sage',
  CONCLUIDO: 'lilac',
  CANCELADO: 'peach',
};

export function Badge({ value, tone, children }) {
  const t = tone || BADGE_TONES[value] || 'stone';
  return <span className={`badge tone-${t}`}>{children ?? label(value)}</span>;
}

export function StatusDot({ state, label: texto }) {
  return (
    <span className={`status-pill status-${state}`}>
      <i aria-hidden="true" />
      {texto}
    </span>
  );
}

const ALERT_ICON = { info: Info, warn: TriangleAlert, error: CircleAlert, success: CircleCheck };

export function Alert({ tone = 'info', children, action, className = '' }) {
  const Icono = ALERT_ICON[tone] || Info;
  return (
    <div className={`alert alert-${tone} ${className}`} role={tone === 'error' ? 'alert' : undefined}>
      <Icono size={17} strokeWidth={1.9} className="alert-icon" />
      <div className="alert-body">{children}</div>
      {action}
    </div>
  );
}

export function ErrorBanner({ message, onRetry }) {
  if (!message) return null;
  return (
    <Alert
      tone="error"
      action={
        onRetry && (
          <button className="btn btn-ghost btn-sm" onClick={onRetry}>
            Reintentar
          </button>
        )
      }
    >
      {message}
    </Alert>
  );
}

export function Field({ label: texto, error, hint, children, required, className = '' }) {
  return (
    <label className={`field ${error ? 'field-error' : ''} ${className}`}>
      <span className="field-label">
        {texto}
        {required && <em aria-hidden="true">*</em>}
      </span>
      {children}
      {error ? <span className="field-msg error">{error}</span> : hint ? <span className="field-msg">{hint}</span> : null}
    </label>
  );
}

export function SearchField({ value, onChange, placeholder, label: texto }) {
  return (
    <div className="search-field">
      <Search size={16} strokeWidth={1.8} aria-hidden="true" />
      <input type="search" value={value} onChange={onChange} placeholder={placeholder} aria-label={texto || placeholder} />
    </div>
  );
}

export function Pagination({ page, pageSize, count, onPage, onPageSize, loading }) {
  const desde = count ? page * pageSize + 1 : 0;
  const hasta = page * pageSize + count;
  return (
    <div className="pagination">
      <span className="pagination-info">
        {count ? (
          <>
            Mostrando <strong>{desde}</strong>–<strong>{hasta}</strong>
          </>
        ) : (
          'Sin resultados en esta página'
        )}
      </span>
      <div className="pagination-controls">
        <label className="pagination-size">
          <span>Filas</span>
          <select value={pageSize} onChange={(e) => onPageSize(Number(e.target.value))} aria-label="Registros por página">
            {[10, 25, 50, 100].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <div className="pager">
          <IconButton icon={ChevronLeft} label="Página anterior" onClick={() => onPage(page - 1)} disabled={page === 0 || loading} />
          <span className="pager-current">{page + 1}</span>
          <IconButton
            icon={ChevronRight}
            label="Página siguiente"
            onClick={() => onPage(page + 1)}
            disabled={count < pageSize || loading}
          />
        </div>
      </div>
    </div>
  );
}

export function EmptyState({ title, children, icon: Icono = Inbox }) {
  return (
    <div className="empty-state">
      <span className="empty-icon">
        <Icono size={20} strokeWidth={1.6} />
      </span>
      <strong>{title}</strong>
      {children && <p>{children}</p>}
    </div>
  );
}

export function TableLoading({ text }) {
  return (
    <div className="table-loading">
      <Spinner /> {text}
    </div>
  );
}

// ----------------------------------------------------------------------------
// Formatos
// ----------------------------------------------------------------------------
export const fmtMoney = (n) =>
  new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 2 }).format(Number(n || 0));

export const fmtMoneyShort = (n) => {
  const v = Number(n || 0);
  if (Math.abs(v) >= 1_000_000) return `$${(v / 1_000_000).toLocaleString('es-MX', { maximumFractionDigits: 2 })} M`;
  if (Math.abs(v) >= 1_000) return `$${(v / 1_000).toLocaleString('es-MX', { maximumFractionDigits: 1 })} k`;
  return fmtMoney(v);
};

export const fmtNumber = (n) => new Intl.NumberFormat('es-MX').format(Number(n || 0));

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

export function fmtDate(value) {
  if (!value) return '—';
  const iso = String(value).slice(0, 10);
  const [y, m, d] = iso.split('-');
  if (!y || !m || !d) return String(value);
  return `${Number(d)} ${MESES[Number(m) - 1] ?? m} ${y}`;
}

export const toDateInput = (value) => (value ? String(value).slice(0, 10) : '');

/** Hook: valor con retardo (para búsquedas mientras se escribe). */
export function useDebounced(value, delay = 350) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return debounced;
}
