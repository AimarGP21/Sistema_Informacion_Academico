// ============================================================================
// SISTEMA DE INFORMACIÓN ACADÉMICA (SIA) - CUCEI / UDG
// Inicio: accesos directos a cada apartado de los dos módulos
// Archivo: frontend/src/pages/InicioPage.jsx
// ============================================================================
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { MODULOS, rutaApartado } from '../components/modulos.js';

function saludo() {
  const hora = new Date().getHours();
  if (hora < 12) return 'Buenos días';
  if (hora < 19) return 'Buenas tardes';
  return 'Buenas noches';
}

function fechaDeHoy() {
  const texto = new Intl.DateTimeFormat('es-MX', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

export default function InicioPage() {
  const { user } = useAuth();
  const nombre = String(user?.username || user?.email || '').split('@')[0];

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <span className="eyebrow">
            <i className="eyebrow-dot tone-stone" aria-hidden="true" />
            Inicio <span>{fechaDeHoy()}</span>
          </span>
          <h1>
            {saludo()}
            {nombre && (
              <>
                , <em>{nombre}</em>
              </>
            )}
          </h1>
          <p>Elige un apartado para empezar. También los tienes siempre a la mano en el menú de la izquierda.</p>
        </div>
      </header>

      {MODULOS.map((modulo) => {
        const { key, titulo, motor, descripcion, tone, icon: IconoModulo } = modulo;
        return (
        <section key={key} className="home-module" aria-labelledby={`modulo-${key}`}>
          <div className="home-module-head">
            <span className={`tile-icon tone-${tone}`}>
              <IconoModulo size={16} strokeWidth={1.8} />
            </span>
            <div>
              <h2 id={`modulo-${key}`}>{titulo}</h2>
              <p>{descripcion}</p>
            </div>
            <span className="card-caption">{motor}</span>
          </div>

          <div className="shortcut-grid">
            {modulo.apartados.map((apartado) => {
              const Icono = apartado.icon;
              return (
                <Link
                  key={apartado.vista}
                  to={rutaApartado(modulo, apartado)}
                  className={`shortcut tone-${apartado.tone}`}
                >
                  <span className="shortcut-icon" aria-hidden="true">
                    <Icono size={22} strokeWidth={1.7} />
                  </span>
                  <span className="shortcut-body">
                    <strong>{apartado.titulo}</strong>
                    <span>{apartado.descripcion}</span>
                  </span>
                  <span className="shortcut-go" aria-hidden="true">
                    Abrir <ArrowRight size={15} strokeWidth={2} />
                  </span>
                </Link>
              );
            })}
          </div>
        </section>
        );
      })}
    </div>
  );
}
