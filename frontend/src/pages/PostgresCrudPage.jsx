// ============================================================================
// SISTEMA DE INFORMACIÓN ACADÉMICA (SIA) - CUCEI / UDG
// CRUD PostgreSQL (Módulos 4 y 5): estudiantes, inscripciones y becas
// Archivo: frontend/src/pages/PostgresCrudPage.jsx
// ============================================================================
// Backend: backend/app/routers/sql_crud.router.py  (prefijo /api/sql)
//   - estudiantes              -> tabla + modal alta/edición + baja
//   - inscripciones_materias   -> tabla + modal alta/edición + baja
//   - becas_asignadas          -> tabla + modal de asignación + baja
//   Los rechazos de la base de datos (RAISE EXCEPTION) se muestran en el formulario.
// ============================================================================
import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Award, BookOpen, FilterX, Pencil, Plus, SearchX, ShieldAlert, Trash2, Users } from 'lucide-react';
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

const TABS = MODULO_ESCOLAR.apartados;

// ============================================================================
// Página principal
// ============================================================================
export default function PostgresCrudPage() {
  const [params, setParams] = useSearchParams();
  const tab = vistaActiva(MODULO_ESCOLAR, params.get('vista'));
  const setTab = useCallback((vista) => setParams({ vista }), [setParams]);
  const [health, setHealth] = useState({ state: 'loading' });
  const [filtroInscripciones, setFiltroInscripciones] = useState({
    id_estudiante: '',
    id_grupo: '',
    estatus: '',
  });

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

  const verInscripcionesDe = (idEstudiante) => {
    setFiltroInscripciones({
      id_estudiante: String(idEstudiante),
      id_grupo: '',
      estatus: '',
    });
    setTab('inscripciones');
  };

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1>Control escolar</h1>
          <p>Padrón de estudiantes, inscripciones a materias y becas.</p>
        </div>
        <div className="header-side">
          {health.state === 'loading' && <StatusDot state="idle" label="Verificando conexión" />}
          {health.state === 'ok' && <StatusDot state="ok" label="PostgreSQL conectado" />}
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
          </button>
        ))}
      </nav>

      {tab === 'estudiantes' && <EstudiantesTab onVerInscripciones={verInscripcionesDe} />}
      {tab === 'inscripciones' && (
        <InscripcionesTab filtros={filtroInscripciones} setFiltros={setFiltroInscripciones} />
      )}
      {tab === 'becas' && <BecasTab />}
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
    if (!Number.isInteger(n) || n < 1)
      e[campo] = campo === 'id_cohorte' ? 'Elige el calendario de ingreso.' : 'Debe ser un número entero mayor que 0.';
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
  const [cohortes, setCohortes] = useState([]);

  // Catálogo de calendarios de ingreso (2026-B, 2026-A, ...) para el selector
  useEffect(() => {
    sqlApi
      .listCohortes()
      .then(setCohortes)
      .catch(() => setCohortes([]));
  }, []);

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
              <th className="num hide-md">Programa</th>
              <th>Ingreso</th>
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
                  <td className="num mono hide-md">{r.id_programa}</td>
                  <td className="mono">{r.nombre_cohorte || '—'}</td>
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
          <Field label="Calendario de ingreso" error={errores.id_cohorte} hint="A = enero, B = agosto" required>
            <select value={form.id_cohorte} onChange={cambiar('id_cohorte')}>
              <option value="">Elige un calendario</option>
              {cohortes.map((c) => (
                <option key={c.id_cohorte} value={String(c.id_cohorte)}>
                  {c.nombre_cohorte}
                </option>
              ))}
            </select>
          </Field>
          <Field
            label="Cuenta de usuario"
            error={errores.id_usuario}
            hint="ID en usuarios; no puede repetirse"
            required
          >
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
const INSCRIPCION_VACIA = {
  id_estudiante: '',
  id_grupo: '',
  fecha_inscripcion: '',
  estatus: 'inscrito',
};

