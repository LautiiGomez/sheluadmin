-- Panel interno de la agencia — esquema completo, versión 1.
-- Ejecutar una sola vez desde el editor SQL de Supabase (rol postgres).
--
-- Antes de probar el registro, cargar los dos correos autorizados:
--   insert into public.correos_permitidos (correo) values ('socio-a@ejemplo.com');
--   insert into public.correos_permitidos (correo) values ('socio-b@ejemplo.com');
--
-- La lista de correos permitidos se administra desde el panel de Supabase,
-- no desde el sitio. El registro de usuarios se valida con un disparador
-- sobre auth.users, es decir, en la base de datos y no solo en la pantalla.

begin;

-- ---------------------------------------------------------------------------
-- Tablas
-- ---------------------------------------------------------------------------

-- Correos que pueden crear una cuenta.
create table if not exists public.correos_permitidos (
  correo text primary key
);

create unique index if not exists correos_permitidos_correo_minusculas_idx
  on public.correos_permitidos (lower(correo));

-- Perfil de cada usuario de Auth. El color es único en toda la agencia.
create table if not exists public.perfiles (
  id uuid primary key references auth.users (id) on delete cascade,
  nombre text not null check (btrim(nombre) <> ''),
  color text not null check (color ~ '^#[0-9a-fA-F]{6}$'),
  constraint perfiles_color_unico unique (color)
);

-- Configuración de avisos de cada usuario.
create table if not exists public.avisos_config (
  usuario_id uuid primary key references public.perfiles (id) on delete cascade,
  telegram_chat_id text,
  activo boolean not null default false
);

-- Series de tareas que se repiten semanalmente (una serie por día).
create table if not exists public.series (
  id uuid primary key default gen_random_uuid(),
  titulo text not null,
  descripcion text,
  area text not null check (area in (
    'prospección', 'clientes', 'Instagram', 'TikTok', 'sistema/web', 'administración'
  )),
  responsables uuid[] not null check (cardinality(responsables) between 1 and 2),
  dia_semana smallint not null check (dia_semana between 1 and 7), -- 1 lunes ... 7 domingo
  hora_inicio time not null,
  duracion_min integer not null check (duracion_min > 0),
  desde date not null,
  hasta date,
  generado_hasta date,
  constraint series_fechas_check check (hasta is null or hasta >= desde)
);

-- Tareas del calendario y de pendientes.
create table if not exists public.tareas (
  id uuid primary key default gen_random_uuid(),
  titulo text not null,
  descripcion text,
  area text not null check (area in (
    'prospección', 'clientes', 'Instagram', 'TikTok', 'sistema/web', 'administración'
  )),
  estado text not null default 'pendiente' check (estado in (
    'pendiente', 'en curso', 'en espera', 'hecho'
  )),
  responsables uuid[] not null check (cardinality(responsables) between 1 and 2),
  inicio timestamptz,
  fin timestamptz,
  proximo_seguimiento date,
  serie_id uuid references public.series (id) on delete set null,
  fecha_original date,
  avisada boolean not null default false,
  completada_en timestamptz,
  creada_por uuid not null default auth.uid() references public.perfiles (id),
  creada_en timestamptz not null default now(),
  constraint tareas_rango_check check (fin is null or inicio is null or fin >= inicio),
  constraint tareas_en_espera_seguimiento_check
    check (estado <> 'en espera' or proximo_seguimiento is not null)
);

-- Prospectos.
create table if not exists public.prospectos (
  id uuid primary key default gen_random_uuid(),
  nombre text not null,
  contacto text,
  estado text not null default 'nuevo',
  proximo_seguimiento date,
  responsable uuid references public.perfiles (id),
  notas text
);

-- Permisos para los roles authenticated y service_role. RLS sigue limitando
-- cada fila para authenticated; service_role es el que usa la Edge Function.
grant select, insert, update, delete on
  public.correos_permitidos,
  public.perfiles,
  public.avisos_config,
  public.series,
  public.tareas,
  public.prospectos
to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Control de correos permitidos
-- ---------------------------------------------------------------------------

-- Se dispara al crear un usuario en Supabase Auth. Si el correo no está en la
-- lista, la transacción falla y la cuenta no se crea.
create or replace function public.validar_correo_permitido()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (
    select 1
    from public.correos_permitidos
    where lower(correo) = lower(new.email)
  ) then
    raise exception using
      errcode = 'P0001',
      message = 'El correo no está autorizado para registrarse.';
  end if;
  return new;
end;
$$;

drop trigger if exists validar_correo_permitido on auth.users;

