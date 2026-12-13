# Panel interno de la agencia: especificación v1

## 1. Objetivo
Que dos socios organicen su semana, no olviden seguimientos y vean cuánto avanzan.
Uso casi siempre desde computadora. Interfaz en español. Zona horaria: America/Argentina/Mendoza. La semana empieza el lunes.

## 2. Tecnología
- HTML, CSS y JavaScript sin framework ni paso de compilación.
- Supabase (plan gratuito): autenticación, base de datos, Edge Function y Cron. Sin servidor propio.
- Calendario: FullCalendar 6.1, edición estándar, por CDN, versión fija y con idioma español.
- Alojamiento: archivos estáticos en Vercel, con el dominio gratuito `*.vercel.app`, sin paso de compilación.
- Sin funciones ni servicios propios de Vercel, para poder mudar el sitio sin cambiar el código.
- En el navegador solo va la clave pública (anon) de Supabase. La clave `service_role` nunca.

## 3. Archivos
```
index.html            ingreso y registro
app.html              panel (secciones con #inicio, #calendario, etc.)
css/styles.css        colores de marca como variables CSS
js/config.js          URL y clave pública de Supabase
js/auth.js
js/app.js             navegación
js/inicio.js  js/calendario.js  js/pendientes.js
js/prospectos.js  js/resumen.js  js/perfil.js
supabase/schema.sql
supabase/functions/avisos/index.ts
```
Si existe un `DESIGN.md` o logo en la carpeta, respetarlo.

## 4. Acceso
- Registro e ingreso con correo y contraseña (Supabase Auth). "Confirmar correo" desactivado.
- Solo pueden registrarse los correos de la tabla `correos_permitidos` (control en la base de datos, no solo en la pantalla).
- Creadas las dos cuentas, desactivar el registro de usuarios nuevos en Supabase.
- El restablecimiento de contraseña se hace desde el panel de Supabase.

## 5. Base de datos (crear completa desde la etapa 1)
- `correos_permitidos`: correo.
- `perfiles`: id (usuario de Auth), nombre, color (único).
- `avisos_config`: usuario_id, telegram_chat_id, activo. Cada uno lee y edita solo la suya.
- `series`: id, titulo, descripcion, area, responsables, dia_semana, hora_inicio, duracion_min, desde, hasta (opcional), generado_hasta.
- `tareas`: id, titulo, descripcion, area, estado, responsables (lista de ids, 1 o 2), inicio, fin, proximo_seguimiento, serie_id, fecha_original, avisada, completada_en, creada_por, creada_en.
- `prospectos`: id, nombre, contacto, estado, proximo_seguimiento, responsable, notas.
- Áreas: prospección, clientes, Instagram, TikTok, sistema/web, administración.
- Estados de tarea: pendiente, en curso, en espera, hecho.
- `inicio` y `fin` pueden estar vacíos (tarea sin horario).
- RLS activado en todas las tablas. Solo usuarios con perfil pueden leer y escribir.

## 6. Secciones
**Inicio:** mis tareas de hoy, vencidas y seguimientos que tocan hoy (tareas y prospectos).

**Calendario:**
- Arriba, una línea de color con el nombre de cada socio. Al hacer clic se muestra u oculta a esa persona.
- Vista semanal por horas (de 07:00 a 23:00 visibles).
- Clic o arrastre en un hueco: crear tarea. Clic en una tarea: editar, completar o eliminar.
- Arrastrar para mover; estirar o acortar desde el borde. Guardar al soltar y deshacer el cambio si falla.
- Cada tarea usa el color de su responsable; las compartidas, ambos colores en franjas.
- Vencidas: ícono de alerta (no cambiar el color). Hechas: atenuadas y tachadas.

**Pendientes:** tareas sin horario o en espera. Desde acá se les asigna fecha.

**Prospectos:** lista simple con alta y edición. Botón "Crear tarea de seguimiento" que precarga el título.

**Resumen:** por semana y por persona, tareas planificadas, hechas y vencidas, y horas planificadas.

**Mi perfil:** nombre, color (de una paleta, sin repetir) y datos de avisos.

## 7. Reglas
- Toda tarea tiene al menos un responsable. Por defecto, según el área:
  prospección, Instagram y administración: socio A; TikTok y sistema/web: socio B; clientes: quien la crea.
- "En espera" exige fecha de próximo seguimiento.
- Más de 3 tareas "en curso" por persona: mostrar un aviso, sin bloquear.
- Tarea vencida: `fin` ya pasó y no está hecha.
- Los datos se vuelven a cargar al volver a la pestaña.

## 8. Tareas que se repiten
- Repetición semanal, en uno o varios días (una serie por día).
- Se generan como tareas reales con 8 semanas de anticipación; un Cron diario completa las que falten.
- `generado_hasta` evita que reaparezca una repetición eliminada.
- Al editar, mover o eliminar, preguntar: "solo esta" o "esta y las siguientes".
- "Esta y las siguientes" no modifica las ya hechas.

## 9. Avisos por Telegram
- Un bot propio (creado con BotFather), usando la Bot API oficial de Telegram.
- El token del bot se guarda como secreto de la Edge Function. Nunca en el navegador ni en el repositorio.
- Cada socio le envía `/start` al bot y carga su chat id en Mi perfil. Documentar cómo obtenerlo.
- Resumen diario a las 08:00: tareas de hoy, vencidas y seguimientos.
- Aviso 1 hora antes del `fin` de una tarea no hecha. Una sola vez; si cambia el horario, se rearma.
- Lo envía la Edge Function `avisos`, llamada por Cron cada 15 minutos.
- El envío va en una única función, para poder cambiar de canal sin tocar el resto.
- El panel no depende de los avisos para funcionar.

## 10. Etapas
1. Estructura, `schema.sql` completo, registro, ingreso y panel vacío con navegación.
2. Calendario: crear, editar, mover, acortar, eliminar y leyenda de colores.
3. Tareas compartidas, Pendientes e Inicio.
4. Tareas que se repiten.
5. Avisos por Telegram.
6. Prospectos y Resumen.

Cada etapa se prueba antes de pasar a la siguiente.

## 11. Fuera de la versión 1
Acceso de clientes, vista mensual, archivos adjuntos, control de tiempo real, app para celular.