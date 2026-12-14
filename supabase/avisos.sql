-- Etapa 5: avisos por Telegram.
--
-- Ejecutar una vez en el editor SQL de Supabase, después de schema.sql y
-- recurrencia.sql.
--
-- Antes de ejecutarlo:
--   1. Desplegar la Edge Function `avisos` y desactivar "Verify JWT".
--   2. Activar las extensiones pg_cron y pg_net en Database > Extensions.
--   3. Crear los secretos en Vault (reemplazar los valores):
--
--      select vault.create_secret(
--        'https://TU-PROYECTO.supabase.co/functions/v1/avisos',
--        'avisos_url'
--      );
--
--      select vault.create_secret(
--        'UN-SECRETO-LARGO-Y-ALEATORIO',
--        'avisos_secret'
--      );
--
--      El valor de `avisos_secret` tiene que ser el mismo que el secreto
--      AVISOS_SECRET de la Edge Function.
--
-- Si los secretos ya existen, se actualizan así:
--
--   select vault.update_secret(
--     (select id from vault.secrets where name = 'avisos_url'),
--     'https://...'
--   );
--
--   select vault.update_secret(
--     (select id from vault.secrets where name = 'avisos_secret'),
--     '...'
--   );
--
-- Este archivo es seguro de volver a ejecutar.

begin;

-- ---------------------------------------------------------------------------
-- 1. Permisos para el rol de servicio (la Edge Function usa la clave secreta).
-- ---------------------------------------------------------------------------

grant select, insert, update, delete on
  public.correos_permitidos,
  public.perfiles,
  public.avisos_config,
  public.series,
  public.tareas,
  public.prospectos
to service_role;

-- ---------------------------------------------------------------------------
-- 2. Rearmar el aviso cuando cambia el horario de una tarea.
-- ---------------------------------------------------------------------------

create or replace function public.rearmar_aviso()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.inicio is distinct from old.inicio
     or new.fin is distinct from old.fin then
    new.avisada := false;
  end if;
  return new;
end;
$$;

drop trigger if exists tareas_rearmar_aviso on public.tareas;
create trigger tareas_rearmar_aviso
  before update of inicio, fin on public.tareas
  for each row execute function public.rearmar_aviso();

revoke all on function public.rearmar_aviso() from public;

-- ---------------------------------------------------------------------------
-- 3. Invocar la Edge Function desde Cron.
-- ---------------------------------------------------------------------------

create or replace function public.invocar_avisos(p_modo text)
returns bigint
language plpgsql
security definer
set search_path = public, net, vault
as $$
declare
  v_url text;
  v_secreto text;
  v_solicitud bigint;
begin
  if p_modo not in ('resumen', 'recordatorios') then
    raise exception 'Modo de aviso inválido: %', p_modo;
  end if;

  if to_regclass('vault.decrypted_secrets') is null then
    raise exception 'Falta la extensión Vault.';
  end if;

  if not exists (select 1 from pg_extension where extname = 'pg_net') then
    raise exception 'pg_net no está activado.';
  end if;

  select decrypted_secret into v_url
  from vault.decrypted_secrets
  where name = 'avisos_url';

  select decrypted_secret into v_secreto
  from vault.decrypted_secrets
  where name = 'avisos_secret';

  if v_url is null or v_secreto is null then
    raise exception 'Faltan los secretos avisos_url o avisos_secret en Vault.';
  end if;

  select net.http_post(
    url := v_url || '?modo=' || p_modo,
    body := jsonb_build_object('modo', p_modo),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-aviso-secret', v_secreto
    ),
    timeout_milliseconds := 15000
  ) into v_solicitud;

  return v_solicitud;
end;
$$;

revoke all on function public.invocar_avisos(text) from public;
revoke all on function public.invocar_avisos(text) from anon;
revoke all on function public.invocar_avisos(text) from authenticated;

-- Refresca la caché de PostgREST.
notify pgrst, 'reload schema';

commit;

-- ---------------------------------------------------------------------------
-- 4. Programar los trabajos de Cron.
-- Va aparte para que un problema con Cron no deshaga el trigger ni la función.
-- ---------------------------------------------------------------------------

do $$
declare
  v_job bigint;
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    raise notice 'pg_cron no está activado. Activalo en Database > Extensions y volvé a ejecutar este archivo.';
  else
    begin
      select jobid into v_job from cron.job where jobname = 'panel-agencia-avisos';
      if v_job is not null then
        perform cron.unschedule(v_job);
      end if;

      select jobid into v_job from cron.job where jobname = 'panel-agencia-resumen';
      if v_job is not null then
        perform cron.unschedule(v_job);
      end if;

      -- Recordatorios cada 15 minutos.
      perform cron.schedule(
        'panel-agencia-avisos',
        '*/15 * * * *',
        'select public.invocar_avisos(''recordatorios'');'
      );

      -- Resumen diario a las 08:00 de Mendoza (11:00 UTC).
      perform cron.schedule(
        'panel-agencia-resumen',
        '0 11 * * *',
        'select public.invocar_avisos(''resumen'');'
      );

      raise notice 'Avisos programados: recordatorios cada 15 minutos y resumen a las 08:00 de Mendoza.';
    exception when others then
      raise notice 'No se pudieron programar los avisos: %', sqlerrm;
    end;
  end if;
end
$$;
