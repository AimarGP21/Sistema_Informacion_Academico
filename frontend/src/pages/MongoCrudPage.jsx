// ============================================================================
// SISTEMA DE INFORMACIÓN ACADÉMICA (SIA) - CUCEI / UDG
// CRUD MongoDB (Módulo 7) + KPIs de investigación + Probador $jsonSchema
// Archivo: frontend/src/pages/MongoCrudPage.jsx
// ============================================================================
// Backend: backend/app/routers/mongo_crud.router.py  (prefijo /api/mongo)
//   - proyectos_investigacion -> tabla + modal con validaciones espejo de $jsonSchema
//   - /kpis                    -> tarjetas y gráficas de métricas
//   - /proyectos/probar-jsonschema -> demostración en vivo del rechazo (código 121)
// ============================================================================
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Award,
  ChartColumn,
  Check,
  CircleAlert,
  FileText,
  FolderKanban,
  Pencil,
  Play,
  Plus,
  SearchX,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import { extractRuleName, getErrorMessage, mongoApi, stripRulePrefix } from '../services/api.js';
import { MODULO_INVESTIGACION, vistaActiva } from '../components/modulos.js';
import {
  Badge,
  ConfirmDialog,
  EmptyState,
  ErrorBanner,
  Field,
  IconButton,
  Modal,
  Pagination,
  RefreshButton,
  SearchField,
  Spinner,
  StatusDot,
  TableLoading,
  fmtDate,
  fmtMoney,
  fmtMoneyShort,
  fmtNumber,
  label,
  toDateInput,
  useDebounced,
  useToast,
} from '../components/ui.jsx';

// Catálogos de respaldo (idénticos a Modulo_7/Modulo_7_MongoDB.js); se reemplazan por /mongo/catalogos
const CATALOGOS_DEFAULT = {
  origenes_financiamiento: ['INTERNO_UDG', 'CONAHCYT', 'PRODEP', 'INDUSTRIA', 'RECURSOS_PROPIOS'],
  estatus_proyecto: ['EN_REVISION', 'APROBADO', 'EN_EJECUCION', 'CONCLUIDO', 'CANCELADO'],
};

const PROYECTO_VACIO = {
  codigo_proyecto: '',
  titulo_proyecto: '',
  resumen_ejecutivo: '',
  origen_financiamiento: 'CONAHCYT',
  monto_financiado: '',
  estatus: 'EN_REVISION',
  fecha_inicio: '',
  fecha_fin: '',
  id_profesor_resp_sql: '',
  id_departamento_sql: '',
};

// ----------------------------------------------------------------------------
// Reglas espejo del validador $jsonSchema de proyectos_investigacion
// ----------------------------------------------------------------------------
function reglasJsonSchema(f, catalogos) {
  const codigo = f.codigo_proyecto.trim();
  const titulo = f.titulo_proyecto.trim();
  const monto = f.monto_financiado === '' ? NaN : Number(f.monto_financiado);
  const idProf = Number(f.id_profesor_resp_sql);
  const idDep = Number(f.id_departamento_sql);
  return [
    {
      campo: 'codigo_proyecto',
      regla: 'Texto obligatorio, hasta 30 caracteres',
      ok: codigo.length >= 1 && codigo.length <= 30,
      msg: codigo ? 'Usa como máximo 30 caracteres.' : 'Escribe el código del proyecto.',
    },
    {
      campo: 'titulo_proyecto',
      regla: 'Texto obligatorio, de 3 a 255 caracteres',
      ok: titulo.length >= 3 && titulo.length <= 255,
      msg: titulo ? 'Debe tener entre 3 y 255 caracteres.' : 'Escribe el título.',
    },
    {
      campo: 'origen_financiamiento',
      regla: `Uno de ${catalogos.origenes_financiamiento.length} orígenes del catálogo`,
      ok: catalogos.origenes_financiamiento.includes(f.origen_financiamiento),
      msg: 'Elige un origen del catálogo.',
    },
    {
      campo: 'monto_financiado',
      regla: 'Número mayor o igual a 0',
      ok: Number.isFinite(monto) && monto >= 0,
      msg: f.monto_financiado === '' ? 'Escribe el monto.' : 'El monto no puede ser negativo.',
    },
    {
      campo: 'estatus',
      regla: `Uno de ${catalogos.estatus_proyecto.length} estatus del catálogo`,
      ok: catalogos.estatus_proyecto.includes(f.estatus),
      msg: 'Elige un estatus del catálogo.',
    },
    {
      campo: 'fecha_inicio',
      regla: 'Fecha obligatoria',
      ok: Boolean(f.fecha_inicio),
      msg: 'Indica la fecha de inicio.',
    },
    {
      campo: 'fecha_fin',
      regla: 'Opcional; no antes del inicio',
      ok: !f.fecha_fin || !f.fecha_inicio || f.fecha_fin >= f.fecha_inicio,
      msg: 'No puede ser anterior a la fecha de inicio.',
    },
    {
      campo: 'id_profesor_resp_sql',
      regla: 'Entero ≥ 1, profesor en PostgreSQL',
      ok: Number.isInteger(idProf) && idProf >= 1,
      msg: 'Debe ser un número entero mayor que 0.',
    },
    {
      campo: 'id_departamento_sql',
      regla: 'Entero ≥ 1, departamento en PostgreSQL',
      ok: Number.isInteger(idDep) && idDep >= 1,
      msg: 'Debe ser un número entero mayor que 0.',
    },
  ];
}