create trigger validar_correo_permitido
  before insert on auth.users
  for each row execute function public.validar_correo_permitido();

-- ---------------------------------------------------------------------------
-- Seguridad a nivel de fila (RLS)
-- ---------------------------------------------------------------------------

alter table public.correos_permitidos enable row level security;
alter table public.perfiles enable row level security;
alter table public.avisos_config enable row level security;
alter table public.series enable row level security;
alter table public.tareas enable row level security;
alter table public.prospectos enable row level security;

-- Devuelve verdadero cuando el usuario conectado ya tiene perfil.
create or replace function public.tiene_perfil()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.perfiles
    where id = auth.uid()
  );
$$;

revoke all on function public.tiene_perfil() from public;
grant execute on function public.tiene_perfil() to authenticated;

-- Perfiles: cada uno ve y edita el suyo; con perfil creado, puede leer los de
-- los demás (nombre y color). La primera alta es del propio usuario.
drop policy if exists perfiles_lectura on public.perfiles;
create policy perfiles_lectura on public.perfiles
  for select to authenticated
  using (id = auth.uid() or public.tiene_perfil());

drop policy if exists perfiles_alta on public.perfiles;
create policy perfiles_alta on public.perfiles
  for insert to authenticated
  with check (id = auth.uid());

drop policy if exists perfiles_edicion on public.perfiles;
create policy perfiles_edicion on public.perfiles
  for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

-- Correos permitidos: solo lectura para usuarios con perfil. La escritura se
-- hace desde el panel de Supabase.
drop policy if exists correos_lectura on public.correos_permitidos;
create policy correos_lectura on public.correos_permitidos
  for select to authenticated
  using (public.tiene_perfil());

-- Avisos: cada uno lee y edita solo su configuración.
drop policy if exists avisos_lectura on public.avisos_config;
create policy avisos_lectura on public.avisos_config
  for select to authenticated
  using (usuario_id = auth.uid());

drop policy if exists avisos_alta on public.avisos_config;
create policy avisos_alta on public.avisos_config
  for insert to authenticated
  with check (usuario_id = auth.uid());

drop policy if exists avisos_edicion on public.avisos_config;
create policy avisos_edicion on public.avisos_config
  for update to authenticated
  using (usuario_id = auth.uid())
  with check (usuario_id = auth.uid());

drop policy if exists avisos_borrado on public.avisos_config;
create policy avisos_borrado on public.avisos_config
  for delete to authenticated
  using (usuario_id = auth.uid());

-- Datos compartidos de la agencia: leen y escriben los usuarios con perfil.
drop policy if exists series_lectura on public.series;
create policy series_lectura on public.series
  for select to authenticated
  using (public.tiene_perfil());

drop policy if exists series_alta on public.series;
create policy series_alta on public.series
  for insert to authenticated
  with check (public.tiene_perfil());

drop policy if exists series_edicion on public.series;
create policy series_edicion on public.series
  for update to authenticated
  using (public.tiene_perfil())
  with check (public.tiene_perfil());

drop policy if exists series_borrado on public.series;
create policy series_borrado on public.series
  for delete to authenticated
  using (public.tiene_perfil());

drop policy if exists tareas_lectura on public.tareas;
create policy tareas_lectura on public.tareas
  for select to authenticated
  using (public.tiene_perfil());

drop policy if exists tareas_alta on public.tareas;
create policy tareas_alta on public.tareas
  for insert to authenticated
  with check (public.tiene_perfil());

drop policy if exists tareas_edicion on public.tareas;
create policy tareas_edicion on public.tareas
  for update to authenticated
  using (public.tiene_perfil())
  with check (public.tiene_perfil());

drop policy if exists tareas_borrado on public.tareas;
create policy tareas_borrado on public.tareas
  for delete to authenticated
  using (public.tiene_perfil());

drop policy if exists prospectos_lectura on public.prospectos;
create policy prospectos_lectura on public.prospectos
  for select to authenticated
  using (public.tiene_perfil());

drop policy if exists prospectos_alta on public.prospectos;
create policy prospectos_alta on public.prospectos
  for insert to authenticated
  with check (public.tiene_perfil());

drop policy if exists prospectos_edicion on public.prospectos;
create policy prospectos_edicion on public.prospectos
  for update to authenticated
  using (public.tiene_perfil())
  with check (public.tiene_perfil());

drop policy if exists prospectos_borrado on public.prospectos;
create policy prospectos_borrado on public.prospectos
  for delete to authenticated
  using (public.tiene_perfil());

commit;
