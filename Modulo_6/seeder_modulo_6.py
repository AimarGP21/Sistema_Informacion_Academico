# ============================================================================
# Seeder del Módulo 6 (Evaluaciones y Calificaciones). Genera DML_Modulo_6.sql
# Uso: python seeder_modulo_6.py
# Requiere ejecutado previamente Modulo_5/seeder_modulo_5.py para leer los
# grupos e inscripciones exactos y garantizar 100% de integridad referencial
# con fk_calificaciones_inscripcion y fk_eval_docente_inscripcion.
# ============================================================================

import os
import re
import random
from collections import defaultdict

SEMILLA = 20261106
random.seed(SEMILLA)

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
dml_m5_path = os.path.normpath(os.path.join(BASE_DIR, '..', 'Modulo_5', 'DML_Modulo_5.sql'))
output_filename = os.path.join(BASE_DIR, 'DML_Modulo_6.sql')


def esc(texto: str) -> str:
    return texto.replace("'", "''")


def cargar_estado_modulo_5(ruta_sql: str):
    """Extrae los grupos (id_grupo -> id_ciclo) y las inscripciones reales desde DML_Modulo_5.sql."""
    if not os.path.isfile(ruta_sql):
        raise FileNotFoundError(
            f"No se encontró {ruta_sql}. Ejecuta primero Modulo_5/seeder_modulo_5.py."
        )

    contenido = open(ruta_sql, 'r', encoding='utf-8').read()

    # Grupos insertados secuencialmente (incluye el grupo de la transacción final)
    patron_grupo = re.compile(
        r"INSERT INTO grupos_clase\s*\([^)]+\)\s*VALUES\s*\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,",
        re.IGNORECASE | re.MULTILINE,
    )
    grupos_ciclo = {}
    for idx, match in enumerate(patron_grupo.finditer(contenido), start=1):
        id_ciclo = int(match.group(3))
        grupos_ciclo[idx] = id_ciclo

    # Inscripciones directas: VALUES (id_estudiante, id_grupo, 'fecha', 'estatus')
    patron_insc = re.compile(
        r"INSERT INTO inscripciones_materias\s*\([^)]+\)\s*VALUES\s*\(\s*(\d+)\s*,\s*(\d+)\s*,\s*'([^']+)'\s*,\s*'([^']+)'\s*\)",
        re.IGNORECASE,
    )
    inscripciones_por_grupo = defaultdict(list)
    for match in patron_insc.finditer(contenido):
        id_est = int(match.group(1))
        id_grp = int(match.group(2))
        estatus = match.group(4)
        inscripciones_por_grupo[id_grp].append((id_est, estatus))

    # Inscripción de la transacción final de M5 (estudiante 1 en el último grupo creado)
    ultimo_grupo_id = len(grupos_ciclo)
    if ultimo_grupo_id > 0 and (1, 'inscrito') not in inscripciones_por_grupo[ultimo_grupo_id]:
        inscripciones_por_grupo[ultimo_grupo_id].append((1, 'inscrito'))

    return grupos_ciclo, inscripciones_por_grupo


# 1. Catálogo de tipos de evaluación
TIPOS_EVALUACION = [
    ('Primer Parcial', 'Evaluación teórica/práctica del primer tercio del curso'),
    ('Segundo Parcial', 'Evaluación teórica/práctica del segundo tercio del curso'),
    ('Examen Final', 'Evaluación integral ordinaria al cierre del ciclo'),
    ('Tareas y Proyectos', 'Evaluación continua de entregables, prácticas y tareas'),
    ('Examen Extraordinario', 'Evaluación de recuperación para estudiantes no acreditados'),
]

# Fechas de evaluación coherentes por ciclo (1..6)
FECHAS_CICLO = {
    1: ('2024-03-01', '2024-04-15', '2024-05-20', '2024-05-25', '2024-05-28', '2024-05-31 18:00:00'),
    2: ('2024-09-20', '2024-11-01', '2024-12-05', '2024-12-10', '2024-12-12', '2024-12-15 18:00:00'),
    3: ('2025-03-01', '2025-04-15', '2025-05-20', '2025-05-25', '2025-05-28', '2025-05-30 18:00:00'),
    4: ('2025-09-20', '2025-11-01', '2025-12-05', '2025-12-10', '2025-12-12', '2025-12-16 18:00:00'),
    5: ('2026-03-15', '2026-04-20', '2026-05-20', '2026-05-25', '2026-05-28', '2026-05-29 18:00:00'),
    6: ('2026-09-25', '2026-11-05', '2026-12-05', '2026-12-10', '2026-12-12', '2026-12-18 18:00:00'),
}

