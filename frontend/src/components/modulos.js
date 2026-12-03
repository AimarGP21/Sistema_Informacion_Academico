// ============================================================================
// SIA CUCEI - Mapa de navegación
// Módulos y apartados que comparten el menú lateral, la página de Inicio y las
// pestañas de cada página. La pestaña activa viaja en la URL: /postgres?vista=...
// ============================================================================
import {
  BookOpen,
  Braces,
  ChartColumn,
  Database,
  FlaskConical,
  FolderKanban,
  Leaf,
  Users,
} from 'lucide-react';

export const MODULO_ESCOLAR = {
  key: 'escolar',
  ruta: '/postgres',
  titulo: 'Control escolar',
  motor: 'PostgreSQL',
  tone: 'peri',
  icon: Database,
  descripcion: 'Padrón de estudiantes, inscripciones a materias y reglas de la base de datos.',
  apartados: [
    {
      vista: 'estudiantes',
      titulo: 'Estudiantes',
      descripcion: 'Consulta el padrón y registra, edita o da de baja alumnos.',
      icon: Users,
      tone: 'peri',
    },
    {
      vista: 'inscripciones',
      titulo: 'Inscripciones',
      descripcion: 'Inscribe alumnos en grupos y revisa el estatus de cada materia.',
      icon: BookOpen,
      tone: 'sky',
    },
    {
      vista: 'triggers',
      titulo: 'Laboratorio de triggers',
      descripcion: 'Prueba en vivo las reglas que aceptan o rechazan una inscripción.',
      icon: FlaskConical,
      tone: 'peach',
    },
  ],
};

export const MODULO_INVESTIGACION = {
  key: 'investigacion',
  ruta: '/mongo',
  titulo: 'Investigación',
  motor: 'MongoDB',
  tone: 'sage',
  icon: Leaf,
  descripcion: 'Proyectos, producción científica y propiedad intelectual del centro.',
  apartados: [
    {
      vista: 'proyectos',
      titulo: 'Proyectos',
      descripcion: 'Registra proyectos y da seguimiento a su financiamiento y vigencia.',
      icon: FolderKanban,
      tone: 'sage',
    },
    {
      vista: 'metricas',
      titulo: 'Métricas',
      descripcion: 'Presupuesto por origen, departamentos líderes y publicaciones.',
      icon: ChartColumn,
      tone: 'butter',
    },
    {
      vista: 'validador',
      titulo: 'Validador de esquema',
      descripcion: 'Envía un documento de prueba y mira qué reglas no cumple.',
      icon: Braces,
      tone: 'lilac',
    },
  ],
};

export const MODULOS = [MODULO_ESCOLAR, MODULO_INVESTIGACION];

/** URL de un apartado, p. ej. /postgres?vista=inscripciones */
export function rutaApartado(modulo, apartado) {
  return `${modulo.ruta}?vista=${apartado.vista}`;
}

/** Vista activa a partir del parámetro ?vista (la primera si no es válida). */
export function vistaActiva(modulo, valor) {
  return modulo.apartados.some((a) => a.vista === valor) ? valor : modulo.apartados[0].vista;
}
