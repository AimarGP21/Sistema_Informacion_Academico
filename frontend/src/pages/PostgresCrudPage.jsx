// ============================================================================
// SISTEMA DE INFORMACIÓN ACADÉMICA (SIA) - CUCEI / UDG
// CRUD PostgreSQL (Módulos 4 y 5) + Panel de prueba en vivo de Triggers
// Archivo: frontend/src/pages/PostgresCrudPage.jsx
// ============================================================================
// Backend: backend/app/routers/sql_crud.router.py  (prefijo /api/sql)
//   - estudiantes              -> tabla + modal alta/edición + baja
//   - inscripciones_materias   -> tabla + modal alta/edición + baja
//   - trg_validar_inscripcion_grupo (RAISE EXCEPTION P0001 -> HTTP 400)
// ============================================================================
import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  Award,
  BookOpen,
  CircleAlert,
  CircleSlash,
  FilterX,
  History,
  Pencil,
  Play,
  Plus,
  SearchX,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Undo2,
  Users,
  UsersRound,
  UserX,
  Zap,
} from 'lucide-react';
import { extractRuleName, getErrorMessage, sqlApi, stripRulePrefix } from '../services/api.js';
import { MODULO_ESCOLAR, vistaActiva } from '../components/modulos.js';
import {
  Alert,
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
  label,
  toDateInput,
  useDebounced,
  useToast,
} from '../components/ui.jsx';

const ESTATUS_ESCOLAR = ['activo', 'baja_temporal', 'baja_definitiva', 'egresado'];
const ESTATUS_INSCRIPCION = ['inscrito', 'baja_voluntaria', 'acreditado', 'no_acreditado'];

const TRIGGERS = [
  {
    nombre: 'trg_validar_inscripcion_grupo',
    tabla: 'inscripciones_materias',
    evento: 'BEFORE INSERT',
    sqlstate: 'P0001',
    descripcion:
      'Rechaza la inscripción si el alumno no está activo, si el alumno o el grupo no existen, o si el grupo ya alcanzó su cupo.',
    endpoint: 'POST /api/sql/inscripciones',
  },
  {
    nombre: 'trg_validar_otorgamiento_beca',
    tabla: 'becas_asignadas',
    evento: 'BEFORE INSERT OR UPDATE',
    sqlstate: 'P0002',
    descripcion:
      'Solo alumnos activos reciben becas vigentes; la Beca de Excelencia Académica exige promedio de 8.50 o más.',
    endpoint: 'POST /api/sql/becas',
  },
  {
    nombre: 'trg_bloquear_calificacion_acta_cerrada',
    tabla: 'calificaciones_evaluacion',
    evento: 'BEFORE INSERT OR UPDATE OR DELETE',
    sqlstate: 'P0003',
    descripcion: 'Impide altas, cambios o bajas de calificaciones cuando el acta del grupo ya está cerrada.',
    endpoint: null,
    sqlDemo: `UPDATE calificaciones_evaluacion SET calificacion = 10.00 WHERE id_grupo = 1;`,
  },
];

const TABS = MODULO_ESCOLAR.apartados;

// ============================================================================
// Página principal
// ============================================================================
export default function PostgresCrudPage() {
  const [params, setParams] = useSearchParams();
  const tab = vistaActiva(MODULO_ESCOLAR, params.get('vista'));
  const setTab = useCallback((vista) => setParams({ vista }), [setParams]);
  const [health, setHealth] = useState({ state: 'loading' });
  const [filtroInscripciones, setFiltroInscripciones] = useState({ id_estudiante: '', id_grupo: '', estatus: '' });
  const [bitacora, setBitacora] = useState([]);

  const cargarHealth = useCallback(async () => {
    setHealth({ state: 'loading' });
    try {
      const data = await sqlApi.health();
      setHealth({ state: 'ok', ...data });
    } catch (err) {
      setHealth({ state: 'error', error: getErrorMessage(err) });
    }
  }, []);

  useEffect(() => {
    cargarHealth();
  }, [cargarHealth]);

  const registrarIntento = useCallback((entrada) => {
    setBitacora((b) => [{ id: Date.now() + Math.random(), hora: new Date(), ...entrada }, ...b].slice(0, 30));
  }, []);

  const verInscripcionesDe = (idEstudiante) => {
    setFiltroInscripciones({ id_estudiante: String(idEstudiante), id_grupo: '', estatus: '' });
    setTab('inscripciones');
  };

  const rechazos = bitacora.filter((b) => b.rechazado).length;

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <span className="eyebrow">
            <i className="eyebrow-dot tone-peri" aria-hidden="true" />
            PostgreSQL <span>sia_cucei_db</span>
          </span>
          <h1>Control escolar</h1>
          <p>
            Padrón de estudiantes e inscripciones a materias. Cada alta pasa por los triggers de la base de datos, que
            deciden si el movimiento es válido antes de guardarlo.
          </p>
        </div>
        <div className="header-side">
          {health.state === 'loading' && <StatusDot state="idle" label="Verificando conexión" />}
          {health.state === 'ok' && <StatusDot state="ok" label="Conectado" />}
          {health.state === 'error' && <StatusDot state="error" label="Sin conexión" />}
          <RefreshButton onClick={cargarHealth} loading={health.state === 'loading'} label="Revisar conexión" />
        </div>
      </header>

      {health.state === 'error' && <ErrorBanner message={health.error} onRetry={cargarHealth} />}

      <nav className="tabs" role="tablist" aria-label="Secciones de control escolar">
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
            {key === 'triggers' && rechazos > 0 && (
              <span className="tab-count" title={`${rechazos} intentos rechazados`}>
                {rechazos}
              </span>
            )}
          </button>
        ))}
      </nav>

      {tab === 'estudiantes' && <EstudiantesTab onVerInscripciones={verInscripcionesDe} />}
      {tab === 'inscripciones' && (
        <InscripcionesTab
          filtros={filtroInscripciones}
          setFiltros={setFiltroInscripciones}
          onIntento={registrarIntento}
          onIrATriggers={() => setTab('triggers')}
        />
      )}
      {tab === 'triggers' && (
        <TriggerLab
          triggersPresentes={health.triggers_presentes}
          bitacora={bitacora}
          onIntento={registrarIntento}
          limpiarBitacora={() => setBitacora([])}
        />
      )}
    </div>
  );
}

