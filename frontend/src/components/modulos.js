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
  GraduationCap,
  IdCard,
  Leaf,
  Library,
  Users,
} from 'lucide-react';

// Roles que pueden entrar a cada módulo (deben coincidir con backend/app/core/permisos.py).
// El backend es quien realmente bloquea (HTTP 403); aquí solo se oculta lo que no aplica.
export const ROLES_CONTROL_ESCOLAR = ['Administrador', 'Control_Escolar', 'Coordinador_Academico'];
export const ROLES_INVESTIGACION = ['Administrador', 'Coordinador_Academico', 'Profesor_Investigador'];
export const ROLES_EXPEDIENTE = ['Estudiante'];
// Artículos científicos: solo consulta, para cualquier rol (incluido el alumno)
export const ROLES_ARTICULOS = [...new Set([...ROLES_CONTROL_ESCOLAR, ...ROLES_INVESTIGACION, ...ROLES_EXPEDIENTE])];

export const MODULO_ESCOLAR = {
  key: 'escolar',
  ruta: '/postgres',
  titulo: 'Control escolar',
  motor: 'PostgreSQL',
  roles: ROLES_CONTROL_ESCOLAR,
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
  roles: ROLES_INVESTIGACION,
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

export const MODULO_EXPEDIENTE = {
  key: 'expediente',
  ruta: '/expediente',
  titulo: 'Alumno',
  motor: 'PostgreSQL',
  roles: ROLES_EXPEDIENTE,
  tone: 'sky',
  icon: GraduationCap,
  descripcion: 'Tus datos escolares, materias inscritas, calificaciones y becas.',
  apartados: [
    {
      vista: 'resumen',
      titulo: 'Mi expediente',
      descripcion: 'Consulta tu situación escolar, tus materias y tus becas.',
      icon: IdCard,
      tone: 'sky',
    },
  ],
};

export const MODULO_ARTICULOS = {
  key: 'biblioteca',
  ruta: '/articulos',
  titulo: 'Biblioteca',
  motor: 'MongoDB',
  roles: ROLES_ARTICULOS,
  tone: 'lilac',
  icon: Library,
  descripcion: 'Artículos científicos publicados por el centro, solo para consulta.',
  apartados: [
    {
      vista: 'articulos',
      titulo: 'Artículos científicos',
      descripcion: 'Busca un artículo por su DOI, título o revista.',
      icon: BookOpen,
      tone: 'lilac',
    },
  ],
};

export const MODULOS = [MODULO_EXPEDIENTE, MODULO_ESCOLAR, MODULO_INVESTIGACION, MODULO_ARTICULOS];

/** ¿Alguno de los roles del usuario está permitido? */
export function tieneAlgunRol(rolesUsuario, permitidos) {
  const roles = Array.isArray(rolesUsuario) ? rolesUsuario : [];
  return roles.some((r) => permitidos.includes(r));
}

/** Módulos visibles para el usuario según sus roles (un usuario con varios roles los suma). */
export function modulosParaRoles(rolesUsuario) {
  return MODULOS.filter((m) => tieneAlgunRol(rolesUsuario, m.roles));
}

/** URL de un apartado, p. ej. /postgres?vista=inscripciones */
export function rutaApartado(modulo, apartado) {
  return `${modulo.ruta}?vista=${apartado.vista}`;
}

/** Vista activa a partir del parámetro ?vista (la primera si no es válida). */
export function vistaActiva(modulo, valor) {
  return modulo.apartados.some((a) => a.vista === valor) ? valor : modulo.apartados[0].vista;
}
