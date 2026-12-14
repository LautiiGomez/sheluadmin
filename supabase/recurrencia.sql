-- Etapa 4: tareas que se repiten semanalmente.
--
-- Ejecutar una vez en el editor SQL de Supabase, después de schema.sql.
-- Es seguro volver a ejecutarlo.
--
-- La función genera las tareas reales de cada serie hasta 8 semanas adelante.
-- El cron diario la vuelve a llamar para estirar ese horizonte.
--
-- pg_cron: si todavía no está activado, activalo desde Supabase
-- (Database > Extensions, o Integrations > Cron) y volvé a ejecutar este archivo.
-- La función y el índice quedan creados aunque pg_cron no esté disponible.
--
-- Para comprobar después de ejecutar:
--   select public.generar_tareas_series();
--   select jobid, jobname, schedule, active from cron.job
--   where jobname = 'panel-agencia-generar-series';

begin;

-- Una serie no puede tener dos tareas para la misma fecha.
-- En PostgreSQL los NULL no chocan entre sí, así que las tareas sueltas
-- (serie_id o fecha_original vacíos) no se ven afectadas.
create unique index if not exists tareas_serie_fecha_unica_idx
  on public.tareas (serie_id, fecha_original);

create or replace function public.generar_tareas_series()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  serie record;
  hoy date := (now() at time zone 'America/Argentina/Mendoza')::date;
  horizonte date := ((now() at time zone 'America/Argentina/Mendoza')::date + 56);
  v_id uuid;
  v_desde date;
  desde date;
  v_hasta date;
  fecha date;
  creador uuid;
  generadas integer := 0;
begin
  -- Evita que el cron y el panel generen al mismo tiempo.
  perform pg_advisory_xact_lock(hashtext('panel_agencia_generar_series'));

  for serie in select * from public.series loop
    -- Se copian a variables para no mezclar el registro con las columnas
    -- de public.series en las sentencias SQL.
    v_id := serie.id;
    v_desde := serie.desde;

    -- Quién queda como creador de las tareas generadas: el usuario que llama
    -- (si tiene perfil), o uno de los responsables.
    select p.id into creador
    from public.perfiles p
    where p.id = auth.uid();

    if creador is null then
      select p.id into creador
      from public.perfiles p
      where p.id = any(serie.responsables)
      limit 1;
    end if;

    if creador is null then
      select p.id into creador from public.perfiles p order by p.id limit 1;
    end if;

    -- Sin perfiles no se puede completar creada_por; se reintenta más adelante.
    if creador is null then
      continue;
    end if;

    -- Nunca completa fechas pasadas: solo desde hoy (o desde el inicio futuro).
    desde := greatest(
      coalesce(serie.generado_hasta + 1, v_desde),
      v_desde,
      hoy
    );
    v_hasta := least(horizonte, coalesce(serie.hasta, horizonte));

    if desde <= v_hasta then
      fecha := desde;

      while fecha <= v_hasta loop
        if extract(isodow from fecha)::smallint = serie.dia_semana then
          insert into public.tareas (
            titulo,
            descripcion,
            area,
            estado,
            responsables,
            inicio,
            fin,
            proximo_seguimiento,
            serie_id,
            fecha_original,
            avisada,
            completada_en,
            creada_por
          ) values (
            serie.titulo,
            serie.descripcion,
            serie.area,
            'pendiente',
            serie.responsables,
            ((fecha + serie.hora_inicio) at time zone 'America/Argentina/Mendoza'),
            ((fecha + serie.hora_inicio) at time zone 'America/Argentina/Mendoza')
              + make_interval(mins => serie.duracion_min),
            null,
            serie.id,
            fecha,
            false,
            null,
            creador
          )
          on conflict (serie_id, fecha_original) do nothing;

          if found then
            generadas := generadas + 1;
          end if;
        end if;

        fecha := fecha + 1;
      end loop;
    end if;

    if v_hasta >= v_desde then
      update public.series
      set generado_hasta = greatest(coalesce(generado_hasta, v_desde), v_hasta)
      where id = v_id;
    end if;
  end loop;

  return generadas;
end;
$$;

revoke all on function public.generar_tareas_series() from public;
revoke all on function public.generar_tareas_series() from anon;
grant execute on function public.generar_tareas_series() to authenticated;

-- Refresca la caché de PostgREST para que el panel encuentre la función nueva.
notify pgrst, 'reload schema';

commit;

-- Cron diario a las 00:10 de Mendoza (03:10 UTC).
-- Va aparte para que un problema con Cron no borre la función ya creada.
do $$
declare
  id_job bigint;
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    begin
      select jobid into id_job
      from cron.job
      where jobname = 'panel-agencia-generar-series';

      if id_job is not null then
        perform cron.unschedule(id_job);
      end if;

      perform cron.schedule(
        'panel-agencia-generar-series',
        '10 3 * * *',
        'select public.generar_tareas_series();'
      );

      raise notice 'Cron diario de repeticiones programado para las 00:10 de Mendoza.';
    exception when others then
      raise notice 'No se pudo programar el cron: %', sqlerrm;
    end;
  else
    raise notice 'pg_cron no está activado. Activá Cron en Supabase y volvé a ejecutar este archivo.';
  end if;
end
$$;