COMENTARIOS_EVAL_DOCENTE = [
    'Excelente explicación y dominio de los temas.',
    'Puntual y siempre aclara dudas en clase.',
    'El ritmo de la clase fue algo acelerado pero buen material.',
    'Muy buen docente, evalúa con justicia.',
    'Falta mejorar la retroalimentación de las tareas.',
    'Clases muy prácticas y dinámicas.',
]

grupos_ciclo, inscripciones_por_grupo = cargar_estado_modulo_5(dml_m5_path)
total_grupos = len(grupos_ciclo)
assert total_grupos > 0, "No se encontraron grupos en DML_Modulo_5.sql"

# Preparar estructuras en memoria para reportar métricas exactas
esquemas_rows = []
esquemas_por_grupo = {}
id_esquema_count = 1

for g_id in range(1, total_grupos + 1):
    ciclo_id = grupos_ciclo[g_id]
    f_p1, f_p2, f_proy, _, _, _ = FECHAS_CICLO[ciclo_id]
    esquemas_por_grupo[g_id] = []

    for tipo_id, pct, fecha_ev in ((1, 30.00, f_p1), (2, 30.00, f_p2), (4, 40.00, f_proy)):
        esquemas_rows.append((g_id, tipo_id, pct, fecha_ev))
        esquemas_por_grupo[g_id].append(id_esquema_count)
        id_esquema_count += 1

calificaciones_rows = []
for g_id in range(1, total_grupos + 1):
    ciclo_id = grupos_ciclo[g_id]
    _, _, _, f_reg, _, _ = FECHAS_CICLO[ciclo_id]
    inscritos = inscripciones_por_grupo.get(g_id, [])

    for est_id, estatus in inscritos:
        if estatus == 'baja_voluntaria':
            continue
        for esq_id in esquemas_por_grupo[g_id]:
            if estatus == 'no_acreditado':
                calif = round(min(5.9, max(3.5, random.gauss(5.0, 0.7))), 2)
            else:
                calif = round(min(10.0, max(6.0, random.gauss(8.3, 1.0))), 2)
            calificaciones_rows.append((est_id, g_id, esq_id, calif, f_reg))

actas_rows = []
for g_id in range(1, total_grupos + 1):
    ciclo_id = grupos_ciclo[g_id]
    _, _, _, _, _, f_cierre = FECHAS_CICLO[ciclo_id]
    estatus = 'cerrada' if ciclo_id < 6 else 'borrador'
    obs = (
        'Acta ordinaria validada por departamento'
        if estatus == 'cerrada'
        else 'Captura de calificaciones en proceso'
    )
    actas_rows.append((g_id, f_cierre, estatus, obs))

eval_docentes_rows = []
for g_id in range(1, total_grupos + 1):
    ciclo_id = grupos_ciclo[g_id]
    if ciclo_id >= 6:
        continue  # Solo grupos de ciclos concluidos
    _, _, _, _, f_eval, _ = FECHAS_CICLO[ciclo_id]
    inscritos_ids = [est_id for est_id, _ in inscripciones_por_grupo.get(g_id, [])]
    if not inscritos_ids:
        continue
    muestra = sorted(random.sample(inscritos_ids, max(1, int(len(inscritos_ids) * 0.65))))
    for est_id in muestra:
        p_dom = random.choices([3, 4, 5], weights=[10, 40, 50], k=1)[0]
        p_ped = random.choices([3, 4, 5], weights=[15, 45, 40], k=1)[0]
        p_pun = random.choices([3, 4, 5], weights=[5, 30, 65], k=1)[0]
        com = random.choice(COMENTARIOS_EVAL_DOCENTE)
        eval_docentes_rows.append((est_id, g_id, p_dom, p_ped, p_pun, com, f_eval))

# Elegir el último grupo (ciclo 6, en borrador, donde el estudiante 1 está inscrito desde M5)
grupo_tx = total_grupos
est_tx = inscripciones_por_grupo[grupo_tx][0][0]