function InscripcionesTab({ filtros, setFiltros }) {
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
    setForm({
      ...INSCRIPCION_VACIA,
      id_estudiante: filtros.id_estudiante,
      id_grupo: filtros.id_grupo,
    });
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
        const creada = await sqlApi.createInscripcion(payload);
        toast.success(
          `El alumno ${creada.id_estudiante} quedó inscrito en el grupo ${creada.id_grupo}.`,
          'Inscripción registrada',
        );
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
  // Al llegar desde "Ver materias" se filtra por un solo alumno: su nombre va arriba y no se repite por fila.
  const soloUnAlumno = Number(filtrosDebounced.id_estudiante) >= 1;
  const columnas = soloUnAlumno ? 6 : 7;

  return (
    <section className="card">
      <Alert tone="info">
        Solo se pueden inscribir alumnos activos en grupos con cupo disponible. Si no se cumple, verás el motivo del
        rechazo al guardar.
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

      {soloUnAlumno && rows.length > 0 && (
        <p className="cell-sub" style={{ margin: '0 0 12px', color: 'var(--ink)' }}>
          Materias de <strong>{rows[0].estudiante}</strong> <span className="mono">({rows[0].matricula})</span>
        </p>
      )}

      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Materia</th>
              <th>Grupo</th>
              <th>Ciclo</th>
              {!soloUnAlumno && <th>Estudiante</th>}
              <th className="hide-md">Fecha de inscripción</th>
              <th>Estatus</th>
              <th className="actions">
                <span className="sr-only">Acciones</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={columnas}>
                  <TableLoading text="Cargando inscripciones" />
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={columnas}>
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
                  <td>
                    <span className="cell-strong">{r.materia || '—'}</span>
                    <span className="cell-sub mono">{r.clave_materia}</span>
                  </td>
                  <td>
                    <span className="mono">{r.clave_grupo || r.id_grupo}</span>
                    <span className="cell-sub mono">ID {r.id_grupo}</span>
                  </td>
                  <td className="mono">{r.ciclo || '—'}</td>
                  {!soloUnAlumno && (
                    <td>
                      <span className="cell-strong">{r.estudiante || r.id_estudiante}</span>
                      <span className="cell-sub mono">{r.matricula}</span>
                    </td>
                  )}
                  <td className="hide-md">{fmtDate(r.fecha_inscripcion)}</td>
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
        title={
          modal?.modo === 'crear'
            ? 'Nueva inscripción'
            : `Alumno ${modal?.original?.id_estudiante} en grupo ${modal?.original?.id_grupo}`
        }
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
              <strong>Baja voluntaria</strong>.
            </>
          )
        }
      />
    </section>
  );
}

// ============================================================================
// Pestaña: Becas (asignar, consultar y eliminar becas de los alumnos)
// La base de datos solo permite becas a alumnos activos y la Beca de
// Excelencia Académica exige promedio de 8.50 o más.
// ============================================================================
const TIPOS_BECA = [
  'Beca Alimentaria',
  'Beca Cultural',
  'Beca de Excelencia Académica',
  'Beca de Inclusión Educativa',
  'Beca de Manutención',
  'Beca de Movilidad Estudiantil',
  'Beca de Posgrado',
  'Beca de Transporte',
  'Beca Deportiva',
];
const BECA_VACIA = {
  id_estudiante: '',
  nombre_beca: TIPOS_BECA[0],
  porcentaje: '100',
  fecha_inicio: '',
  fecha_fin: '',
};

function validarBeca(f) {
  const e = {};
  const id = Number(f.id_estudiante);
  if (!Number.isInteger(id) || id < 1) e.id_estudiante = 'Debe ser un número entero mayor que 0.';
  const pct = Number(f.porcentaje);
  if (!Number.isInteger(pct) || pct < 1 || pct > 100) e.porcentaje = 'Entre 1 y 100.';
  if (!f.fecha_inicio) e.fecha_inicio = 'Elige la fecha de inicio.';
  if (f.fecha_fin && f.fecha_inicio && f.fecha_fin < f.fecha_inicio) e.fecha_fin = 'Debe ser posterior al inicio.';
  return e;
}