function aDocumento(f) {
  return {
    codigo_proyecto: f.codigo_proyecto.trim(),
    titulo_proyecto: f.titulo_proyecto.trim(),
    resumen_ejecutivo: f.resumen_ejecutivo.trim() || null,
    origen_financiamiento: f.origen_financiamiento,
    monto_financiado: Math.round(Number(f.monto_financiado) * 100) / 100,
    estatus: f.estatus,
    fecha_inicio: f.fecha_inicio,
    fecha_fin: f.fecha_fin || null,
    id_profesor_resp_sql: Number(f.id_profesor_resp_sql),
    id_departamento_sql: Number(f.id_departamento_sql),
  };
}

function desdeProyecto(p) {
  return {
    codigo_proyecto: p.codigo_proyecto,
    titulo_proyecto: p.titulo_proyecto,
    resumen_ejecutivo: p.resumen_ejecutivo || '',
    origen_financiamiento: p.origen_financiamiento,
    monto_financiado: String(p.monto_financiado),
    estatus: p.estatus,
    fecha_inicio: toDateInput(p.fecha_inicio),
    fecha_fin: toDateInput(p.fecha_fin),
    id_profesor_resp_sql: String(p.id_profesor_resp_sql),
    id_departamento_sql: String(p.id_departamento_sql),
  };
}

/** Separa el mensaje del backend de la lista de violaciones ("... Detalle: a; b"). */
function partirDetalle(mensaje) {
  const [principal, detalle] = String(mensaje || '').split('Detalle:');
  const violaciones = detalle
    ? detalle
        .split(';')
        .map((s) => s.trim().replace(/\.$/, ''))
        .filter(Boolean)
    : [];
  return { principal: stripRulePrefix(principal), violaciones };
}

const TABS = MODULO_INVESTIGACION.apartados;

// ============================================================================
// Página principal
// ============================================================================
export default function MongoCrudPage() {
  const [params, setParams] = useSearchParams();
  const tab = vistaActiva(MODULO_INVESTIGACION, params.get('vista'));
  const setTab = useCallback((vista) => setParams({ vista }), [setParams]);
  const [health, setHealth] = useState({ state: 'loading' });
  const [catalogos, setCatalogos] = useState(CATALOGOS_DEFAULT);
  const [kpis, setKpis] = useState(null);
  const [kpisError, setKpisError] = useState('');
  const [kpisLoading, setKpisLoading] = useState(true);

  const cargarHealth = useCallback(async () => {
    setHealth({ state: 'loading' });
    try {
      const data = await mongoApi.health();
      setHealth({ state: 'ok', ...data });
    } catch (err) {
      setHealth({ state: 'error', error: getErrorMessage(err) });
    }
  }, []);

  const cargarKpis = useCallback(async () => {
    setKpisLoading(true);
    setKpisError('');
    try {
      setKpis(await mongoApi.kpis());
    } catch (err) {
      setKpisError(getErrorMessage(err));
    } finally {
      setKpisLoading(false);
    }
  }, []);

  useEffect(() => {
    cargarHealth();
    cargarKpis();
    mongoApi
      .catalogos()
      .then((c) => {
        if (c?.origenes_financiamiento?.length && c?.estatus_proyecto?.length) setCatalogos(c);
      })
      .catch(() => {});
  }, [cargarHealth, cargarKpis]);

  const nombreDb = health.database || health.db || health.base_datos || 'cucei_investigacion_db';

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <span className="eyebrow">
            <i className="eyebrow-dot tone-sage" aria-hidden="true" />
            MongoDB <span>{nombreDb}</span>
          </span>
          <h1>Investigación</h1>
          <p>
            Proyectos, publicaciones y propiedad intelectual del centro. Cada documento pasa por un esquema estricto antes
            de guardarse, así la información llega completa y consistente.
          </p>
        </div>
        <div className="header-side">
          {health.state === 'loading' && <StatusDot state="idle" label="Verificando conexión" />}
          {health.state === 'ok' && <StatusDot state="ok" label="Conectado" />}
          {health.state === 'error' && <StatusDot state="error" label="Sin conexión" />}
          <RefreshButton
            onClick={() => {
              cargarHealth();
              cargarKpis();
            }}
            loading={health.state === 'loading' || kpisLoading}
            label="Actualizar datos"
          />
        </div>
      </header>

      {health.state === 'error' && <ErrorBanner message={health.error} onRetry={cargarHealth} />}

      <KpiCards kpis={kpis} loading={kpisLoading} />

      <nav className="tabs" role="tablist" aria-label="Secciones de investigación">
        {TABS.map(({ vista: key, titulo, icon: Icono }) => (
          <button
            key={key}
            role="tab"
            aria-selected={tab === key}
            className={`tab ${tab === key ? 'active' : ''}`}
            onClick={() => setTab(key)}
          >
            <Icono size={16} strokeWidth={1.8} aria-hidden="true" />
            {titulo}
          </button>
        ))}
      </nav>

      {tab === 'proyectos' && <ProyectosTab catalogos={catalogos} onCambio={cargarKpis} />}
      {tab === 'metricas' && <MetricasTab kpis={kpis} loading={kpisLoading} error={kpisError} onRetry={cargarKpis} />}
      {tab === 'validador' && <ValidadorTab catalogos={catalogos} />}
    </div>
  );
}