with open(output_filename, 'w', encoding='utf-8') as f:
    f.write("-- DML Módulo 6: Evaluaciones y Calificaciones (generado con seeder_modulo_6.py)\n")
    f.write("-- Ejecutar después de los Módulos 1, 2, 3, 4 y 5\n\n")

    f.write(f"-- 1. tipos_evaluacion ({len(TIPOS_EVALUACION)} registros)\n")
    for nombre, desc in TIPOS_EVALUACION:
        f.write(
            f"INSERT INTO tipos_evaluacion (nombre, descripcion) "
            f"VALUES ('{esc(nombre)}', '{esc(desc)}');\n"
        )
    f.write("\n")

    f.write(f"-- 2. esquemas_evaluacion ({len(esquemas_rows)} registros)\n")
    for g_id, tipo_id, pct, fecha_ev in esquemas_rows:
        f.write(
            f"INSERT INTO esquemas_evaluacion (id_grupo, id_tipo_evaluacion, porcentaje, fecha_evaluacion) "
            f"VALUES ({g_id}, {tipo_id}, {pct:.2f}, '{fecha_ev}');\n"
        )
    f.write("\n")

    f.write(f"-- 3. calificaciones_evaluacion ({len(calificaciones_rows)} registros, 100% íntegros con M5)\n")
    for est_id, g_id, esq_id, calif, f_reg in calificaciones_rows:
        f.write(
            f"INSERT INTO calificaciones_evaluacion (id_estudiante, id_grupo, id_esquema, calificacion, fecha_registro) "
            f"VALUES ({est_id}, {g_id}, {esq_id}, {calif:.2f}, '{f_reg}');\n"
        )
    f.write("\n")

    f.write(f"-- 4. actas_calificaciones ({len(actas_rows)} registros)\n")
    for g_id, f_cierre, estatus, obs in actas_rows:
        f.write(
            f"INSERT INTO actas_calificaciones (id_grupo, fecha_cierre, estatus_acta, observaciones) "
            f"VALUES ({g_id}, '{f_cierre}', '{estatus}', '{esc(obs)}');\n"
        )
    f.write("\n")

    f.write(f"-- 5. evaluaciones_docentes ({len(eval_docentes_rows)} registros, 100% íntegros con M5)\n")
    for est_id, g_id, p_dom, p_ped, p_pun, com, f_eval in eval_docentes_rows:
        f.write(
            f"INSERT INTO evaluaciones_docentes "
            f"(id_estudiante, id_grupo, puntaje_dominio_materia, puntaje_pedagogia, puntaje_puntualidad, comentarios, fecha_evaluacion) "
            f"VALUES ({est_id}, {g_id}, {p_dom}, {p_ped}, {p_pun}, '{esc(com)}', '{f_eval}');\n"
        )
    f.write("\n")

    f.write(
        "-- 6. Transacción: Registro de calificación extraordinaria y cierre oficial de acta extemporánea\n"
        "BEGIN;\n\n"
        "INSERT INTO esquemas_evaluacion (id_grupo, id_tipo_evaluacion, porcentaje, fecha_evaluacion)\n"
        f"VALUES ({grupo_tx}, 5, 100.00, '2026-12-19');\n\n"
        "INSERT INTO calificaciones_evaluacion (id_estudiante, id_grupo, id_esquema, calificacion, fecha_registro)\n"
        f"SELECT {est_tx}, {grupo_tx}, currval(pg_get_serial_sequence('esquemas_evaluacion', 'id_esquema')), 8.50, '2026-12-20';\n\n"
        "UPDATE actas_calificaciones\n"
        "SET estatus_acta = 'extemporanea',\n"
        "    observaciones = 'Acta cerrada con resolución de examen extraordinario'\n"
        f"WHERE id_grupo = {grupo_tx};\n\n"
        "COMMIT;\n"
    )

print(f"Archivo generado exitosamente: {output_filename}")
print(
    f"tipos: {len(TIPOS_EVALUACION)} | esquemas: {len(esquemas_rows)} (+1 tx) | "
    f"calificaciones: {len(calificaciones_rows)} (+1 tx) | actas: {len(actas_rows)} | "
    f"eval_docentes: {len(eval_docentes_rows)} | grupo_tx: {grupo_tx} (est {est_tx})"
)
