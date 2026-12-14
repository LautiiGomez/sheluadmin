# Avisos por Telegram (etapa 5)

El panel no depende de los avisos: si Telegram o la Edge Function fallan, el
calendario, las tareas y los prospectos siguen funcionando.

## 1. Crear el bot

1. En Telegram, abrí **@BotFather**.
2. Enviá `/newbot`, elegí un nombre y un usuario para el bot.
3. BotFather devuelve un token como `123456789:AA...`. Ese token es secreto:
   no va en el repositorio ni en `js/config.js`.

## 2. Obtener el chat id de cada socio

1. Abrí el bot recién creado y enviá `/start`.
2. Abrí **@userinfobot**, enviá `/start` y copiá el número que devuelve.
3. Ese número se carga en **Mi perfil → Avisos por Telegram → Chat id**.
4. Marcá **Recibir avisos por Telegram** y guardá el perfil.

También se puede obtener con la Bot API, sin guardar el token en el proyecto:

```
https://api.telegram.org/bot<TU_TOKEN>/getUpdates
```

## 3. Desplegar la Edge Function

En Supabase: **Edge Functions → Create function**, nombre `avisos`, y pegá el
contenido de `supabase/functions/avisos/index.ts`.

En la configuración de la función:

- **Verify JWT: desactivado**. El cron se autentica con el header
  `x-aviso-secret`, no con un JWT.
- Secretos:
  - `TELEGRAM_BOT_TOKEN`: el token de BotFather.
  - `AVISOS_SECRET`: una cadena larga y aleatoria **que inventás vos**. No la
    entrega Supabase ni Telegram: se usa para que solo el Cron pueda llamar a
    la función. Tiene que ser la misma que se guarda en Vault como
    `avisos_secret`.

Supabase entrega automáticamente `SUPABASE_URL` y la clave interna
(`SUPABASE_SECRET_KEYS` o, en proyectos viejos, `SUPABASE_SERVICE_ROLE_KEY`).
No hay que cargarlas a mano. La función usa la que esté disponible.

## 4. Guardar los secretos del cron en Vault

En el SQL Editor, reemplazando los valores:

```sql
select vault.create_secret(
  'https://TU-PROYECTO.supabase.co/functions/v1/avisos',
  'avisos_url'
);

select vault.create_secret(
  'EL-MISMO-VALOR-DE-AVISOS_SECRET',
  'avisos_secret'
);
```

Si los secretos ya existen, usá `vault.update_secret` (el ejemplo está al
principio de `supabase/avisos.sql`).

## 5. Crear el trigger y programar el cron

1. Activá **pg_cron** y **pg_net** en **Database → Extensions**.
2. Ejecutá `supabase/avisos.sql` completo en el SQL Editor.

El script:

- Da permisos de tabla al rol `service_role`, que es el que usa la Edge
  Function para leer las tareas y marcar los avisos como enviados.
- Rearma `avisada = false` cuando cambia `inicio` o `fin` de una tarea.
- Crea `public.invocar_avisos(modo)`, que lee los secretos de Vault y llama a
  la Edge Function.
- Programa dos trabajos:
  - `panel-agencia-avisos`: cada 15 minutos, recordatorios.
  - `panel-agencia-resumen`: todos los días a las 11:00 UTC (08:00 de
    Mendoza), resumen diario.

Para verificar:

```sql
select jobid, jobname, schedule, active
from cron.job
where jobname like 'panel-agencia-%'
order by jobname;
```

## 6. Probar

Resumen diario, sin esperar a las 08:00:

```sql
select public.invocar_avisos('resumen');
```

La función responde con un id de solicitud. A los pocos segundos:

```sql
select status_code, content
from net._http_response
order by created desc
limit 5;
```

Recordatorio de 1 hora:

1. Creá una tarea con `fin` dentro de la próxima hora (por ejemplo, dentro de
   50 minutos).
2. Ejecutá:

```sql
select public.invocar_avisos('recordatorios');
```

3. Debe llegar un solo mensaje a cada responsable con Telegram activo.
4. Volvé a ejecutar la consulta: no debe repetirse, porque la tarea quedó con
   `avisada = true`.
5. Cambiá el horario de la tarea y volvé a ejecutar: el aviso se rearma.

## 7. Qué envía

- **Resumen diario**: tareas de hoy, vencidas y seguimientos del socio, más
  prospectos con seguimiento para hoy. Solo las tareas donde ese socio es
  responsable.
- **Recordatorio**: tareas no hechas cuyo `fin` cae dentro de la próxima hora.
  Si la tarea tiene dos responsables, se envía a los dos.

## 8. Cambiar de canal

Todo el envío pasa por `enviarTelegram` en
`supabase/functions/avisos/index.ts`. Para cambiar a otro canal, se reemplaza
esa función y el resto del código no cambia.

## 9. Seguridad

- El token del bot y `AVISOS_SECRET` viven como secretos de la Edge Function.
- `avisos_url` y `avisos_secret` viven en Vault, no en el repositorio.
- La función rechaza cualquier llamada sin el header `x-aviso-secret`.
- Si se filtra el token, se revoca con BotFather y se actualiza el secreto de
  la función. Si se filtra `AVISOS_SECRET`, se cambia en la función y en Vault.
