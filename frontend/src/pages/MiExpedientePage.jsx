// ============================================================================
// SISTEMA DE INFORMACIÓN ACADÉMICA (SIA) - CUCEI / UDG
// Portal del alumno: "Mi expediente" (solo lectura, solo sus propios datos)
// Archivo: frontend/src/pages/MiExpedientePage.jsx
// ============================================================================
// Backend: GET /api/sql/mi-expediente (sql_crud.router.py). El alumno se
// identifica por el id_usuario de su JWT, así que no puede ver a otros alumnos.
// ============================================================================
import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Award, BookOpen, GraduationCap, Star, UserX } from 'lucide-react';
import { getErrorMessage, sqlApi } from '../services/api.js';
import { MODULO_EXPEDIENTE, vistaActiva } from '../components/modulos.js';
import {
  Badge,
  EmptyState,
  ErrorBanner,
  RefreshButton,
  Spinner,
  TableLoading,
  fmtDate,
  label,
} from '../components/ui.jsx';

function fmtCalificacion(valor) {
  if (valor === null || valor === undefined) return '—';
  return Number(valor).toLocaleString('es-MX', { minimumFractionDigits: 1, maximumFractionDigits: 2 });
}

export default function MiExpedientePage() {
  const [params, setParams] = useSearchParams();
  const tab = vistaActiva(MODULO_EXPEDIENTE, params.get('vista'));
  const [datos, setDatos] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [sinVinculo, setSinVinculo] = useState(false);

  const cargar = useCallback(async () => {
    setLoading(true);
    setError(null);
    setSinVinculo(false);
    try {
      setDatos(await sqlApi.miExpediente());
    } catch (err) {
      if (err.response?.status === 404) setSinVinculo(true);
      else setError(getErrorMessage(err, 'No fue posible cargar tu expediente.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    cargar();
  }, [cargar]);

  const alumno = datos?.estudiante;
  const materias = datos?.materias || [];
  const becas = datos?.becas || [];
  const creditosInscritos = materias
    .filter((m) => m.estatus !== 'baja_voluntaria')
    .reduce((total, m) => total + Number(m.creditos || 0), 0);

  const kpis = [
    {
      titulo: 'Promedio general',
      valor: fmtCalificacion(alumno?.promedio),
      sub: 'Según tu expediente',
      icon: Star,
      tone: 'butter',
    },
    {
      titulo: 'Créditos cursados',
      valor: alumno?.creditos_cursados ?? '—',
      sub: 'Acumulados',
      icon: GraduationCap,
      tone: 'sage',
    },
    {
      titulo: 'Materias',
      valor: materias.length,
      sub: `${creditosInscritos} créditos registrados`,
      icon: BookOpen,
      tone: 'sky',
    },
    { titulo: 'Becas', valor: becas.length, sub: becas.length ? 'Asignadas' : 'Sin becas', icon: Award, tone: 'lilac' },
  ];

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1>{tab === 'becas' ? 'Mis becas' : 'Mi expediente'}</h1>
          <p>Si algún dato no es correcto, acude a Control Escolar.</p>
        </div>
        <div className="header-side">
          <RefreshButton onClick={cargar} loading={loading} />
        </div>
      </header>

      <ErrorBanner message={error} onRetry={cargar} />

      <nav className="tabs" role="tablist" aria-label="Secciones de mi expediente">
        {MODULO_EXPEDIENTE.apartados.map(({ vista, titulo, icon: Icono }) => (
          <button
            key={vista}
            role="tab"
            aria-selected={tab === vista}
            className={`tab ${tab === vista ? 'active' : ''}`}
            onClick={() => setParams({ vista })}
          >
            <Icono size={16} strokeWidth={1.8} aria-hidden="true" />
            {titulo}
          </button>
        ))}
      </nav>

      {sinVinculo && (
        <section className="card">
          <EmptyState icon={UserX} title="Tu cuenta todavía no tiene expediente">
            Tu usuario no está vinculado a un registro de alumno. Control Escolar debe darte de alta con tu matrícula.
          </EmptyState>
        </section>
      )}

      {loading && !datos && (
        <section className="card">
          <TableLoading text="Cargando tu expediente" />
        </section>
      )}

      {alumno && tab === 'resumen' && (
        <>
          <section className="card">
            <div className="card-header">
              <div>
                <h2>
                  {alumno.nombre} {alumno.apellido}
                </h2>
                <p>{alumno.programa}</p>
              </div>
              <Badge value={alumno.estatus_escolar} />
            </div>
            <dl className="detail-grid">
              <dt>Matrícula</dt>
              <dd className="mono">{alumno.matricula}</dd>
              <dt>Estatus escolar</dt>
              <dd>{label(alumno.estatus_escolar)}</dd>
              <dt>Programa</dt>
              <dd>
                {alumno.programa} <span className="cell-sub">{alumno.nivel}</span>
              </dd>
              <dt>Calendario de ingreso</dt>
              <dd className="mono">{alumno.nombre_cohorte}</dd>
            </dl>
          </section>

          <div className="kpi-grid kpi-grid-4">
            {kpis.map(({ titulo, valor, sub, icon: Icono, tone }) => (
              <div key={titulo} className="kpi">
                <div className="kpi-top">
                  <span className="kpi-label">{titulo}</span>
                  <span className={`tile-icon tone-${tone}`}>
                    <Icono size={15} strokeWidth={1.8} />
                  </span>
                </div>
                <strong className="kpi-value">{loading ? <Spinner small /> : valor}</strong>
                <span className="kpi-sub">{sub}</span>
              </div>
            ))}
          </div>

          <section className="card">
            <div className="card-header">
              <div>
                <h2>Mis materias</h2>
                <p>Materias inscritas por ciclo. La calificación es el promedio ponderado de tus evaluaciones.</p>
              </div>
              <span className="card-caption">{materias.length} registros</span>
            </div>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Materia</th>
                    <th className="hide-md">Grupo</th>
                    <th>Ciclo</th>
                    <th className="num hide-md">Créditos</th>
                    <th>Estatus</th>
                    <th className="num">Calificación</th>
                  </tr>
                </thead>
                <tbody>
                  {materias.length === 0 ? (
                    <tr>
                      <td colSpan={6}>
                        <EmptyState icon={BookOpen} title="No tienes materias inscritas">
                          Cuando Control Escolar registre tu inscripción aparecerá aquí.
                        </EmptyState>
                      </td>
                    </tr>
                  ) : (
                    materias.map((m) => (
                      <tr key={m.id_grupo}>
                        <td>
                          <span className="cell-strong">{m.materia}</span>
                          <span className="cell-sub mono">{m.clave_materia}</span>
                        </td>
                        <td className="hide-md">
                          <span className="mono">{m.clave_grupo}</span>
                          <span className="cell-sub">{m.aula}</span>
                        </td>
                        <td className="mono">{m.ciclo}</td>
                        <td className="num mono hide-md">{m.creditos}</td>
                        <td>
                          <Badge value={m.estatus} />
                        </td>
                        <td className="num mono">{fmtCalificacion(m.calificacion)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      {alumno && tab === 'becas' && (
        <section className="card">
          <div className="card-header">
            <div>
              <h2>Mis becas</h2>
              <p>Becas vigentes o históricas asignadas a tu matrícula.</p>
            </div>
          </div>
          {becas.length === 0 ? (
            <EmptyState icon={Award} title="No tienes becas asignadas" />
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Beca</th>
                    <th className="num">Porcentaje</th>
                    <th>Inicio</th>
                    <th>Fin</th>
                  </tr>
                </thead>
                <tbody>
                  {becas.map((b) => (
                    <tr key={b.id_beca}>
                      <td className="cell-strong">{b.nombre_beca}</td>
                      <td className="num mono">{b.porcentaje}%</td>
                      <td>{fmtDate(b.fecha_inicio)}</td>
                      <td>{b.fecha_fin ? fmtDate(b.fecha_fin) : 'Vigente'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