// ============================================================================
// Tarjetas KPI (resumen_general)
// ============================================================================
function KpiCards({ kpis, loading }) {
  const r = kpis?.resumen_general;
  const pct =
    r && r.total_proyectos ? Math.round((r.proyectos_en_ejecucion_o_aprobados / r.total_proyectos) * 100) : null;
  const items = [
    {
      label: 'Proyectos',
      value: r ? fmtNumber(r.total_proyectos) : '—',
      sub: 'Registrados en la colección',
      icon: FolderKanban,
      tone: 'sage',
    },
    {
      label: 'En marcha',
      value: r ? fmtNumber(r.proyectos_en_ejecucion_o_aprobados) : '—',
      sub: pct !== null ? `${pct} % del total` : 'Aprobados o en ejecución',
      icon: TrendingUp,
      tone: 'sky',
    },
    {
      label: 'Presupuesto',
      value: r ? fmtMoneyShort(r.presupuesto_total_registrado) : '—',
      sub: r ? fmtMoney(r.presupuesto_total_registrado) : 'Total registrado',
      icon: Wallet,
      tone: 'butter',
    },
    {
      label: 'Artículos',
      value: r ? fmtNumber(r.total_articulos_publicados) : '—',
      sub: 'Publicados',
      icon: FileText,
      tone: 'lilac',
    },
    {
      label: 'Patentes y obras',
      value: r ? fmtNumber(r.total_propiedad_intelectual) : '—',
      sub: 'Registros IMPI e INDAUTOR',
      icon: Award,
      tone: 'peach',
    },
  ];
  return (
    <div className="kpi-grid">
      {items.map(({ label: titulo, value, sub, icon: Icono, tone }) => (
        <div key={titulo} className="kpi">
          <div className="kpi-top">
            <span className="kpi-label">{titulo}</span>
            <span className={`tile-icon tone-${tone}`}>
              <Icono size={15} strokeWidth={1.8} />
            </span>
          </div>
          <strong className="kpi-value">{loading && !r ? <Spinner small /> : value}</strong>
          <span className="kpi-sub">{sub}</span>
        </div>
      ))}
    </div>
  );
}