function BecasTab() {
  const toast = useToast();
  const [idEstudiante, setIdEstudiante] = useState('');
  const [tipo, setTipo] = useState('');
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(10);
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [abierto, setAbierto] = useState(false);
  const [form, setForm] = useState(BECA_VACIA);
  const [errores, setErrores] = useState({});
  const [errorModal, setErrorModal] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [aEliminar, setAEliminar] = useState(null);
  const [eliminando, setEliminando] = useState(false);

  const idBuscado = useDebounced(idEstudiante);

  const cargar = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setRows(
        await sqlApi.listBecas({
          id_estudiante: idBuscado,
          nombre_beca: tipo,
          skip: page * pageSize,
          limit: pageSize,
        }),
      );
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [idBuscado, tipo, page, pageSize]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  useEffect(() => setPage(0), [idBuscado, tipo, pageSize]);

  const cambiar = (campo) => (e) => {
    setForm((f) => ({ ...f, [campo]: e.target.value }));
    setErrores((er) => ({ ...er, [campo]: undefined }));
  };

  const abrir = () => {
    setForm({
      ...BECA_VACIA,
      fecha_inicio: new Date().toISOString().slice(0, 10),
    });
    setErrores({});
    setErrorModal('');
    setAbierto(true);
  };

  const guardar = async (e) => {
    e.preventDefault();
    const v = validarBeca(form);
    setErrores(v);
    if (Object.keys(v).length) return;
    setGuardando(true);
    setErrorModal('');
    try {
      const creada = await sqlApi.createBeca({
        id_estudiante: Number(form.id_estudiante),
        nombre_beca: form.nombre_beca,
        porcentaje: Number(form.porcentaje),
        fecha_inicio: form.fecha_inicio,
        fecha_fin: form.fecha_fin || null,
      });
      toast.success(`${creada.nombre_beca} asignada al alumno ${creada.id_estudiante}.`, 'Beca asignada');
      setAbierto(false);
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
      const res = await sqlApi.deleteBeca(aEliminar.id_beca);
      toast.success(res.mensaje || 'La beca se eliminó.', 'Beca eliminada');
      setAEliminar(null);
      cargar();
    } catch (err) {
      toast.error(getErrorMessage(err), 'No se pudo eliminar');
    } finally {
      setEliminando(false);
    }
  };

  const hayFiltros = Boolean(idEstudiante || tipo);

  return (
    <section className="card">
      <Alert tone="info">
        Solo los alumnos activos pueden recibir una beca vigente. La Beca de Excelencia Académica requiere promedio de
        8.50 o más.
      </Alert>

      <div className="toolbar">
        <input
          type="number"
          min={1}
          placeholder="ID de estudiante"
          value={idEstudiante}
          onChange={(e) => setIdEstudiante(e.target.value)}
          aria-label="Filtrar por ID de estudiante"
        />
        <select value={tipo} onChange={(e) => setTipo(e.target.value)} aria-label="Filtrar por tipo de beca">
          <option value="">Todas las becas</option>
          {TIPOS_BECA.map((b) => (
            <option key={b} value={b}>
              {b}
            </option>
          ))}
        </select>
        <div className="toolbar-spacer" />
        {hayFiltros && (
          <IconButton
            icon={FilterX}
            label="Quitar filtros"
            onClick={() => {
              setIdEstudiante('');
              setTipo('');
            }}
          />
        )}
        <RefreshButton onClick={cargar} loading={loading} />
        <button className="btn btn-primary" onClick={abrir}>
          <Plus size={16} strokeWidth={2} /> Asignar beca
        </button>
      </div>

      <ErrorBanner message={error} onRetry={cargar} />

      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Beca</th>
              <th className="num">Estudiante</th>
              <th className="num">Porcentaje</th>
              <th className="hide-md">Inicio</th>
              <th className="hide-md">Fin</th>
              <th className="actions">
                <span className="sr-only">Acciones</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={6}>
                  <TableLoading text="Cargando becas" />
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={6}>
                  <EmptyState
                    icon={hayFiltros ? SearchX : Award}
                    title={hayFiltros ? 'Ninguna beca coincide' : 'No hay becas asignadas'}
                  >
                    {hayFiltros
                      ? 'Prueba con otro alumno o tipo de beca.'
                      : 'Asigna la primera con el botón Asignar beca.'}
                  </EmptyState>
                </td>
              </tr>
            ) : (
              rows.map((b) => (
                <tr key={b.id_beca}>
                  <td>
                    <span className="cell-strong">{b.nombre_beca}</span>
                    <span className="cell-sub">ID {b.id_beca}</span>
                  </td>
                  <td className="num mono">{b.id_estudiante}</td>
                  <td className="num mono">{b.porcentaje}%</td>
                  <td className="hide-md">{fmtDate(b.fecha_inicio)}</td>
                  <td className="hide-md">{b.fecha_fin ? fmtDate(b.fecha_fin) : 'Vigente'}</td>
                  <td className="actions">
                    <div className="row-actions">
                      <IconButton
                        icon={Trash2}
                        tone="danger"
                        label={`Eliminar beca ${b.id_beca}`}
                        onClick={() => setAEliminar(b)}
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
        open={abierto}
        title="Asignar beca"
        subtitle="La beca queda ligada al alumno por su ID"
        onClose={() => !guardando && setAbierto(false)}
        footer={
          <>
            <div className="toolbar-spacer" />
            <button className="btn btn-ghost" onClick={() => setAbierto(false)} disabled={guardando}>
              Cancelar
            </button>
            <button className="btn btn-primary" form="form-beca" type="submit" disabled={guardando}>
              {guardando && <Spinner small />} Asignar beca
            </button>
          </>
        }
      >
        <form id="form-beca" className="form-grid" onSubmit={guardar} noValidate>
          {errorModal && <RechazoBox mensaje={errorModal} className="span-2" />}
          <Field label="ID de estudiante" error={errores.id_estudiante} required>
            <input type="number" min={1} value={form.id_estudiante} onChange={cambiar('id_estudiante')} />
          </Field>
          <Field label="Tipo de beca" required>
            <select value={form.nombre_beca} onChange={cambiar('nombre_beca')}>
              {TIPOS_BECA.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Porcentaje" error={errores.porcentaje} required>
            <input type="number" min={1} max={100} value={form.porcentaje} onChange={cambiar('porcentaje')} />
          </Field>
          <span />
          <Field label="Fecha de inicio" error={errores.fecha_inicio} required>
            <input type="date" value={form.fecha_inicio} onChange={cambiar('fecha_inicio')} />
          </Field>
          <Field label="Fecha de fin" error={errores.fecha_fin} hint="Déjala vacía si sigue vigente">
            <input type="date" value={form.fecha_fin} onChange={cambiar('fecha_fin')} />
          </Field>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(aEliminar)}
        title="¿Eliminar esta beca?"
        busy={eliminando}
        onCancel={() => setAEliminar(null)}
        onConfirm={eliminar}
        confirmText="Eliminar beca"
        message={
          aEliminar && (
            <>
              Se eliminará la <strong>{aEliminar.nombre_beca}</strong> del alumno{' '}
              <strong>{aEliminar.id_estudiante}</strong>. Esta acción no se puede deshacer.
            </>
          )
        }
      />
    </section>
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