// ============================================================================
// Pestaña: Estudiantes
// ============================================================================
const ESTUDIANTE_VACIO = {
  matricula: '',
  nombre: '',
  apellido: '',
  estatus_escolar: 'activo',
  id_usuario: '',
  id_programa: '',
  id_cohorte: '',
};

function validarEstudiante(f) {
  const e = {};
  if (!f.matricula.trim()) e.matricula = 'Escribe la matrícula.';
  else if (f.matricula.trim().length > 20) e.matricula = 'Máximo 20 caracteres.';
  if (!f.nombre.trim()) e.nombre = 'Escribe el nombre.';
  else if (f.nombre.trim().length > 120) e.nombre = 'Máximo 120 caracteres.';
  if (!f.apellido.trim()) e.apellido = 'Escribe los apellidos.';
  else if (f.apellido.trim().length > 120) e.apellido = 'Máximo 120 caracteres.';
  for (const campo of ['id_usuario', 'id_programa', 'id_cohorte']) {
    const n = Number(f[campo]);
    if (!Number.isInteger(n) || n < 1) e[campo] = 'Debe ser un número entero mayor que 0.';
  }
  return e;
}

function normalizarEstudiante(f) {
  return {
    matricula: f.matricula.trim(),
    nombre: f.nombre.trim(),
    apellido: f.apellido.trim(),
    estatus_escolar: f.estatus_escolar,
    id_usuario: Number(f.id_usuario),
    id_programa: Number(f.id_programa),
    id_cohorte: Number(f.id_cohorte),
  };
}

