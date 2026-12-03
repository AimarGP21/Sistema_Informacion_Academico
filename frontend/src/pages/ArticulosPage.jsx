// ============================================================================
// SISTEMA DE INFORMACIÓN ACADÉMICA (SIA) - CUCEI / UDG
// Biblioteca: consulta de artículos científicos (solo lectura, cualquier rol)
// Archivo: frontend/src/pages/ArticulosPage.jsx
// ============================================================================
// Backend: GET /api/mongo/articulos (mongo_crud.router.py), colección
// articulos_publicados. Búsqueda por DOI (parcial), título/revista y cuartil.
// ============================================================================
import { useCallback, useEffect, useState } from 'react';
import { BookOpen, Eye, FilterX, SearchX } from 'lucide-react';
import { getErrorMessage, mongoApi } from '../services/api.js';
import {
  Badge,
  EmptyState,
  ErrorBanner,
  IconButton,
  Modal,
  Pagination,
  RefreshButton,
  SearchField,
  TableLoading,
  useDebounced,
} from '../components/ui.jsx';

const CUARTILES = ['Q1', 'Q2', 'Q3', 'Q4', 'NA'];
const TONO_CUARTIL = { Q1: 'sage', Q2: 'sky', Q3: 'butter', Q4: 'peach', NA: 'stone' };

function CuartilBadge({ value }) {
  return (
    <Badge tone={TONO_CUARTIL[value] || 'stone'} value={value}>
      {value === 'NA' ? 'Sin cuartil' : value}
    </Badge>
  );
}

function DetalleArticulo({ articulo }) {
  const { revista = {}, autores = [] } = articulo;
  return (
    <div className="detail">
      <h3>{articulo.titulo_articulo}</h3>
      {articulo.abstract && <p>{articulo.abstract}</p>}
      <dl className="detail-grid">
        <dt>DOI</dt>
        <dd className="mono">{articulo.doi}</dd>
        <dt>Revista</dt>
        <dd>
          {revista.nombre_revista || '—'}
          {revista.issn && <span className="cell-sub mono">ISSN {revista.issn}</span>}
        </dd>
        <dt>Indexación</dt>
        <dd>{revista.indexacion || '—'}</dd>
        <dt>Año</dt>
        <dd className="mono">{articulo.anio_publicacion ?? '—'}</dd>
        <dt>Cuartil</dt>
        <dd>
          <CuartilBadge value={articulo.cuartil} />
        </dd>
        <dt>Factor de impacto</dt>
        <dd className="mono">{articulo.factor_impacto ?? '—'}</dd>
        <dt>Afiliación UdeG</dt>
        <dd>{articulo.afiliacion_udg ? 'Sí' : 'No'}</dd>
        <dt>Autores</dt>
        <dd>
          {autores.length === 0
            ? '—'
            : autores.map((a) => (
                <span key={a.orden_autoria} className="cell-sub" style={{ color: 'var(--ink)' }}>
                  {a.orden_autoria}. {a.nombre}
                  {a.filiacion ? ` · ${a.filiacion}` : ''}
                  {a.es_autor_correspondencia ? ' (correspondencia)' : ''}
                </span>
              ))}
        </dd>
      </dl>
    </div>
  );
}

export default function ArticulosPage() {
  const [doi, setDoi] = useState('');
  const [texto, setTexto] = useState('');
  const [cuartil, setCuartil] = useState('');
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(25);
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [seleccionado, setSeleccionado] = useState(null);

  const doiBuscado = useDebounced(doi);
  const textoBuscado = useDebounced(texto);

  const cargar = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setRows(
        await mongoApi.listArticulos({
          doi: doiBuscado.trim(),
          search: textoBuscado.trim(),
          cuartil,
          skip: page * pageSize,
          limit: pageSize,
        }),
      );
    } catch (err) {
      setError(getErrorMessage(err, 'No fue posible cargar los artículos.'));
    } finally {
      setLoading(false);
    }
  }, [doiBuscado, textoBuscado, cuartil, page, pageSize]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  useEffect(() => {
    setPage(0);
  }, [doiBuscado, textoBuscado, cuartil, pageSize]);

  const hayFiltros = Boolean(doi || texto || cuartil);
  const limpiar = () => {
    setDoi('');
    setTexto('');
    setCuartil('');
  };

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1>Artículos científicos</h1>
          <p>Publicaciones de los investigadores del centro. Busca por DOI para encontrar un artículo exacto.</p>
        </div>
      </header>

      <section className="card">
        <div className="toolbar">
          <SearchField
            value={doi}
            onChange={(e) => setDoi(e.target.value)}
            placeholder="Buscar por DOI"
            label="Buscar por DOI"
          />
          <SearchField
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            placeholder="Título o revista"
            label="Buscar por título o revista"
          />
          <select value={cuartil} onChange={(e) => setCuartil(e.target.value)} aria-label="Filtrar por cuartil">
            <option value="">Todos los cuartiles</option>
            {CUARTILES.map((q) => (
              <option key={q} value={q}>
                {q === 'NA' ? 'Sin cuartil' : q}
              </option>
            ))}
          </select>
          <div className="toolbar-spacer" />
          {hayFiltros && <IconButton icon={FilterX} label="Quitar filtros" onClick={limpiar} />}
          <RefreshButton onClick={cargar} loading={loading} />
        </div>

        <ErrorBanner message={error} onRetry={cargar} />

        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Artículo</th>
                <th className="num">Año</th>
                <th>Cuartil</th>
                <th className="actions">
                  <span className="sr-only">Acciones</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={5}>
                    <TableLoading text="Buscando artículos" />
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={5}>
                    <EmptyState
                      icon={hayFiltros ? SearchX : BookOpen}
                      title={hayFiltros ? 'Ningún artículo coincide' : 'Todavía no hay artículos'}
                    >
                      {hayFiltros ? 'Revisa el DOI o quita los filtros.' : null}
                    </EmptyState>
                  </td>
                </tr>
              ) : (
                rows.map((a) => (
                  <tr key={a.id}>
                    <td>
                      <span className="cell-strong">{a.titulo_articulo}</span>
                      <span className="cell-sub">
                        <span className="mono">{a.doi}</span> · {a.revista?.nombre_revista}
                      </span>
                    </td>
                    <td className="num mono">{a.anio_publicacion}</td>
                    <td>
                      <CuartilBadge value={a.cuartil} />
                    </td>
                    <td className="actions">
                      <div className="row-actions">
                        <IconButton icon={Eye} label={`Ver detalle de ${a.doi}`} onClick={() => setSeleccionado(a)} />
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
      </section>

      <Modal
        open={Boolean(seleccionado)}
        title="Detalle del artículo"
        subtitle={seleccionado?.doi}
        onClose={() => setSeleccionado(null)}
        size="lg"
      >
        {seleccionado && <DetalleArticulo articulo={seleccionado} />}
      </Modal>
    </div>
  );
}