// ============================================================================
// Pestaña: Proyectos (CRUD)
// ============================================================================
function ProyectosTab({ catalogos, onCambio }) {
  const toast = useToast();
  const [search, setSearch] = useState('');
  const [estatus, setEstatus] = useState('');
  const [origen, setOrigen] = useState('');
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(10);
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [modal, setModal] = useState(null);
  const [form, setForm] = useState(PROYECTO_VACIO);
  const [tocados, setTocados] = useState({});
  const [intentoEnvio, setIntentoEnvio] = useState(false);
  const [errorModal, setErrorModal] = useState('');
  const [guardando, setGuardando] = useState(false);

  const [detalle, setDetalle] = useState(null);
  const [aEliminar, setAEliminar] = useState(null);
  const [eliminando, setEliminando] = useState(false);

  const searchDebounced = useDebounced(search);

  const cargar = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setRows(
        await mongoApi.listProyectos({
          search: searchDebounced,
          estatus,
          origen_financiamiento: origen,
          skip: page * pageSize,
          limit: pageSize,
        }),
      );
    } catch (err) {
      setError(getErrorMessage(err));
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [searchDebounced, estatus, origen, page, pageSize]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  useEffect(() => setPage(0), [searchDebounced, estatus, origen, pageSize]);

  const reglas = useMemo(() => reglasJsonSchema(form, catalogos), [form, catalogos]);
  const errorDe = (campo) => {
    const r = reglas.find((x) => x.campo === campo);
    return r && !r.ok && (tocados[campo] || intentoEnvio) ? r.msg : undefined;
  };
  const reglasOk = reglas.filter((r) => r.ok).length;

  const abrirCrear = () => {
    setForm(PROYECTO_VACIO);
    setTocados({});
    setIntentoEnvio(false);
    setErrorModal('');
    setModal({ modo: 'crear' });
  };

  const abrirEditar = (p) => {
    setForm(desdeProyecto(p));
    setTocados({});
    setIntentoEnvio(false);
    setErrorModal('');
    setModal({ modo: 'editar', original: p });
  };

  const cambiar = (campo) => (e) => {
    setForm((f) => ({ ...f, [campo]: e.target.value }));
    setErrorModal('');
  };
  const tocar = (campo) => () => setTocados((t) => ({ ...t, [campo]: true }));

  const guardar = async (e) => {
    e.preventDefault();
    setIntentoEnvio(true);
    if (reglas.some((r) => !r.ok)) return;

    const doc = aDocumento(form);
    setGuardando(true);
    setErrorModal('');
    try {
      if (modal.modo === 'crear') {
        const creado = await mongoApi.createProyecto(doc);
        toast.success(`${creado.codigo_proyecto} ya forma parte de la colección.`, 'Proyecto registrado');
      } else {
        const original = aDocumento(desdeProyecto(modal.original));
        const cambios = Object.fromEntries(Object.entries(doc).filter(([k, v]) => original[k] !== v));
        if (!Object.keys(cambios).length) {
          setModal(null);
          toast.info('No había cambios por guardar.');
          return;
        }
        await mongoApi.updateProyecto(modal.original.id || modal.original._id, cambios);
        toast.success(`${doc.codigo_proyecto} quedó actualizado.`, 'Cambios guardados');
      }
      setModal(null);
      cargar();
      onCambio();
    } catch (err) {
      setErrorModal(getErrorMessage(err));
    } finally {
      setGuardando(false);
    }
  };

  const eliminar = async () => {
    setEliminando(true);
    try {
      const res = await mongoApi.deleteProyecto(aEliminar.id || aEliminar._id);
      const extra =
        res.articulos_desvinculados || res.propiedades_desvinculadas
          ? ` Se desvincularon ${res.articulos_desvinculados} artículo(s) y ${res.propiedades_desvinculadas} registro(s) de propiedad intelectual.`
          : '';
      toast.success(`${res.mensaje || 'El proyecto se eliminó.'}${extra}`, 'Proyecto eliminado');
      setAEliminar(null);
      cargar();
      onCambio();
    } catch (err) {
      toast.error(getErrorMessage(err), 'No se pudo eliminar');
    } finally {
      setEliminando(false);
    }
  };

  const hayFiltros = Boolean(search || estatus || origen);

  return (
    <section className="card">
      <div className="toolbar">
        <SearchField
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Código o título"
          label="Buscar proyectos"
        />
        <select value={estatus} onChange={(e) => setEstatus(e.target.value)} aria-label="Filtrar por estatus">
          <option value="">Todos los estatus</option>
          {catalogos.estatus_proyecto.map((s) => (
            <option key={s} value={s}>
              {label(s)}
            </option>
          ))}
        </select>
        <select value={origen} onChange={(e) => setOrigen(e.target.value)} aria-label="Filtrar por financiamiento">
          <option value="">Todo financiamiento</option>
          {catalogos.origenes_financiamiento.map((s) => (
            <option key={s} value={s}>
              {label(s)}
            </option>
          ))}
        </select>
        <div className="toolbar-spacer" />
        <RefreshButton onClick={cargar} loading={loading} />
        <button className="btn btn-primary" onClick={abrirCrear}>
          <Plus size={16} strokeWidth={2} /> Nuevo proyecto
        </button>
      </div>

      <ErrorBanner message={error} onRetry={cargar} />

      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Proyecto</th>
              <th className="hide-md">Financiamiento</th>
              <th className="num">Monto</th>
              <th>Estatus</th>
              <th className="hide-md">Vigencia</th>
              <th className="actions">
                <span className="sr-only">Acciones</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={6}>
                  <TableLoading text="Cargando proyectos" />
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={6}>
                  <EmptyState
                    icon={hayFiltros ? SearchX : FolderKanban}
                    title={hayFiltros ? 'Nada coincide con tu búsqueda' : 'Todavía no hay proyectos'}
                  >
                    {hayFiltros
                      ? 'Prueba con otro código o quita alguno de los filtros.'
                      : 'Registra el primero con el botón Nuevo proyecto.'}
                  </EmptyState>
                </td>
              </tr>
            ) : (
              rows.map((p) => (
                <tr key={p.id || p._id}>
                  <td className="cell-title">
                    <button className="link-btn" onClick={() => setDetalle(p)} title={p.titulo_proyecto}>
                      {p.titulo_proyecto}
                    </button>
                    <span className="cell-sub mono">{p.codigo_proyecto}</span>
                  </td>
                  <td className="hide-md">
                    <span className="chip">{label(p.origen_financiamiento)}</span>
                  </td>
                  <td className="num">{fmtMoney(p.monto_financiado)}</td>
                  <td>
                    <Badge value={p.estatus} />
                  </td>
                  <td className="small hide-md">
                    <div className="date-range">
                      <span>{fmtDate(p.fecha_inicio)}</span>
                      <span className="muted">{p.fecha_fin ? `al ${fmtDate(p.fecha_fin)}` : 'Sin fecha de cierre'}</span>
                    </div>
                  </td>
                  <td className="actions">
                    <div className="row-actions">
                      <IconButton icon={Pencil} label={`Editar ${p.codigo_proyecto}`} onClick={() => abrirEditar(p)} />
                      <IconButton
                        icon={Trash2}
                        tone="danger"
                        label={`Eliminar ${p.codigo_proyecto}`}
                        onClick={() => setAEliminar(p)}
                      />
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <Pagination
        page={page}
        pageSize={pageSize}
        count={rows.length}
        onPage={setPage}
        onPageSize={setPageSize}
        loading={loading}
      />

      {/* --------------------------- Modal alta / edición --------------------------- */}
      <Modal
        open={Boolean(modal)}
        size="lg"
        onClose={() => !guardando && setModal(null)}
        title={modal?.modo === 'crear' ? 'Nuevo proyecto' : modal?.original?.codigo_proyecto}
        subtitle={modal?.modo === 'crear' ? 'Proyecto de investigación' : 'Editar proyecto'}
        footer={
          <>
            <span className="muted small">
              {reglasOk === reglas.length
                ? 'El documento cumple el esquema'
                : `Faltan ${reglas.length - reglasOk} reglas por cumplir`}
            </span>
            <div className="toolbar-spacer" />
            <button className="btn btn-ghost" onClick={() => setModal(null)} disabled={guardando}>
              Cancelar
            </button>
            <button className="btn btn-primary" form="form-proyecto" type="submit" disabled={guardando}>
              {guardando && <Spinner small />} {modal?.modo === 'crear' ? 'Registrar proyecto' : 'Guardar cambios'}
            </button>
          </>
        }
      >
        <div className="modal-split">
          <form id="form-proyecto" className="form-grid" onSubmit={guardar} noValidate>
            {errorModal && <RechazoMongo mensaje={errorModal} className="span-2" />}
            <Field label="Código del proyecto" error={errorDe('codigo_proyecto')} required>
              <input
                value={form.codigo_proyecto}
                onChange={cambiar('codigo_proyecto')}
                onBlur={tocar('codigo_proyecto')}
                maxLength={30}
                placeholder="PROY-CUCEI-2026-2001"
              />
            </Field>
            <Field label="Estatus" error={errorDe('estatus')} required>
              <select value={form.estatus} onChange={cambiar('estatus')}>
                {catalogos.estatus_proyecto.map((s) => (
                  <option key={s} value={s}>
                    {label(s)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Título" error={errorDe('titulo_proyecto')} className="span-2" required>
              <input
                value={form.titulo_proyecto}
                onChange={cambiar('titulo_proyecto')}
                onBlur={tocar('titulo_proyecto')}
                maxLength={255}
                placeholder="Nombre completo del proyecto"
              />
            </Field>
            <Field label="Resumen ejecutivo" className="span-2" hint="Opcional">
              <textarea
                rows={3}
                value={form.resumen_ejecutivo}
                onChange={cambiar('resumen_ejecutivo')}
                placeholder="Objetivo, alcance y resultados esperados"
              />
            </Field>
            <Field label="Origen del financiamiento" error={errorDe('origen_financiamiento')} required>
              <select value={form.origen_financiamiento} onChange={cambiar('origen_financiamiento')}>
                {catalogos.origenes_financiamiento.map((s) => (
                  <option key={s} value={s}>
                    {label(s)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Monto financiado (MXN)" error={errorDe('monto_financiado')} required>
              <input
                type="number"
                min={0}
                step="0.01"
                value={form.monto_financiado}
                onChange={cambiar('monto_financiado')}
                onBlur={tocar('monto_financiado')}
                placeholder="0.00"
              />
            </Field>
            <Field label="Fecha de inicio" error={errorDe('fecha_inicio')} required>
              <input
                type="date"
                value={form.fecha_inicio}
                onChange={cambiar('fecha_inicio')}
                onBlur={tocar('fecha_inicio')}
              />
            </Field>
            <Field label="Fecha de cierre" error={errorDe('fecha_fin')} hint="Opcional">
              <input
                type="date"
                value={form.fecha_fin}
                min={form.fecha_inicio || undefined}
                onChange={cambiar('fecha_fin')}
                onBlur={tocar('fecha_fin')}
              />
            </Field>
            <Field
              label="Profesor responsable"
              error={errorDe('id_profesor_resp_sql')}
              hint="ID en profesores (PostgreSQL)"
              required
            >
              <input
                type="number"
                min={1}
                value={form.id_profesor_resp_sql}
                onChange={cambiar('id_profesor_resp_sql')}
                onBlur={tocar('id_profesor_resp_sql')}
              />
            </Field>
            <Field
              label="Departamento"
              error={errorDe('id_departamento_sql')}
              hint="ID en departamentos (PostgreSQL)"
              required
            >
              <input
                type="number"
                min={1}
                value={form.id_departamento_sql}
                onChange={cambiar('id_departamento_sql')}
                onBlur={tocar('id_departamento_sql')}
              />
            </Field>
          </form>

          <aside className="schema-panel" aria-label="Reglas del esquema">
            <div className="schema-panel-head">
              <h4>Reglas del esquema</h4>
              <span className="muted small tabular">
                {reglasOk}/{reglas.length}
              </span>
            </div>
            <div className="schema-progress" aria-hidden="true">
              <span style={{ width: `${(reglasOk / reglas.length) * 100}%` }} />
            </div>
            <ul className="rule-list">
              {reglas.map((r) => (
                <li key={r.campo} className={r.ok ? 'ok' : 'fail'}>
                  <span className="rule-icon" aria-label={r.ok ? 'Cumple' : 'No cumple'}>
                    {r.ok ? <Check size={11} strokeWidth={3} /> : <X size={11} strokeWidth={3} />}
                  </span>
                  <div>
                    <code>{r.campo}</code>
                    <span className="rule-desc">{r.regla}</span>
                  </div>
                </li>
              ))}
            </ul>
            <p className="muted small">
              Se revisan aquí mientras escribes; el servidor y MongoDB las vuelven a aplicar al guardar.
            </p>
          </aside>
        </div>
      </Modal>

      {/* --------------------------- Detalle --------------------------- */}
      <Modal
        open={Boolean(detalle)}
        onClose={() => setDetalle(null)}
        title={detalle?.codigo_proyecto}
        subtitle="Ficha del proyecto"
      >
        {detalle && (
          <div className="detail">
            <h3>{detalle.titulo_proyecto}</h3>
            <p>{detalle.resumen_ejecutivo || 'Este proyecto no tiene resumen ejecutivo.'}</p>
            <dl className="detail-grid">
              <dt>Estatus</dt>
              <dd>
                <Badge value={detalle.estatus} />
              </dd>
              <dt>Financiamiento</dt>
              <dd>
                {label(detalle.origen_financiamiento)} · {fmtMoney(detalle.monto_financiado)}
              </dd>
              <dt>Vigencia</dt>
              <dd>
                {fmtDate(detalle.fecha_inicio)}
                {detalle.fecha_fin ? ` al ${fmtDate(detalle.fecha_fin)}` : ' · sin fecha de cierre'}
              </dd>
              <dt>Profesor responsable</dt>
              <dd className="mono">{detalle.id_profesor_resp_sql}</dd>
              <dt>Departamento</dt>
              <dd className="mono">{detalle.id_departamento_sql}</dd>
              <dt>ObjectId</dt>
              <dd className="mono">{detalle.id || detalle._id}</dd>
            </dl>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(aEliminar)}
        title="¿Eliminar este proyecto?"
        busy={eliminando}
        onCancel={() => setAEliminar(null)}
        onConfirm={eliminar}
        confirmText="Eliminar proyecto"
        message={
          aEliminar && (
            <>
              Se eliminará <strong>{aEliminar.codigo_proyecto}</strong>. Los artículos y registros de propiedad
              intelectual vinculados se conservan, pero quedan sin proyecto asignado. Esta acción no se puede deshacer.
            </>
          )
        }
      />
    </section>
  );
}

// ----------------------------------------------------------------------------
// Rechazo de MongoDB (error 121 de $jsonSchema u otros)
// ----------------------------------------------------------------------------
function RechazoMongo({ mensaje, className = '' }) {
  const regla = extractRuleName(mensaje);
  const { principal, violaciones } = partirDetalle(mensaje);
  return (
    <div className={`result result-fail ${className}`} role="alert">
      <div className="result-head">
        <ShieldAlert size={18} strokeWidth={1.9} />
        <strong>MongoDB rechazó el documento</strong>
        {regla && <code className="rule-tag">{regla}</code>}
      </div>
      <p className="result-msg">{principal}</p>
      {violaciones.length > 0 && (
        <ul className="violations">
          {violaciones.map((v) => (
            <li key={v}>{v}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ============================================================================
// Pestaña: Métricas (vistas analíticas)
// ============================================================================
function BarList({ items, format = fmtNumber, tone = 'sage' }) {
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <ul className="bar-list">
      {items.map((i) => (
        <li key={i.label}>
          <div className="bar-row">
            <span className="bar-label">{i.label}</span>
            <span className="bar-value">{format(i.value)}</span>
          </div>
          <div className="bar-track">
            <div className={`bar-fill tone-${tone}`} style={{ width: `${(i.value / max) * 100}%` }} />
          </div>
          {i.sub && <span className="bar-sub">{i.sub}</span>}
        </li>
      ))}
    </ul>
  );
}

function SinDatos() {
  return <EmptyState icon={ChartColumn} title="Aún no hay datos para esta vista" />;
}

function MetricasTab({ kpis, loading, error, onRetry }) {
  if (loading && !kpis) {
    return (
      <section className="card">
        <TableLoading text="Calculando métricas" />
      </section>
    );
  }
  if (error && !kpis) return <ErrorBanner message={error} onRetry={onRetry} />;
  if (!kpis) return null;

  const plural = (n, uno, varios) => `${fmtNumber(n)} ${n === 1 ? uno : varios}`;

  const porOrigen = Object.values(
    kpis.financiamiento_proyectos.reduce((acc, f) => {
      const k = f.origen_financiamiento;
      acc[k] = acc[k] || { label: label(k), value: 0, proyectos: 0 };
      acc[k].value += f.monto_total_financiado;
      acc[k].proyectos += f.total_proyectos;
      return acc;
    }, {}),
  )
    .map((x) => ({ ...x, sub: plural(x.proyectos, 'proyecto', 'proyectos') }))
    .sort((a, b) => b.value - a.value);

  const porEstatus = Object.values(
    kpis.financiamiento_proyectos.reduce((acc, f) => {
      acc[f.estatus] = acc[f.estatus] || { label: label(f.estatus), value: 0 };
      acc[f.estatus].value += f.total_proyectos;
      return acc;
    }, {}),
  ).sort((a, b) => b.value - a.value);

  const topDeptos = kpis.top_departamentos_presupuesto.map((d) => ({
    label: `Departamento ${d.id_departamento_sql}`,
    value: d.presupuesto_acumulado,
    sub: plural(d.proyectos_activos, 'proyecto activo', 'proyectos activos'),
  }));

  return (
    <div className="metrics-grid">
      <section className="card">
        <div className="card-header">
          <div>
            <h3>Financiamiento por origen</h3>
            <p>Monto total asignado según la fuente de los recursos.</p>
          </div>
          <span className="card-caption">vw_kpi_financiamiento_proyectos</span>
        </div>
        {porOrigen.length ? <BarList items={porOrigen} format={fmtMoney} tone="sage" /> : <SinDatos />}
      </section>

      <section className="card">
        <div className="card-header">
          <div>
            <h3>Departamentos con más presupuesto</h3>
            <p>Los cinco primeros, cruzando proyectos con el catálogo de PostgreSQL.</p>
          </div>
          <span className="card-caption">Top 5</span>
        </div>
        {topDeptos.length ? <BarList items={topDeptos} format={fmtMoney} tone="butter" /> : <SinDatos />}
      </section>

      <section className="card">
        <div className="card-header">
          <div>
            <h3>Proyectos por estatus</h3>
            <p>En qué etapa se encuentra cada proyecto.</p>
          </div>
        </div>
        {porEstatus.length ? <BarList items={porEstatus} tone="peri" /> : <SinDatos />}
      </section>

      <section className="card">
        <div className="card-header">
          <div>
            <h3>Propiedad intelectual</h3>
            <p>Registros ante IMPI e INDAUTOR por tipo y estatus.</p>
          </div>
        </div>
        {kpis.resumen_propiedad_intelectual.length ? (
          <div className="table-wrap">
            <table className="table table-compact">
              <thead>
                <tr>
                  <th>Tipo</th>
                  <th>Estatus</th>
                  <th className="num">Registros</th>
                </tr>
              </thead>
              <tbody>
                {kpis.resumen_propiedad_intelectual.map((p) => (
                  <tr key={`${p.tipo_propiedad}-${p.estatus}`}>
                    <td>{label(p.tipo_propiedad)}</td>
                    <td>
                      <span className="chip">{label(p.estatus)}</span>
                    </td>
                    <td className="num">{fmtNumber(p.total_registros)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <SinDatos />
        )}
      </section>

      <section className="card span-all">
        <div className="card-header">
          <div>
            <h3>Producción científica por indexación y cuartil</h3>
            <p>Artículos publicados, afiliación institucional y factor de impacto.</p>
          </div>
          <span className="card-caption">vw_kpi_produccion_cientifica_cuartil</span>
        </div>
        {kpis.produccion_cientifica_cuartil.length ? (
          <div className="table-wrap">
            <table className="table table-compact">
              <thead>
                <tr>
                  <th>Indexación</th>
                  <th>Cuartil</th>
                  <th className="num">Artículos</th>
                  <th className="num">Con afiliación UdeG</th>
                  <th className="num">FI promedio</th>
                  <th className="num">FI máximo</th>
                </tr>
              </thead>
              <tbody>
                {kpis.produccion_cientifica_cuartil.map((c) => (
                  <tr key={`${c.indexacion}-${c.cuartil}`}>
                    <td className="cell-strong">{c.indexacion}</td>
                    <td>{c.cuartil ? <span className="chip chip-mono">{c.cuartil}</span> : <span className="muted">—</span>}</td>
                    <td className="num">{fmtNumber(c.total_articulos)}</td>
                    <td className="num">{fmtNumber(c.articulos_con_afiliacion_udg)}</td>
                    <td className="num">{c.factor_impacto_promedio ?? '—'}</td>
                    <td className="num">{c.factor_impacto_maximo ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <SinDatos />
        )}
      </section>
    </div>
  );
}

// ============================================================================
// Pestaña: Probar $jsonSchema directamente en el motor (sin filtro Pydantic)
// ============================================================================
const DOC_BASE = {
  codigo_proyecto: 'PROY-DEMO-VALIDO',
  titulo_proyecto: 'Documento base para pruebas del validador',
  resumen_ejecutivo: null,
  origen_financiamiento: 'CONAHCYT',
  monto_financiado: 125000.5,
  estatus: 'EN_REVISION',
  fecha_inicio: '2026-02-01',
  id_profesor_resp_sql: 1,
  id_departamento_sql: 1,
};

const PRESETS = [
  {
    key: 'catalogos',
    titulo: 'Fuera de catálogo',
    doc: {
      codigo_proyecto: 'PROY-INVALIDO-DEMO',
      titulo_proyecto: 'Prueba de rechazo $jsonSchema en vivo',
      origen_financiamiento: 'FUENTE_NO_REGISTRADA',
      monto_financiado: -5000,
      estatus: 'ESTADO_INEXISTENTE',
    },
  },
  {
    key: 'monto',
    titulo: 'Monto negativo',
    doc: { ...DOC_BASE, codigo_proyecto: 'PROY-DEMO-MONTO', monto_financiado: -1 },
  },
  {
    key: 'requeridos',
    titulo: 'Campos faltantes',
    doc: { codigo_proyecto: 'PROY-DEMO-INCOMPLETO' },
  },
  {
    key: 'tipos',
    titulo: 'Tipos incorrectos',
    doc: { ...DOC_BASE, codigo_proyecto: 'PROY-DEMO-TIPOS', monto_financiado: 'mucho', id_departamento_sql: 'uno' },
  },
];

function ValidadorTab({ catalogos }) {
  const [texto, setTexto] = useState(JSON.stringify(PRESETS[0].doc, null, 2));
  const [preset, setPreset] = useState(PRESETS[0].key);
  const [errorJson, setErrorJson] = useState('');
  const [ejecutando, setEjecutando] = useState(false);
  const [resultado, setResultado] = useState(null);

  const elegir = (p) => {
    setPreset(p.key);
    setTexto(JSON.stringify(p.doc, null, 2));
    setErrorJson('');
    setResultado(null);
  };

  const ejecutar = async () => {
    let doc;
    try {
      doc = JSON.parse(texto);
      if (!doc || typeof doc !== 'object' || Array.isArray(doc)) throw new Error('El documento debe ser un objeto JSON.');
    } catch (err) {
      setErrorJson(`El JSON no es válido: ${err.message}`);
      return;
    }
    setErrorJson('');
    setEjecutando(true);
    setResultado(null);
    const inicio = performance.now();
    try {
      const data = await mongoApi.probarJsonSchema(doc);
      setResultado({ ok: true, status: 200, ms: Math.round(performance.now() - inicio), mensaje: data.mensaje, data });
    } catch (err) {
      setResultado({
        ok: false,
        status: err.response?.status ?? 0,
        ms: Math.round(performance.now() - inicio),
        mensaje: getErrorMessage(err),
      });
    } finally {
      setEjecutando(false);
    }
  };

  const rechazado = resultado && !resultado.ok && resultado.status === 400;
  const { principal, violaciones } = partirDetalle(resultado?.mensaje);
  const regla = resultado && !resultado.ok ? extractRuleName(resultado.mensaje) : null;
  const IconoResultado = resultado?.ok ? ShieldCheck : rechazado ? ShieldAlert : CircleAlert;

  return (
    <div className="lab-grid">
      <section className="card">
        <div className="card-header">
          <div>
            <h2>Validador del esquema</h2>
            <p>
              El documento va <strong>directo al motor de MongoDB</strong>, sin pasar por las validaciones del servidor.
              Si lo acepta, la inserción de prueba se revierte sola.
            </p>
          </div>
          <span className="card-caption">insertOne()</span>
        </div>

        <div className="step-label">
          <b>1</b> Elige un caso
        </div>
        <div className="segmented segmented-block" role="group" aria-label="Casos de prueba">
          {PRESETS.map((p) => (
            <button
              key={p.key}
              type="button"
              className={preset === p.key ? 'active' : ''}
              aria-pressed={preset === p.key}
              onClick={() => elegir(p)}
            >
              {p.titulo}
            </button>
          ))}
        </div>

        <div className="step-label">
          <b>2</b> Revisa o edita el documento
        </div>
        <Field label="Documento JSON" error={errorJson}>
          <textarea
            className="code-input"
            rows={14}
            spellCheck={false}
            value={texto}
            onChange={(e) => {
              setTexto(e.target.value);
              setPreset(null);
            }}
          />
        </Field>

        <div className="row-end">
          <button className="btn btn-primary" onClick={ejecutar} disabled={ejecutando}>
            {ejecutando ? <Spinner small /> : <Play size={15} strokeWidth={2} />} Probar inserción
          </button>
        </div>

        {resultado && (
          <div className={`result ${resultado.ok ? 'result-ok' : 'result-fail'}`} aria-live="polite">
            <div className="result-head">
              <IconoResultado size={18} strokeWidth={1.9} />
              <strong>
                {resultado.ok ? 'El esquema aceptó el documento' : rechazado ? 'El esquema rechazó el documento' : 'La petición falló'}
              </strong>
              <span className="result-status">HTTP {resultado.status || '—'}</span>
              <span className="result-time">{resultado.ms} ms</span>
            </div>
            {regla && <code className="rule-tag">{regla}</code>}
            <p className="result-msg">{principal || resultado.mensaje}</p>
            {violaciones.length > 0 && (
              <ul className="violations">
                {violaciones.map((v) => (
                  <li key={v}>{v}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>

      <aside className="lab-side">
        <section className="card">
          <div className="card-header">
            <div>
              <h3>Esquema de referencia</h3>
              <p>Lo que exige la colección proyectos_investigacion.</p>
            </div>
          </div>
          <ul className="schema-ref">
            <li>
              <code>codigo_proyecto</code> texto, máx. 30, único
            </li>
            <li>
              <code>titulo_proyecto</code> texto, máx. 255
            </li>
            <li>
              <code>resumen_ejecutivo</code> texto o null
            </li>
            <li>
              <code>origen_financiamiento</code> uno de:
              <div className="chip-row">
                {catalogos.origenes_financiamiento.map((o) => (
                  <span key={o} className="chip chip-mono">
                    {o}
                  </span>
                ))}
              </div>
            </li>
            <li>
              <code>monto_financiado</code> número ≥ 0
            </li>
            <li>
              <code>estatus</code> uno de:
              <div className="chip-row">
                {catalogos.estatus_proyecto.map((o) => (
                  <span key={o} className="chip chip-mono">
                    {o}
                  </span>
                ))}
              </div>
            </li>
            <li>
              <code>fecha_inicio</code> fecha · <code>fecha_fin</code> fecha o null
            </li>
            <li>
              <code>id_profesor_resp_sql</code> y <code>id_departamento_sql</code> enteros ≥ 1
            </li>
          </ul>
          <p className="muted small schema-note">
            JSON no tiene tipo fecha: un texto como <code>"2026-02-01"</code> en <code>fecha_inicio</code> llega como
            cadena y el motor también lo rechaza.
          </p>
        </section>
      </aside>
    </div>
  );
}