function EstudiantesTab({ onVerInscripciones }) {
  const toast = useToast();
  const [search, setSearch] = useState('');
  const [estatus, setEstatus] = useState('');
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(10);
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [modal, setModal] = useState(null); // { modo: 'crear'|'editar', original? }
  const [form, setForm] = useState(ESTUDIANTE_VACIO);
  const [errores, setErrores] = useState({});
  const [errorModal, setErrorModal] = useState('');
  const [guardando, setGuardando] = useState(false);

  const [aEliminar, setAEliminar] = useState(null);
  const [eliminando, setEliminando] = useState(false);

  const searchDebounced = useDebounced(search);

  const cargar = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await sqlApi.listEstudiantes({
        search: searchDebounced,
        estatus_escolar: estatus,
        skip: page * pageSize,
        limit: pageSize,
      });
      setRows(data);
    } catch (err) {
      setError(getErrorMessage(err));
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [searchDebounced, estatus, page, pageSize]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  useEffect(() => setPage(0), [searchDebounced, estatus, pageSize]);

  const abrirCrear = () => {
    setForm(ESTUDIANTE_VACIO);
    setErrores({});
    setErrorModal('');
    setModal({ modo: 'crear' });
  };

  const abrirEditar = (row) => {
    setForm({
      ...row,
      id_usuario: String(row.id_usuario),
      id_programa: String(row.id_programa),
      id_cohorte: String(row.id_cohorte),
    });
    setErrores({});
    setErrorModal('');
    setModal({ modo: 'editar', original: row });
  };

  const cambiar = (campo) => (e) => {
    setForm((f) => ({ ...f, [campo]: e.target.value }));
    setErrores((er) => ({ ...er, [campo]: undefined }));
  };

  const guardar = async (e) => {
    e.preventDefault();
    const v = validarEstudiante(form);
    setErrores(v);
    if (Object.keys(v).length) return;

    const datos = normalizarEstudiante(form);
    setGuardando(true);
    setErrorModal('');
    try {
      if (modal.modo === 'crear') {
        const creado = await sqlApi.createEstudiante(datos);
        toast.success(`Se registró la matrícula ${creado.matricula}.`, 'Estudiante registrado');
      } else {
        const original = modal.original;
        const cambios = Object.fromEntries(Object.entries(datos).filter(([k, val]) => original[k] !== val));
        if (!Object.keys(cambios).length) {
          setModal(null);
          toast.info('No había cambios por guardar.');
          return;
        }
        await sqlApi.updateEstudiante(original.id_estudiante, cambios);
        toast.success(`Los datos de ${datos.nombre} ${datos.apellido} están al día.`, 'Cambios guardados');
      }
      setModal(null);
      cargar();
    } catch (err) {
      setErrorModal(getErrorMessage(err));
    } finally {
      setGuardando(false);
    }
  };

  const eliminar = async () => {
    setEliminando(true);
    try {
      const res = await sqlApi.deleteEstudiante(aEliminar.id_estudiante);
      toast.success(res.mensaje || 'El registro se eliminó.', 'Estudiante eliminado');
      setAEliminar(null);
      cargar();
    } catch (err) {
      toast.error(getErrorMessage(err), 'No se pudo eliminar');
    } finally {
      setEliminando(false);
    }
  };

  const hayFiltros = Boolean(search || estatus);

  return (
    <section className="card">
      <div className="toolbar">
        <SearchField
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Matrícula, nombre o apellido"
          label="Buscar estudiantes"
        />
        <select value={estatus} onChange={(e) => setEstatus(e.target.value)} aria-label="Filtrar por estatus escolar">
          <option value="">Todos los estatus</option>
          {ESTATUS_ESCOLAR.map((s) => (
            <option key={s} value={s}>
              {label(s)}
            </option>
          ))}
        </select>
        <div className="toolbar-spacer" />
        <RefreshButton onClick={cargar} loading={loading} />
        <button className="btn btn-primary" onClick={abrirCrear}>
          <Plus size={16} strokeWidth={2} /> Nuevo estudiante
        </button>
      </div>

      <ErrorBanner message={error} onRetry={cargar} />

      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Matrícula</th>
              <th>Estudiante</th>
              <th>Estatus</th>
              <th className="num">Programa</th>
              <th className="num hide-md">Cohorte</th>
              <th className="num hide-md">Usuario</th>
              <th className="actions">
                <span className="sr-only">Acciones</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={7}>
                  <TableLoading text="Cargando estudiantes" />
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={7}>
                  <EmptyState
                    icon={hayFiltros ? SearchX : Users}
                    title={hayFiltros ? 'Nada coincide con tu búsqueda' : 'Todavía no hay estudiantes'}
                  >
                    {hayFiltros
                      ? 'Prueba con otra matrícula o quita el filtro de estatus.'
                      : 'Registra el primero con el botón Nuevo estudiante.'}
                  </EmptyState>
                </td>
              </tr>
            ) : (
              rows.map((r) => (
                <tr key={r.id_estudiante}>
                  <td className="mono">{r.matricula}</td>
                  <td>
                    <span className="cell-strong">
                      {r.nombre} {r.apellido}
                    </span>
                    <span className="cell-sub">ID {r.id_estudiante}</span>
                  </td>
                  <td>
                    <Badge value={r.estatus_escolar} />
                  </td>
                  <td className="num mono">{r.id_programa}</td>
                  <td className="num mono hide-md">{r.id_cohorte}</td>
                  <td className="num mono hide-md">{r.id_usuario}</td>
                  <td className="actions">
                    <div className="row-actions">
                      <IconButton
                        icon={BookOpen}
                        label={`Ver materias de ${r.nombre}`}
                        onClick={() => onVerInscripciones(r.id_estudiante)}
                      />
                      <IconButton icon={Pencil} label={`Editar a ${r.nombre}`} onClick={() => abrirEditar(r)} />
                      <IconButton
                        icon={Trash2}
                        tone="danger"
                        label={`Eliminar a ${r.nombre}`}
                        onClick={() => setAEliminar(r)}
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

      <Modal
        open={Boolean(modal)}
        onClose={() => !guardando && setModal(null)}
        title={modal?.modo === 'crear' ? 'Nuevo estudiante' : `${modal?.original?.nombre} ${modal?.original?.apellido}`}
        subtitle={modal?.modo === 'crear' ? 'Alta en el padrón' : `Editar · ID ${modal?.original?.id_estudiante}`}
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setModal(null)} disabled={guardando}>
              Cancelar
            </button>
            <button className="btn btn-primary" form="form-estudiante" type="submit" disabled={guardando}>
              {guardando && <Spinner small />} {modal?.modo === 'crear' ? 'Registrar estudiante' : 'Guardar cambios'}
            </button>
          </>
        }
      >
        <form id="form-estudiante" className="form-grid" onSubmit={guardar} noValidate>
          {errorModal && <RechazoBox mensaje={errorModal} className="span-2" />}
          <Field label="Matrícula" error={errores.matricula} required>
            <input value={form.matricula} onChange={cambiar('matricula')} maxLength={20} placeholder="219000123" />
          </Field>
          <Field label="Estatus escolar" required>
            <select value={form.estatus_escolar} onChange={cambiar('estatus_escolar')}>
              {ESTATUS_ESCOLAR.map((s) => (
                <option key={s} value={s}>
                  {label(s)}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Nombre(s)" error={errores.nombre} required>
            <input value={form.nombre} onChange={cambiar('nombre')} maxLength={120} placeholder="Ana Sofía" />
          </Field>
          <Field label="Apellidos" error={errores.apellido} required>
            <input value={form.apellido} onChange={cambiar('apellido')} maxLength={120} placeholder="Ramírez López" />
          </Field>
          <Field label="Programa académico" error={errores.id_programa} hint="ID en programas_academicos" required>
            <input type="number" min={1} value={form.id_programa} onChange={cambiar('id_programa')} />
          </Field>
          <Field label="Cohorte" error={errores.id_cohorte} hint="ID en cohortes" required>
            <input type="number" min={1} value={form.id_cohorte} onChange={cambiar('id_cohorte')} />
          </Field>
          <Field label="Cuenta de usuario" error={errores.id_usuario} hint="ID en usuarios; no puede repetirse" required>
            <input type="number" min={1} value={form.id_usuario} onChange={cambiar('id_usuario')} />
          </Field>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(aEliminar)}
        title="¿Eliminar a este estudiante?"
        busy={eliminando}
        onCancel={() => setAEliminar(null)}
        onConfirm={eliminar}
        confirmText="Eliminar estudiante"
        message={
          aEliminar && (
            <>
              Se eliminará a <strong>{`${aEliminar.nombre} ${aEliminar.apellido}`}</strong> ({aEliminar.matricula})
              junto con su expediente, becas e inscripciones. Esta acción no se puede deshacer.
            </>
          )
        }
      />
    </section>
  );
}

// ============================================================================
// Pestaña: Inscripciones (PK compuesta id_estudiante + id_grupo)
// ============================================================================
const INSCRIPCION_VACIA = { id_estudiante: '', id_grupo: '', fecha_inscripcion: '', estatus: 'inscrito' };

function InscripcionesTab({ filtros, setFiltros, onIntento, onIrATriggers }) {
  const toast = useToast();
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(10);
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [modal, setModal] = useState(null);
  const [form, setForm] = useState(INSCRIPCION_VACIA);
  const [errores, setErrores] = useState({});
  const [errorModal, setErrorModal] = useState('');
  const [guardando, setGuardando] = useState(false);

  const [aEliminar, setAEliminar] = useState(null);
  const [eliminando, setEliminando] = useState(false);

  const filtrosDebounced = useDebounced(filtros);

  const cargar = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await sqlApi.listInscripciones({
        id_estudiante: Number(filtrosDebounced.id_estudiante) >= 1 ? filtrosDebounced.id_estudiante : '',
        id_grupo: Number(filtrosDebounced.id_grupo) >= 1 ? filtrosDebounced.id_grupo : '',
        estatus: filtrosDebounced.estatus,
        skip: page * pageSize,
        limit: pageSize,
      });
      setRows(data);
    } catch (err) {
      setError(getErrorMessage(err));
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [filtrosDebounced, page, pageSize]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  useEffect(() => setPage(0), [filtrosDebounced, pageSize]);

  const cambiarFiltro = (campo) => (e) => setFiltros((f) => ({ ...f, [campo]: e.target.value }));

  const abrirCrear = () => {
    setForm({ ...INSCRIPCION_VACIA, id_estudiante: filtros.id_estudiante, id_grupo: filtros.id_grupo });
    setErrores({});
    setErrorModal('');
    setModal({ modo: 'crear' });
  };

  const abrirEditar = (row) => {
    setForm({
      id_estudiante: String(row.id_estudiante),
      id_grupo: String(row.id_grupo),
      fecha_inscripcion: toDateInput(row.fecha_inscripcion),
      estatus: row.estatus,
    });
    setErrores({});
    setErrorModal('');
    setModal({ modo: 'editar', original: row });
  };

  const cambiar = (campo) => (e) => {
    setForm((f) => ({ ...f, [campo]: e.target.value }));
    setErrores((er) => ({ ...er, [campo]: undefined }));
  };

  const guardar = async (e) => {
    e.preventDefault();
    const v = {};
    if (modal.modo === 'crear') {
      if (!(Number.isInteger(Number(form.id_estudiante)) && Number(form.id_estudiante) >= 1))
        v.id_estudiante = 'Debe ser un número entero mayor que 0.';
      if (!(Number.isInteger(Number(form.id_grupo)) && Number(form.id_grupo) >= 1))
        v.id_grupo = 'Debe ser un número entero mayor que 0.';
    } else if (!form.fecha_inscripcion) {
      v.fecha_inscripcion = 'La fecha es obligatoria al editar.';
    }
    setErrores(v);
    if (Object.keys(v).length) return;

    setGuardando(true);
    setErrorModal('');
    try {
      if (modal.modo === 'crear') {
        const payload = {
          id_estudiante: Number(form.id_estudiante),
          id_grupo: Number(form.id_grupo),
          estatus: form.estatus,
          ...(form.fecha_inscripcion ? { fecha_inscripcion: form.fecha_inscripcion } : {}),
        };
        try {
          const creada = await sqlApi.createInscripcion(payload);
          onIntento({ origen: 'Alta manual', payload, status: 201, mensaje: 'El trigger aceptó la inscripción.' });
          toast.success(
            `El alumno ${creada.id_estudiante} quedó inscrito en el grupo ${creada.id_grupo}.`,
            'Inscripción registrada',
          );
        } catch (err) {
          onIntento({
            origen: 'Alta manual',
            payload,
            status: err.response?.status ?? 0,
            mensaje: getErrorMessage(err),
            rechazado: err.response?.status === 400,
          });
          throw err;
        }
      } else {
        const original = modal.original;
        const cambios = {};
        if (form.estatus !== original.estatus) cambios.estatus = form.estatus;
        if (form.fecha_inscripcion !== toDateInput(original.fecha_inscripcion))
          cambios.fecha_inscripcion = form.fecha_inscripcion;
        if (!Object.keys(cambios).length) {
          setModal(null);
          toast.info('No había cambios por guardar.');
          return;
        }
        await sqlApi.updateInscripcion(original.id_estudiante, original.id_grupo, cambios);
        toast.success('La inscripción quedó actualizada.', 'Cambios guardados');
      }
      setModal(null);
      cargar();
    } catch (err) {
      setErrorModal(getErrorMessage(err));
    } finally {
      setGuardando(false);
    }
  };

  const eliminar = async () => {
    setEliminando(true);
    try {
      const res = await sqlApi.deleteInscripcion(aEliminar.id_estudiante, aEliminar.id_grupo);
      toast.success(res.mensaje || 'La inscripción se eliminó.', 'Inscripción eliminada');
      setAEliminar(null);
      cargar();
    } catch (err) {
      toast.error(getErrorMessage(err), 'No se pudo eliminar');
    } finally {
      setEliminando(false);
    }
  };

  const hayFiltros = Boolean(filtros.id_estudiante || filtros.id_grupo || filtros.estatus);

  return (
    <section className="card">
      <Alert
        tone="info"
        action={
          <button className="link-btn" onClick={onIrATriggers}>
            Probar reglas <ArrowRight size={14} strokeWidth={2} />
          </button>
        }
      >
        Cada alta la revisa <code>trg_validar_inscripcion_grupo</code>. Si el alumno no está activo o el grupo ya no
        tiene cupo, la base de datos rechaza el movimiento y aquí verás el motivo.
      </Alert>

      <div className="toolbar">
        <input
          type="number"
          min={1}
          placeholder="ID de estudiante"
          value={filtros.id_estudiante}
          onChange={cambiarFiltro('id_estudiante')}
          aria-label="Filtrar por ID de estudiante"
          className="input-sm"
        />
        <input
          type="number"
          min={1}
          placeholder="ID de grupo"
          value={filtros.id_grupo}
          onChange={cambiarFiltro('id_grupo')}
          aria-label="Filtrar por ID de grupo"
          className="input-sm"
        />
        <select value={filtros.estatus} onChange={cambiarFiltro('estatus')} aria-label="Filtrar por estatus">
          <option value="">Todos los estatus</option>
          {ESTATUS_INSCRIPCION.map((s) => (
            <option key={s} value={s}>
              {label(s)}
            </option>
          ))}
        </select>
        {hayFiltros && (
          <button
            className="btn btn-quiet btn-sm"
            onClick={() => setFiltros({ id_estudiante: '', id_grupo: '', estatus: '' })}
          >
            <FilterX size={14} strokeWidth={1.8} /> Quitar filtros
          </button>
        )}
        <div className="toolbar-spacer" />
        <RefreshButton onClick={cargar} loading={loading} />
        <button className="btn btn-primary" onClick={abrirCrear}>
          <Plus size={16} strokeWidth={2} /> Nueva inscripción
        </button>
      </div>

      <ErrorBanner message={error} onRetry={cargar} />

      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Estudiante</th>
              <th>Grupo</th>
              <th>Fecha de inscripción</th>
              <th>Estatus</th>
              <th className="actions">
                <span className="sr-only">Acciones</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={5}>
                  <TableLoading text="Cargando inscripciones" />
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={5}>
                  <EmptyState
                    icon={hayFiltros ? SearchX : BookOpen}
                    title={hayFiltros ? 'Sin inscripciones con esos filtros' : 'Todavía no hay inscripciones'}
                  >
                    {hayFiltros
                      ? 'Revisa los ID o quita los filtros para ver todo.'
                      : 'Inscribe a un alumno activo en un grupo con cupo.'}
                  </EmptyState>
                </td>
              </tr>
            ) : (
              rows.map((r) => (
                <tr key={`${r.id_estudiante}-${r.id_grupo}`}>
                  <td className="mono">{r.id_estudiante}</td>
                  <td className="mono">{r.id_grupo}</td>
                  <td>{fmtDate(r.fecha_inscripcion)}</td>
                  <td>
                    <Badge value={r.estatus} />
                  </td>
                  <td className="actions">
                    <div className="row-actions">
                      <IconButton icon={Pencil} label="Editar inscripción" onClick={() => abrirEditar(r)} />
                      <IconButton
                        icon={Trash2}
                        tone="danger"
                        label="Eliminar inscripción"
                        onClick={() => setAEliminar(r)}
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

      <Modal
        open={Boolean(modal)}
        onClose={() => !guardando && setModal(null)}
        title={modal?.modo === 'crear' ? 'Nueva inscripción' : `Alumno ${modal?.original?.id_estudiante} en grupo ${modal?.original?.id_grupo}`}
        subtitle={modal?.modo === 'crear' ? 'Inscripción a materia' : 'Editar inscripción'}
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setModal(null)} disabled={guardando}>
              Cancelar
            </button>
            <button className="btn btn-primary" form="form-inscripcion" type="submit" disabled={guardando}>
              {guardando && <Spinner small />} {modal?.modo === 'crear' ? 'Inscribir' : 'Guardar cambios'}
            </button>
          </>
        }
      >
        <form id="form-inscripcion" className="form-grid" onSubmit={guardar} noValidate>
          {errorModal && <RechazoBox mensaje={errorModal} className="span-2" />}
          <Field label="ID de estudiante" error={errores.id_estudiante} required>
            <input
              type="number"
              min={1}
              value={form.id_estudiante}
              onChange={cambiar('id_estudiante')}
              disabled={modal?.modo === 'editar'}
            />
          </Field>
          <Field label="ID de grupo" error={errores.id_grupo} required>
            <input
              type="number"
              min={1}
              value={form.id_grupo}
              onChange={cambiar('id_grupo')}
              disabled={modal?.modo === 'editar'}
            />
          </Field>
          <Field
            label="Fecha de inscripción"
            error={errores.fecha_inscripcion}
            hint={modal?.modo === 'crear' ? 'Si la dejas vacía se usa la fecha de hoy.' : undefined}
          >
            <input type="date" value={form.fecha_inscripcion} onChange={cambiar('fecha_inscripcion')} />
          </Field>
          <Field label="Estatus" required>
            <select value={form.estatus} onChange={cambiar('estatus')}>
              {ESTATUS_INSCRIPCION.map((s) => (
                <option key={s} value={s}>
                  {label(s)}
                </option>
              ))}
            </select>
          </Field>
          {modal?.modo === 'editar' && (
            <p className="muted small span-2">
              El alumno y el grupo forman la llave de la inscripción y no se pueden cambiar. Para moverlo de grupo,
              elimina esta inscripción y crea una nueva.
            </p>
          )}
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(aEliminar)}
        title="¿Eliminar esta inscripción?"
        busy={eliminando}
        onCancel={() => setAEliminar(null)}
        onConfirm={eliminar}
        confirmText="Eliminar inscripción"
        message={
          aEliminar && (
            <>
              Se eliminará la inscripción del alumno <strong>{aEliminar.id_estudiante}</strong> en el grupo{' '}
              <strong>{aEliminar.id_grupo}</strong>. Si solo quieres liberar el lugar, cámbiala a{' '}
              <em>Baja voluntaria</em>.
            </>
          )
        }
      />
    </section>
  );
}

// ============================================================================
// Laboratorio de Triggers: pruebas en vivo contra PostgreSQL
// ============================================================================
const ESCENARIOS = [
  {
    key: 'no_activo',
    tipo: 'inscripcion',
    titulo: 'Inscripción: alumno no activo',
    detalle: 'Toma a un egresado o dado de baja e intenta inscribirlo.',
    esperado: 'Trigger 1 (P0001): estatus distinto de activo',
    icon: UserX,
    tone: 'butter',
  },
  {
    key: 'grupo_inexistente',
    tipo: 'inscripcion',
    titulo: 'Inscripción: grupo inexistente',
    detalle: 'Inscribe a un alumno activo en el grupo 999999.',
    esperado: 'Trigger 1 (P0001): el grupo no existe',
    icon: CircleSlash,
    tone: 'sky',
  },
  {
    key: 'alumno_inexistente',
    tipo: 'inscripcion',
    titulo: 'Inscripción: alumno inexistente',
    detalle: 'Usa un ID de estudiante que no está en el padrón.',
    esperado: 'Trigger 1 (P0001): el alumno no existe',
    icon: SearchX,
    tone: 'lilac',
  },
  {
    key: 'sobrecupo',
    tipo: 'inscripcion',
    titulo: 'Inscripción: grupo lleno',
    detalle: 'Elige un grupo sin lugares e inscribe a otro alumno activo.',
    esperado: 'Trigger 1 (P0001): cupo máximo alcanzado',
    icon: UsersRound,
    tone: 'peach',
  },
  {
    key: 'beca_promedio_bajo',
    tipo: 'beca',
    titulo: 'Beca Excelencia (< 8.50)',
    detalle: 'Solicita Beca de Excelencia para un alumno activo con promedio menor a 8.50.',
    esperado: 'Trigger 2 (P0002): promedio mínimo de 8.50',
    icon: Award,
    tone: 'peach',
  },
  {
    key: 'beca_no_activo',
    tipo: 'beca',
    titulo: 'Beca a alumno inactivo',
    detalle: 'Intenta otorgar una beca vigente a un alumno en baja o egresado.',
    esperado: 'Trigger 2 (P0002): requiere estatus activo',
    icon: ShieldAlert,
    tone: 'butter',
  },
];

async function buscarEstudiante(estatusLista) {
  for (const estatus of estatusLista) {
    const lista = await sqlApi.listEstudiantes({ estatus_escolar: estatus, limit: 1 });
    if (lista.length) return lista[0];
  }
  return null;
}

function TriggerLab({ triggersPresentes, bitacora, onIntento, limpiarBitacora }) {
  const toast = useToast();
  const [escenario, setEscenario] = useState(null);
  const [tipoPrueba, setTipoPrueba] = useState('inscripcion');
  const [prueba, setPrueba] = useState({ id_estudiante: '', id_grupo: '1', estatus: 'inscrito' });
  const [pruebaBeca, setPruebaBeca] = useState({
    id_estudiante: '',
    nombre_beca: 'Beca de Excelencia Académica',
    porcentaje: '100',
    fecha_inicio: toDateInput(new Date()),
  });
  const [nota, setNota] = useState('');
  const [preparando, setPreparando] = useState(false);
  const [ejecutando, setEjecutando] = useState(false);
  const [resultado, setResultado] = useState(null);
  const [revirtiendo, setRevirtiendo] = useState(false);

  const prepararEscenario = async (esc) => {
    setEscenario(esc.key);
    setTipoPrueba(esc.tipo || 'inscripcion');
    setResultado(null);
    setNota('');
    setPreparando(true);
    try {
      if (esc.tipo === 'beca') {
        const candidatos = await sqlApi.candidatosBecaTrigger();
        if (esc.key === 'beca_promedio_bajo') {
          const alumno = candidatos?.activo_promedio_bajo;
          if (!alumno) {
            setNota('No se encontró un alumno activo con promedio < 8.50. Escribe manualmente un ID de estudiante.');
            setPruebaBeca((p) => ({ ...p, id_estudiante: '', nombre_beca: 'Beca de Excelencia Académica' }));
          } else {
            setNota(
              `Se eligió a ${alumno.nombre} ${alumno.apellido} (ID ${alumno.id_estudiante}), alumno activo con promedio ${Number(
                alumno.promedio,
              ).toFixed(2)} (< 8.50).`,
            );
            setPruebaBeca((p) => ({
              ...p,
              id_estudiante: String(alumno.id_estudiante),
              nombre_beca: 'Beca de Excelencia Académica',
              porcentaje: '100',
            }));
          }
        } else {
          const alumno = candidatos?.no_activo || (await buscarEstudiante(['egresado', 'baja_definitiva', 'baja_temporal']));
          if (!alumno) {
            setNota('No hay alumnos con estatus distinto de activo.');
            setPruebaBeca((p) => ({ ...p, id_estudiante: '' }));
          } else {
            setNota(
              `Se eligió a ${alumno.nombre} ${alumno.apellido} (ID ${alumno.id_estudiante}), con estatus ${label(
                alumno.estatus_escolar,
              ).toLowerCase()}.`,
            );
            setPruebaBeca((p) => ({
              ...p,
              id_estudiante: String(alumno.id_estudiante),
              nombre_beca: 'Beca de Manutención',
              porcentaje: '50',
            }));
          }
        }
      } else if (esc.key === 'no_activo') {
        const alumno = await buscarEstudiante(['egresado', 'baja_definitiva', 'baja_temporal']);
        if (!alumno) {
          setNota('No hay alumnos con estatus distinto de activo. Cambia el estatus de uno en la pestaña Estudiantes.');
          setPrueba((p) => ({ ...p, id_estudiante: '' }));
        } else {
          setNota(
            `Se eligió a ${alumno.nombre} ${alumno.apellido} (ID ${alumno.id_estudiante}), con estatus ${label(
              alumno.estatus_escolar,
            ).toLowerCase()}.`,
          );
          setPrueba((p) => ({ ...p, id_estudiante: String(alumno.id_estudiante), id_grupo: p.id_grupo || '1' }));
        }
      } else if (esc.key === 'grupo_inexistente' || esc.key === 'sobrecupo') {
        const alumno = await buscarEstudiante(['activo']);
        setPrueba((p) => ({
          ...p,
          id_estudiante: alumno ? String(alumno.id_estudiante) : '',
          id_grupo: esc.key === 'grupo_inexistente' ? '999999' : p.id_grupo === '999999' ? '1' : p.id_grupo,
        }));
        setNota(
          alumno
            ? `Se eligió a ${alumno.nombre} ${alumno.apellido} (ID ${alumno.id_estudiante}), alumno activo.${
                esc.key === 'sobrecupo' ? ' Escribe el ID de un grupo que ya esté lleno.' : ''
              }`
            : 'No se encontró ningún alumno activo.',
        );
      } else if (esc.key === 'alumno_inexistente') {
        setPrueba((p) => ({ ...p, id_estudiante: '999999', id_grupo: p.id_grupo === '999999' ? '1' : p.id_grupo || '1' }));
        setNota('Se usará el ID 999999, que no existe en el padrón.');
      }
    } catch (err) {
      setNota(getErrorMessage(err));
    } finally {
      setPreparando(false);
    }
  };

  const ejecutar = async () => {
    const origen = ESCENARIOS.find((e) => e.key === escenario)?.titulo || (tipoPrueba === 'beca' ? 'Prueba beca' : 'Prueba manual');
    setEjecutando(true);
    setResultado(null);
    const inicio = performance.now();

    if (tipoPrueba === 'beca') {
      const idE = Number(pruebaBeca.id_estudiante);
      const pct = Number(pruebaBeca.porcentaje);
      if (!Number.isInteger(idE) || idE < 1 || !Number.isInteger(pct) || pct < 1 || pct > 100) {
        setEjecutando(false);
        toast.error('El ID de estudiante debe ser >= 1 y el porcentaje entre 1 y 100.', 'Revisa los datos');
        return;
      }
      const payload = {
        id_estudiante: idE,
        nombre_beca: pruebaBeca.nombre_beca.trim() || 'Beca de Excelencia Académica',
        porcentaje: pct,
        fecha_inicio: pruebaBeca.fecha_inicio || toDateInput(new Date()),
        fecha_fin: null,
      };
      try {
        const data = await sqlApi.createBeca(payload);
        const ms = Math.round(performance.now() - inicio);
        const r = {
          ok: true,
          tipo: 'beca',
          status: 201,
          ms,
          payload,
          data,
          mensaje: 'El trigger permitió el INSERT y la beca se guardó.',
        };
        setResultado(r);
        onIntento({ origen, payload, status: 201, mensaje: r.mensaje, ms });
      } catch (err) {
        const ms = Math.round(performance.now() - inicio);
        const status = err.response?.status ?? 0;
        const mensaje = getErrorMessage(err);
        setResultado({ ok: false, tipo: 'beca', status, ms, payload, mensaje, regla: extractRuleName(mensaje) });
        onIntento({ origen, payload, status, mensaje, ms, rechazado: status === 400 });
      } finally {
        setEjecutando(false);
      }
      return;
    }

    const idE = Number(prueba.id_estudiante);
    const idG = Number(prueba.id_grupo);
    if (!Number.isInteger(idE) || idE < 1 || !Number.isInteger(idG) || idG < 1) {
      setEjecutando(false);
      toast.error('El ID de estudiante y el ID de grupo deben ser enteros mayores que 0.', 'Revisa los datos');
      return;
    }
    const payload = { id_estudiante: idE, id_grupo: idG, estatus: prueba.estatus };
    try {
      const data = await sqlApi.createInscripcion(payload);
      const ms = Math.round(performance.now() - inicio);
      const r = {
        ok: true,
        tipo: 'inscripcion',
        status: 201,
        ms,
        payload,
        data,
        mensaje: 'El trigger permitió el INSERT y la inscripción se guardó.',
      };
      setResultado(r);
      onIntento({ origen, payload, status: 201, mensaje: r.mensaje, ms });
    } catch (err) {
      const ms = Math.round(performance.now() - inicio);
      const status = err.response?.status ?? 0;
      const mensaje = getErrorMessage(err);
      setResultado({ ok: false, tipo: 'inscripcion', status, ms, payload, mensaje, regla: extractRuleName(mensaje) });
      onIntento({ origen, payload, status, mensaje, ms, rechazado: status === 400 });
    } finally {
      setEjecutando(false);
    }
  };

  const revertir = async () => {
    if (!resultado?.data) return;
    setRevirtiendo(true);
    try {
      if (resultado.tipo === 'beca') {
        await sqlApi.deleteBeca(resultado.data.id_beca);
        toast.success('La beca de prueba se eliminó.', 'Prueba revertida');
      } else {
        await sqlApi.deleteInscripcion(resultado.data.id_estudiante, resultado.data.id_grupo);
        toast.success('La inscripción de prueba se eliminó.', 'Prueba revertida');
      }
      setResultado((r) => ({ ...r, revertida: true }));
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setRevirtiendo(false);
    }
  };

  const presentes = Array.isArray(triggersPresentes) ? triggersPresentes : null;
  const rechazadoPorTrigger = resultado && !resultado.ok && resultado.status === 400;
  const IconoResultado = resultado?.ok ? ShieldCheck : rechazadoPorTrigger ? ShieldAlert : CircleAlert;

  return (
    <div className="lab-grid">
      <section className="card">
        <div className="card-header">
          <div>
            <h2>Prueba en vivo (Triggers 1 y 2)</h2>
            <p>
              Envía un <code>INSERT</code> real a <code>{tipoPrueba === 'beca' ? 'becas_asignadas' : 'inscripciones_materias'}</code> y observa si PostgreSQL lo acepta o lo detiene con <code>RAISE EXCEPTION</code>.
            </p>
          </div>
          <span className="card-caption">
            {tipoPrueba === 'beca' ? 'trg_validar_otorgamiento_beca' : 'trg_validar_inscripcion_grupo'}
          </span>
        </div>

        <div className="step-label">
          <b>1</b> Elige un escenario
        </div>
        <div className="scenario-grid">
          {ESCENARIOS.map(({ key, tipo, titulo, detalle, esperado, icon: Icono, tone }) => (
            <button
              key={key}
              type="button"
              className={`scenario ${escenario === key ? 'active' : ''}`}
              onClick={() => prepararEscenario({ key, tipo })}
              disabled={preparando || ejecutando}
              aria-pressed={escenario === key}
            >
              <span className={`tile-icon tone-${tone}`}>
                <Icono size={16} strokeWidth={1.8} />
              </span>
              <strong>{titulo}</strong>
              <span>{detalle}</span>
              <em>{esperado}</em>
            </button>
          ))}
        </div>

        {(nota || preparando) && (
          <Alert tone="info">
            {preparando ? (
              <>
                <Spinner small /> Buscando datos para el escenario…
              </>
            ) : (
              nota
            )}
          </Alert>
        )}

        <div className="step-label">
          <b>2</b> Ajusta los datos
        </div>
        {tipoPrueba === 'beca' ? (
          <div className="form-grid form-grid-3">
            <Field label="ID de estudiante" required>
              <input
                type="number"
                min={1}
                value={pruebaBeca.id_estudiante}
                onChange={(e) => setPruebaBeca((p) => ({ ...p, id_estudiante: e.target.value }))}
              />
            </Field>
            <Field label="Nombre de la beca" required>
              <input
                type="text"
                value={pruebaBeca.nombre_beca}
                onChange={(e) => setPruebaBeca((p) => ({ ...p, nombre_beca: e.target.value }))}
              />
            </Field>
            <Field label="Porcentaje (1-100)" required>
              <input
                type="number"
                min={1}
                max={100}
                value={pruebaBeca.porcentaje}
                onChange={(e) => setPruebaBeca((p) => ({ ...p, porcentaje: e.target.value }))}
              />
            </Field>
          </div>
        ) : (
          <div className="form-grid form-grid-3">
            <Field label="ID de estudiante" required>
              <input
                type="number"
                min={1}
                value={prueba.id_estudiante}
                onChange={(e) => setPrueba((p) => ({ ...p, id_estudiante: e.target.value }))}
              />
            </Field>
            <Field label="ID de grupo" required>
              <input
                type="number"
                min={1}
                value={prueba.id_grupo}
                onChange={(e) => setPrueba((p) => ({ ...p, id_grupo: e.target.value }))}
              />
            </Field>
            <Field label="Estatus">
              <select value={prueba.estatus} onChange={(e) => setPrueba((p) => ({ ...p, estatus: e.target.value }))}>
                {ESTATUS_INSCRIPCION.map((s) => (
                  <option key={s} value={s}>
                    {label(s)}
                  </option>
                ))}
              </select>
            </Field>
          </div>
        )}

        <div className="step-label">
          <b>3</b> Ejecuta la sentencia
        </div>
        {tipoPrueba === 'beca' ? (
          <pre className="code-block" aria-label="Sentencia que se enviará">
            <span className="kw">INSERT INTO</span> becas_asignadas (nombre_beca, porcentaje, fecha_inicio, fecha_fin, id_estudiante){'\n'}
            <span className="kw">VALUES</span> (<span className="str">'{pruebaBeca.nombre_beca}'</span>,{' '}
            <span className="nm">{pruebaBeca.porcentaje || '?'}</span>,{' '}
            <span className="str">'{pruebaBeca.fecha_inicio}'</span>, <span className="kw">NULL</span>,{' '}
            <span className="nm">{pruebaBeca.id_estudiante || '?'}</span>);
          </pre>
        ) : (
          <pre className="code-block" aria-label="Sentencia que se enviará">
            <span className="kw">INSERT INTO</span> inscripciones_materias (id_estudiante, id_grupo, estatus){'\n'}
            <span className="kw">VALUES</span> (<span className="nm">{prueba.id_estudiante || '?'}</span>,{' '}
            <span className="nm">{prueba.id_grupo || '?'}</span>, <span className="str">'{prueba.estatus}'</span>);
          </pre>
        )}

        <div className="row-end">
          <button className="btn btn-primary" onClick={ejecutar} disabled={ejecutando || preparando}>
            {ejecutando ? <Spinner small /> : <Play size={15} strokeWidth={2} />} Ejecutar INSERT
          </button>
        </div>

        {resultado && (
          <div className={`result ${resultado.ok ? 'result-ok' : 'result-fail'}`} aria-live="polite">
            <div className="result-head">
              <IconoResultado size={18} strokeWidth={1.9} />
              <strong>
                {resultado.ok ? 'INSERT aceptado' : rechazadoPorTrigger ? 'El trigger detuvo el INSERT' : 'La petición falló'}
              </strong>
              <span className="result-status">HTTP {resultado.status || '—'}</span>
              <span className="result-time">{resultado.ms} ms</span>
            </div>
            {resultado.regla && <code className="rule-tag">{resultado.regla}</code>}
            <p className="result-msg">{stripRulePrefix(resultado.mensaje)}</p>
            {resultado.ok && !resultado.revertida && (
              <button className="btn btn-ghost btn-sm" onClick={revertir} disabled={revirtiendo}>
                {revirtiendo ? <Spinner small /> : <Undo2 size={14} strokeWidth={1.9} />} Deshacer inscripción de prueba
              </button>
            )}
            {resultado.revertida && <span className="muted small">La inscripción de prueba ya se eliminó.</span>}
          </div>
        )}
      </section>

      <aside className="lab-side">
        <section className="card">
          <div className="card-header">
            <h3>Triggers del Sprint 4</h3>
            <span className="card-caption">{TRIGGERS.length} reglas</span>
          </div>
          <ul className="trigger-list">
            {TRIGGERS.map((t) => {
              const activo = presentes ? presentes.includes(t.nombre) : null;
              return (
                <li key={t.nombre} className="trigger-item">
                  <div className="trigger-top">
                    <code>{t.nombre}</code>
                    {activo === null ? (
                      <Badge tone="stone">Sin verificar</Badge>
                    ) : activo ? (
                      <Badge tone="sage">Instalado</Badge>
                    ) : (
                      <Badge tone="peach">No instalado</Badge>
                    )}
                  </div>
                  <span className="trigger-meta">
                    {t.evento} · {t.tabla} · {t.sqlstate}
                  </span>
                  <p>{t.descripcion}</p>
                  {t.endpoint ? (
                    <span className="trigger-link">
                      <Zap size={13} strokeWidth={2} /> Se prueba en este panel
                    </span>
                  ) : (
                    <details>
                      <summary>Ver SQL de demostración</summary>
                      <pre className="code-block code-sm">{t.sqlDemo}</pre>
                    </details>
                  )}
                </li>
              );
            })}
          </ul>
        </section>

        <section className="card">
          <div className="card-header">
            <div>
              <h3>Bitácora</h3>
              <p>Intentos de esta sesión, del más reciente al más antiguo.</p>
            </div>
            {bitacora.length > 0 && (
              <button className="btn btn-quiet btn-sm" onClick={limpiarBitacora}>
                Limpiar
              </button>
            )}
          </div>
          {bitacora.length === 0 ? (
            <EmptyState icon={History} title="Sin intentos todavía">
              Ejecuta un escenario y aquí quedará el registro.
            </EmptyState>
          ) : (
            <ol className="log-list">
              {bitacora.map((b) => (
                <li key={b.id} className={b.status === 201 ? 'log-ok' : 'log-fail'}>
                  <div className="log-top">
                    <span className="log-status">{b.status || 'red'}</span>
                    <strong>{b.origen}</strong>
                    <span className="log-time">
                      {b.hora.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                    </span>
                  </div>
                  <span className="log-payload">
                    {b.payload?.nombre_beca
                      ? `estudiante ${b.payload?.id_estudiante} · ${b.payload?.nombre_beca} (${b.payload?.porcentaje}%)`
                      : `estudiante ${b.payload?.id_estudiante} · grupo ${b.payload?.id_grupo}`}
                  </span>
                  <p>{stripRulePrefix(b.mensaje)}</p>
                </li>
              ))}
            </ol>
          )}
        </section>
      </aside>
    </div>
  );
}

// ----------------------------------------------------------------------------
// Caja de rechazo: resalta el nombre del trigger o constraint del mensaje
// ----------------------------------------------------------------------------
function RechazoBox({ mensaje, className = '' }) {
  const regla = extractRuleName(mensaje);
  const esTrigger = regla?.startsWith('trg_');
  return (
    <div className={`result result-fail ${className}`} role="alert">
      <div className="result-head">
        <ShieldAlert size={18} strokeWidth={1.9} />
        <strong>{esTrigger ? 'La base de datos rechazó el movimiento' : 'No se pudo guardar'}</strong>
        {regla && <code className="rule-tag">{regla}</code>}
      </div>
      <p className="result-msg">{stripRulePrefix(mensaje)}</p>
    </div>
  );
}
