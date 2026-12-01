-- ============================================================
-- JULEX · Escaparate
--
-- Una miniweb pública por establecimiento y una red de proximidad
-- integrada. Es un complemento de 5 €/mes + IVA sobre la suscripción
-- principal; no hay una suscripción separada para la red.
--
-- La publicación se controla en servidor con dos cosas:
--   · `barberias.escaparate_activo` (lo sincroniza el webhook de Stripe)
--   · `escaparates.publicado` (lo decide el dueño)
-- Sin las dos, la página pública y los anuncios no existen.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Columnas
-- ------------------------------------------------------------

alter table public.barberias
  add column if not exists escaparate_activo boolean not null default false;

alter table public.citas
  add column if not exists barbero_id uuid references public.barberos (id) on delete set null;

-- Que un dueño no pueda activarse el complemento por la puerta de atrás:
-- la columna solo cambia desde el servicio (webhook) o desde una función
-- security definer llamada con service_role.
create or replace function public.proteger_escaparate_activo()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if auth.uid() is not null and new.escaparate_activo is distinct from old.escaparate_activo then
    new.escaparate_activo := old.escaparate_activo;
  end if;
  return new;
end;
$$;

drop trigger if exists proteger_escaparate_activo on public.barberias;
create trigger proteger_escaparate_activo
  before update of escaparate_activo on public.barberias
  for each row execute function public.proteger_escaparate_activo();

-- ------------------------------------------------------------
-- 2. Configuración del escaparate
-- ------------------------------------------------------------

create table if not exists public.escaparates (
  barberia_id         uuid primary key references public.barberias (id) on delete cascade,
  publicado           boolean not null default false,
  descripcion         text not null default '',
  portada_url         text,
  color               text not null default '#3E4A35' check (color ~ '^#[0-9A-Fa-f]{6}$'),
  instagram           text not null default '',
  facebook            text not null default '',
  tiktok              text not null default '',
  web                 text not null default '',
  mostrar_publicidad  boolean not null default true,
  radio_metros        int not null default 1000 check (radio_metros between 100 and 5000),
  categorias_permitidas text[] not null default '{}',
  permitir_competencia boolean not null default false,
  bloqueados          uuid[] not null default '{}',
  lat                 double precision check (lat is null or (lat between -90 and 90)),
  lng                 double precision check (lng is null or (lng between -180 and 180)),
  actualizado_en      timestamptz not null default now()
);

alter table public.escaparates enable row level security;

drop policy if exists "escaparate: lectura del local" on public.escaparates;
create policy "escaparate: lectura del local" on public.escaparates
  for select to authenticated using (barberia_id = public.mi_barberia());

drop policy if exists "escaparate: edición del dueño" on public.escaparates;
create policy "escaparate: edición del dueño" on public.escaparates
  for update to authenticated
  using (barberia_id = public.mi_barberia() and public.es_dueno())
  with check (barberia_id = public.mi_barberia() and public.es_dueno());

drop policy if exists "escaparate: alta del dueño" on public.escaparates;
create policy "escaparate: alta del dueño" on public.escaparates
  for insert to authenticated
  with check (barberia_id = public.mi_barberia() and public.es_dueno());

-- ------------------------------------------------------------
-- 3. Trabajos y promociones
-- ------------------------------------------------------------

create table if not exists public.escaparate_fotos (
  id          uuid primary key default gen_random_uuid(),
  barberia_id uuid not null references public.barberias (id) on delete cascade,
  url         text not null,
  titulo      text not null default '' check (length(titulo) <= 80),
  descripcion text not null default '' check (length(descripcion) <= 300),
  servicio_id uuid references public.servicios (id) on delete set null,
  barbero_id  uuid references public.barberos (id) on delete set null,
  precio      numeric(8,2) check (precio is null or precio >= 0),
  orden       int not null default 0,
  activo      boolean not null default true,
  creado_en   timestamptz not null default now()
);
create index if not exists escaparate_fotos_local_idx
  on public.escaparate_fotos (barberia_id, activo, orden);
alter table public.escaparate_fotos enable row level security;

drop policy if exists "fotos: lectura del local" on public.escaparate_fotos;
create policy "fotos: lectura del local" on public.escaparate_fotos
  for select to authenticated using (barberia_id = public.mi_barberia());

drop policy if exists "fotos: edición del dueño" on public.escaparate_fotos;
create policy "fotos: edición del dueño" on public.escaparate_fotos
  for all to authenticated
  using (barberia_id = public.mi_barberia() and public.es_dueno())
  with check (barberia_id = public.mi_barberia() and public.es_dueno());

-- Doce trabajos activos como máximo: es una galería, no un almacén.
create or replace function public.limitar_fotos_escaparate()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.activo and (
    select count(*) from public.escaparate_fotos
     where barberia_id = new.barberia_id and activo and id <> coalesce(new.id, '00000000-0000-0000-0000-000000000000'::uuid)
  ) >= 12 then
    raise exception 'demasiadas_fotos'
      using hint = 'La galería admite 12 trabajos activos. Desactiva uno antes de añadir otro.';
  end if;
  return new;
end;
$$;

drop trigger if exists limitar_fotos_escaparate on public.escaparate_fotos;
create trigger limitar_fotos_escaparate
  before insert or update of activo on public.escaparate_fotos
  for each row execute function public.limitar_fotos_escaparate();

create table if not exists public.escaparate_promos (
  id          uuid primary key default gen_random_uuid(),
  barberia_id uuid not null references public.barberias (id) on delete cascade,
  titulo      text not null check (length(titulo) between 2 and 80),
  texto       text not null default '' check (length(texto) <= 300),
  imagen_url  text,
  desde       date,
  hasta       date,
  activo      boolean not null default true,
  creada_en   timestamptz not null default now(),
  check (hasta is null or desde is null or hasta >= desde)
);
create index if not exists escaparate_promos_local_idx
  on public.escaparate_promos (barberia_id, activo, hasta);
alter table public.escaparate_promos enable row level security;

drop policy if exists "promos: lectura del local" on public.escaparate_promos;
create policy "promos: lectura del local" on public.escaparate_promos
  for select to authenticated using (barberia_id = public.mi_barberia());

drop policy if exists "promos: edición del dueño" on public.escaparate_promos;
create policy "promos: edición del dueño" on public.escaparate_promos
  for all to authenticated
  using (barberia_id = public.mi_barberia() and public.es_dueno())
  with check (barberia_id = public.mi_barberia() and public.es_dueno());

-- ------------------------------------------------------------
-- 4. Medición respetuosa (sin datos personales)
-- ------------------------------------------------------------

create table if not exists public.escaparate_eventos (
  id            bigserial primary key,
  barberia_id   uuid not null references public.barberias (id) on delete cascade,
  tipo          text not null check (tipo in ('visita', 'impresion', 'clic', 'reserva')),
  origen        text not null default 'directo'
    check (origen in ('directo', 'publicidad', 'galeria', 'qr', 'compartido')),
  anunciante_id uuid references public.barberias (id) on delete set null,
  cita_id       uuid references public.citas (id) on delete set null,
  sesion        text not null default '' check (length(sesion) <= 40),
  creado_en     timestamptz not null default now()
);
create index if not exists escaparate_eventos_local_idx
  on public.escaparate_eventos (barberia_id, creado_en desc);
create index if not exists escaparate_eventos_tipo_idx
  on public.escaparate_eventos (barberia_id, tipo, creado_en desc);
alter table public.escaparate_eventos enable row level security;

-- ------------------------------------------------------------
-- 5. Alta automática de la configuración
-- ------------------------------------------------------------

create or replace function public.crear_escaparate_inicial()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into public.escaparates (barberia_id, color)
  values (new.id, new.color)
  on conflict (barberia_id) do nothing;
  return new;
end;
$$;

drop trigger if exists crear_escaparate on public.barberias;
create trigger crear_escaparate
  after insert on public.barberias
  for each row execute function public.crear_escaparate_inicial();

-- Los locales que ya existían.
insert into public.escaparates (barberia_id, color)
select id, color from public.barberias
on conflict (barberia_id) do nothing;

-- ------------------------------------------------------------
-- 6. Sincronización con Stripe (la llama el webhook como servicio)
-- ------------------------------------------------------------

create or replace function public.wa_escaparate_pagado(
  p_barberia uuid, p_activa boolean
) returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.barberias
     set escaparate_activo = coalesce(p_activa, false)
   where id = p_barberia;
  return found;
end;
$$;

revoke all on function public.wa_escaparate_pagado(uuid, boolean) from public, anon, authenticated;
grant execute on function public.wa_escaparate_pagado(uuid, boolean) to service_role;

-- ------------------------------------------------------------
-- 7. Escaparate público
-- ------------------------------------------------------------

create or replace function public.escaparate_publico(p_slug text)
returns json language sql stable security definer set search_path = public, pg_temp as $$
  select json_build_object(
    'id', b.id,
    'nombre', b.nombre,
    'slug', b.slug,
    'tipo', b.tipo,
    'descripcion', e.descripcion,
    'logo_url', b.logo_url,
    'portada_url', e.portada_url,
    'color', e.color,
    'direccion', b.direccion,
    'domicilio_legal', b.domicilio_legal,
    'ciudad', b.ciudad_envio,
    'telefono', b.telefono,
    'zona', b.zona,
    'instagram', e.instagram,
    'facebook', e.facebook,
    'tiktok', e.tiktok,
    'web', e.web,
    'google_resena_url', b.google_resena_url,
    'whatsapp_activo', coalesce(l.estado = 'activa' and l.telefono <> '', false),
    'whatsapp_numero', coalesce(
      nullif(regexp_replace(l.telefono, '\D', '', 'g'), ''),
      nullif(regexp_replace(b.telefono, '\D', '', 'g'), ''),
      ''
    ),
    'agente_activo', coalesce(
      l.estado = 'activa' and l.modo = 'real' and c.canal_whatsapp and c.activo,
      false
    ),
    'servicios', coalesce((
      select json_agg(json_build_object(
        'id', s.id, 'nombre', s.nombre, 'precio', s.precio, 'minutos', s.minutos
      ) order by s.orden)
      from public.servicios s
      where s.barberia_id = b.id and s.activo
    ), '[]'::json),
    'profesionales', coalesce((
      select json_agg(json_build_object('id', p.id, 'nombre', p.nombre, 'rol', p.rol)
                      order by p.creado_en)
      from public.barberos p
      where p.barberia_id = b.id
    ), '[]'::json),
    'horarios', coalesce((
      select json_agg(json_build_object(
        'dia', h.dia_semana, 'abre', h.abre, 'cierra', h.cierra,
        'descanso_desde', h.descanso_desde, 'descanso_hasta', h.descanso_hasta
      ) order by h.dia_semana)
      from public.horarios h
      where h.barberia_id = b.id
    ), '[]'::json),
    'fotos', coalesce((
      select json_agg(json_build_object(
        'id', f.id, 'url', f.url, 'titulo', f.titulo, 'descripcion', f.descripcion,
        'servicio_id', f.servicio_id, 'servicio', s.nombre,
        'barbero_id', f.barbero_id, 'barbero', p.nombre,
        'precio', coalesce(f.precio, s.precio), 'orden', f.orden
      ) order by f.orden, f.creado_en)
      from public.escaparate_fotos f
      left join public.servicios s on s.id = f.servicio_id
      left join public.barberos p on p.id = f.barbero_id
      where f.barberia_id = b.id and f.activo
    ), '[]'::json),
    'promos', coalesce((
      select json_agg(json_build_object(
        'id', pr.id, 'titulo', pr.titulo, 'texto', pr.texto,
        'imagen_url', pr.imagen_url, 'desde', pr.desde, 'hasta', pr.hasta
      ) order by pr.creada_en desc)
      from public.escaparate_promos pr
      where pr.barberia_id = b.id
        and pr.activo
        and (pr.desde is null or pr.desde <= current_date)
        and (pr.hasta is null or pr.hasta >= current_date)
    ), '[]'::json)
  )
  from public.barberias b
  join public.escaparates e on e.barberia_id = b.id
  left join public.wa_linea l on l.barberia_id = b.id
  left join public.asistente_config c on c.barberia_id = b.id
  where b.slug = p_slug
    and b.activo
    and b.estado_cobro = 'al_dia'
    and b.escaparate_activo
    and e.publicado;
$$;

revoke all on function public.escaparate_publico(text) from public;
grant execute on function public.escaparate_publico(text) to anon, authenticated;

-- ------------------------------------------------------------
-- 8. Anuncio de proximidad
-- ------------------------------------------------------------

create or replace function public.escaparate_anuncio(p_token text)
returns json language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_local       uuid;
  v_tipo        public.tipo_negocio;
  v_activo      boolean;
  v_cobro       text;
  v_mostrar     boolean;
  v_filtro      boolean;
  v_lat         double precision;
  v_lng         double precision;
  v_radio       int;
  v_cats        text[];
  v_competencia boolean;
  v_bloqueados  uuid[];
  v_anuncio     json;
begin
  select c.barberia_id into v_local
    from public.clientes c
   where c.token_publico = p_token and c.privacidad = 'activo';
  if v_local is null then return null; end if;

  select b.tipo, b.activo, b.estado_cobro, e.mostrar_publicidad, b.escaparate_activo,
         e.lat, e.lng, e.radio_metros, e.categorias_permitidas,
         e.permitir_competencia, e.bloqueados
    into v_tipo, v_activo, v_cobro, v_mostrar, v_filtro,
         v_lat, v_lng, v_radio, v_cats, v_competencia, v_bloqueados
    from public.barberias b
    join public.escaparates e on e.barberia_id = b.id
   where b.id = v_local;
  if not found
     or not v_activo or not v_filtro or v_cobro <> 'al_dia'
     or v_lat is null or v_lng is null
     or not v_mostrar then
    return null;
  end if;

  with candidatos as (
    select b2.id, b2.nombre, b2.slug, b2.tipo, e2.portada_url, e2.descripcion,
           b2.logo_url,
           6371000 * 2 * asin(sqrt(
             power(sin(radians((e2.lat - v_lat) / 2)), 2) +
             cos(radians(v_lat)) * cos(radians(e2.lat)) *
             power(sin(radians((e2.lng - v_lng) / 2)), 2)
           )) as distancia
      from public.barberias b2
      join public.escaparates e2 on e2.barberia_id = b2.id
     where b2.id <> v_local
       and b2.activo
       and b2.estado_cobro = 'al_dia'
       and b2.escaparate_activo
       and e2.publicado
       and e2.lat is not null
       and e2.lng is not null
       and not (b2.id = any(coalesce(v_bloqueados, '{}'::uuid[])))
       and (cardinality(coalesce(v_cats, '{}'::text[])) = 0
            or b2.tipo::text = any(v_cats))
       and (
         v_competencia
         or (
           b2.tipo <> v_tipo
           and not exists (
             select 1
               from public.servicios s1
               join public.servicios s2
                 on lower(trim(s1.nombre)) = lower(trim(s2.nombre))
              where s1.barberia_id = v_local
                and s2.barberia_id = b2.id
                and s1.activo and s2.activo
           )
         )
       )
  )
  select json_build_object(
    'id', c.id,
    'nombre', c.nombre,
    'slug', c.slug,
    'tipo', c.tipo,
    'distancia_metros', round(c.distancia)::int,
    'descripcion', left(coalesce(
      (select nullif(pr.texto, '')
         from public.escaparate_promos pr
        where pr.barberia_id = c.id
          and pr.activo
          and (pr.desde is null or pr.desde <= current_date)
          and (pr.hasta is null or pr.hasta >= current_date)
        order by pr.creada_en desc
        limit 1),
      nullif(c.descripcion, ''),
      ''
    ), 180),
    'portada_url', coalesce(c.portada_url, c.logo_url),
    'promo', (
      select pr.titulo
        from public.escaparate_promos pr
       where pr.barberia_id = c.id
         and pr.activo
         and (pr.desde is null or pr.desde <= current_date)
         and (pr.hasta is null or pr.hasta >= current_date)
       order by pr.creada_en desc
       limit 1
    )
  )
    into v_anuncio
    from candidatos c
   where c.distancia <= v_radio
   order by random()
   limit 1;

  return v_anuncio;
end;
$$;

revoke all on function public.escaparate_anuncio(text) from public;
grant execute on function public.escaparate_anuncio(text) to anon, authenticated;

-- ------------------------------------------------------------
-- 9. Registrar visitas, impresiones, clics y reservas
-- ------------------------------------------------------------

create or replace function public.registrar_evento_escaparate(
  p_tipo            text,
  p_slug            text,
  p_origen          text default 'directo',
  p_anunciante_slug text default null,
  p_cita            uuid default null,
  p_sesion          text default ''
) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_local      uuid;
  v_anunciante uuid;
  v_cita       uuid;
  v_sesion     text := left(coalesce(p_sesion, ''), 40);
begin
  if p_tipo not in ('visita', 'impresion', 'clic', 'reserva') then
    raise exception 'tipo_invalido';
  end if;

  perform public.limitar_peticion('escaparate:' || public.ip_peticion(), 120, 60);

  select id into v_local from public.barberias where slug = p_slug;
  if v_local is null then return; end if;

  if p_anunciante_slug is not null then
    select id into v_anunciante from public.barberias where slug = p_anunciante_slug;
  end if;

  if p_cita is not null then
    select id into v_cita
      from public.citas
     where id = p_cita and barberia_id = v_local;
  end if;

  -- La misma pestaña no infla las visitas, impresiones o clics.
  if v_sesion <> '' and p_tipo in ('visita', 'impresion', 'clic') and exists (
    select 1 from public.escaparate_eventos
     where barberia_id = v_local
       and tipo = p_tipo
       and sesion = v_sesion
       and creado_en > now() - interval '1 day'
  ) then
    return;
  end if;

  insert into public.escaparate_eventos
    (barberia_id, tipo, origen, anunciante_id, cita_id, sesion)
  values (
    v_local, p_tipo,
    case when p_origen in ('directo', 'publicidad', 'galeria', 'qr', 'compartido')
         then p_origen else 'directo' end,
    v_anunciante, v_cita, v_sesion
  );
end;
$$;

revoke all on function public.registrar_evento_escaparate(text, text, text, text, uuid, text) from public;
grant execute on function public.registrar_evento_escaparate(text, text, text, text, uuid, text)
  to anon, authenticated;

-- ------------------------------------------------------------
-- 10. Estadísticas del escaparate
-- ------------------------------------------------------------

create or replace function public.escaparate_estadisticas(p_barberia uuid)
returns json language plpgsql stable security definer
set search_path = public, pg_temp as $$
declare
  v_desde timestamptz := now() - interval '30 days';
  v_visitas int;
  v_impresiones int;
  v_clics int;
  v_reservas int;
  v_confirmadas int;
  v_atendidas int;
  v_canceladas int;
  v_publicidad int;
  v_nuevos int;
begin
  if p_barberia is distinct from public.mi_barberia() and not public.soy_admin() then
    return null;
  end if;

  select
    count(*) filter (where tipo = 'visita')::int,
    count(*) filter (where tipo = 'impresion')::int,
    count(*) filter (where tipo = 'clic')::int,
    count(*) filter (where tipo = 'reserva')::int
    into v_visitas, v_impresiones, v_clics, v_reservas
    from public.escaparate_eventos
   where barberia_id = p_barberia and creado_en >= v_desde;

  select
    count(*) filter (where c.estado in ('confirmada', 'atendida'))::int,
    count(*) filter (where c.estado = 'atendida')::int,
    count(*) filter (where c.estado in ('cancelada', 'no_vino'))::int,
    count(*) filter (where e.origen = 'publicidad')::int
    into v_confirmadas, v_atendidas, v_canceladas, v_publicidad
    from public.escaparate_eventos e
    join public.citas c on c.id = e.cita_id
   where e.barberia_id = p_barberia
     and e.tipo = 'reserva'
     and e.creado_en >= v_desde;

  select count(distinct c.cliente_id)::int
    into v_nuevos
    from public.escaparate_eventos e
    join public.citas c on c.id = e.cita_id
   where e.barberia_id = p_barberia
     and e.tipo = 'reserva'
     and e.creado_en >= v_desde
     and c.estado = 'atendida'
     and not exists (
       select 1 from public.visitas v
        where v.cliente_id = c.cliente_id and v.fecha < c.inicio
     );

  return json_build_object(
    'desde', v_desde,
    'visitas', v_visitas,
    'impresiones', v_impresiones,
    'clics', v_clics,
    'reservas', v_reservas,
    'reservas_confirmadas', v_confirmadas,
    'reservas_atendidas', v_atendidas,
    'reservas_canceladas', v_canceladas,
    'reservas_publicidad', v_publicidad,
    'clientes_nuevos', v_nuevos
  );
end;
$$;

revoke all on function public.escaparate_estadisticas(uuid) from public;
grant execute on function public.escaparate_estadisticas(uuid) to authenticated;

-- ------------------------------------------------------------
-- 11. Bloquear establecimientos concretos
-- ------------------------------------------------------------

create or replace function public.escaparate_bloquear(
  p_slug text, p_bloquear boolean default true
) returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_local  uuid := public.mi_barberia();
  v_target uuid;
begin
  if not public.es_dueno() then raise exception 'solo_dueno'; end if;

  select id into v_target from public.barberias where slug = p_slug;
  if v_target is null or v_target = v_local then return false; end if;

  update public.escaparates
     set bloqueados = case
           when p_bloquear then (
             select array_agg(distinct x)
               from unnest(bloqueados || v_target) as x
           )
           else array_remove(bloqueados, v_target)
         end,
         actualizado_en = now()
   where barberia_id = v_local;

  return found;
end;
$$;

revoke all on function public.escaparate_bloquear(text, boolean) from public;
grant execute on function public.escaparate_bloquear(text, boolean) to authenticated;

create or replace function public.escaparate_bloqueados()
returns json language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(json_agg(json_build_object(
    'id', b.id, 'nombre', b.nombre, 'slug', b.slug, 'tipo', b.tipo
  ) order by b.nombre), '[]'::json)
    from public.escaparates e
    join public.barberias b on b.id = any(e.bloqueados)
   where e.barberia_id = public.mi_barberia();
$$;

revoke all on function public.escaparate_bloqueados() from public;
grant execute on function public.escaparate_bloqueados() to authenticated;

-- ------------------------------------------------------------
-- 12. Limpieza de eventos (retención de 180 días)
-- ------------------------------------------------------------

create or replace function public.limpiar_escaparate()
returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_n int;
begin
  delete from public.escaparate_eventos
   where creado_en < now() - interval '180 days';
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

revoke all on function public.limpiar_escaparate() from public;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('limpiar-escaparate', '20 4 * * *', 'select public.limpiar_escaparate()');
  else
    raise notice 'pg_cron no disponible: limpiar_escaparate() se lanza a mano';
  end if;
exception when others then
  raise notice 'No se pudo programar limpiar_escaparate: %', sqlerrm;
end $$;

-- ------------------------------------------------------------
-- 13. Reserva pública con profesional opcional
-- ------------------------------------------------------------

drop function if exists public.solicitar_cita(text, uuid, timestamptz, text, text, text, origen_cita, text);

create or replace function public.solicitar_cita(
  p_slug      text,
  p_servicio  uuid,
  p_inicio    timestamptz,
  p_nombre    text,
  p_telefono  text,
  p_token     text default null,
  p_origen    origen_cita default 'web',
  p_pin       text default null,
  p_barbero   uuid default null
) returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_barberia uuid;
  v_cliente  uuid;
  v_servicio servicios%rowtype;
  v_codigo   text;
  v_cita     uuid;
  v_silla    uuid;
  v_fin      timestamptz;
begin
  perform public.limitar_peticion('cita:ip:' || public.ip_peticion(), 30, 60);
  if length(trim(p_telefono)) >= 6 then
    perform public.limitar_peticion('cita:tel:' || trim(p_telefono), 10, 1440);
  end if;

  select id into v_barberia from barberias where slug = p_slug and activo;
  if v_barberia is null then raise exception 'local_no_encontrado'; end if;

  if p_token is not null then
    select id into v_cliente from clientes
     where token_publico = p_token and barberia_id = v_barberia;
    if v_cliente is not null and public.pin_comprobar(v_cliente, p_pin) <> 'abierta' then
      raise exception 'tarjeta_protegida';
    end if;
  end if;

  select * into v_servicio
    from servicios
   where id = p_servicio and barberia_id = v_barberia and activo;
  if not found then raise exception 'servicio_no_valido'; end if;

  if p_barbero is not null and not exists (
    select 1 from barberos where id = p_barbero and barberia_id = v_barberia
  ) then
    raise exception 'profesional_no_valido';
  end if;

  v_fin := p_inicio + make_interval(mins => v_servicio.minutos);

  perform public.validar_hueco(v_barberia, p_inicio, v_servicio.minutos);

  perform pg_advisory_xact_lock(hashtext(v_barberia::text));

  v_silla := public.silla_libre(v_barberia, p_inicio, v_fin);
  if v_silla is null then raise exception 'horario_ocupado'; end if;

  if exists (
    select 1 from bloqueos_agenda b
     where b.barberia_id = v_barberia
       and tstzrange(b.desde, b.hasta, '[)') && tstzrange(p_inicio, v_fin, '[)')
  ) then
    raise exception 'horario_bloqueado';
  end if;

  if v_cliente is null and p_token is not null then
    select id into v_cliente from clientes
     where token_publico = p_token and barberia_id = v_barberia;
  end if;

  if v_cliente is null and length(trim(p_telefono)) >= 6 then
    select id into v_cliente from clientes
     where barberia_id = v_barberia and telefono = trim(p_telefono) limit 1;
  end if;

  if v_cliente is null then
    select 'P-' || lpad((coalesce(max(substring(codigo from 3)::int), 0) + 1)::text, 4, '0')
      into v_codigo from clientes where barberia_id = v_barberia;

    insert into clientes (barberia_id, codigo, nombre, telefono, cons_datos)
    values (v_barberia, v_codigo, trim(p_nombre), trim(p_telefono), true)
    returning id into v_cliente;
  end if;

  insert into citas
    (barberia_id, cliente_id, servicio_id, inicio, estado, origen, silla_id, barbero_id)
  values
    (v_barberia, v_cliente, v_servicio.id, p_inicio, 'confirmada', p_origen, v_silla, p_barbero)
  returning id into v_cita;

  return v_cita;
end;
$$;

revoke all on function public.solicitar_cita(
  text, uuid, timestamptz, text, text, text, public.origen_cita, text, uuid
) from public;
grant execute on function public.solicitar_cita(
  text, uuid, timestamptz, text, text, text, public.origen_cita, text, uuid
) to anon, authenticated;

-- ------------------------------------------------------------
-- 14. Mover una cita conservando el profesional
-- ------------------------------------------------------------

create or replace function public.mover_cita(
  p_token  text,
  p_cita   uuid,
  p_inicio timestamptz,
  p_pin    text default null,
  p_origen origen_cita default 'web'
) returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_cliente  uuid;
  v_cita     citas%rowtype;
  v_servicio servicios%rowtype;
  v_fin      timestamptz;
  v_silla    uuid;
  v_nueva    uuid;
begin
  select id into v_cliente from clientes where token_publico = p_token;
  if v_cliente is null then
    raise exception 'tarjeta_no_valida';
  end if;
  if public.pin_comprobar(v_cliente, p_pin) <> 'abierta' then
    raise exception 'tarjeta_protegida';
  end if;

  select * into v_cita from citas
   where id = p_cita and cliente_id = v_cliente
     and estado in ('pendiente', 'confirmada');
  if not found then
    raise exception 'cita_no_valida';
  end if;

  if v_cita.inicio <= now() + interval '2 hours' then
    raise exception 'demasiado_tarde';
  end if;

  select * into v_servicio from servicios where id = v_cita.servicio_id;
  if not found then
    raise exception 'servicio_no_valido';
  end if;

  perform public.validar_hueco(v_cita.barberia_id, p_inicio, v_servicio.minutos);

  v_fin := p_inicio + make_interval(mins => v_servicio.minutos);

  perform pg_advisory_xact_lock(hashtext(v_cita.barberia_id::text));

  update citas set estado = 'cancelada' where id = p_cita;

  v_silla := public.silla_libre(v_cita.barberia_id, p_inicio, v_fin);
  if v_silla is null then
    raise exception 'horario_ocupado';
  end if;

  if exists (
    select 1 from bloqueos_agenda b
     where b.barberia_id = v_cita.barberia_id
       and tstzrange(b.desde, b.hasta, '[)') && tstzrange(p_inicio, v_fin, '[)')
  ) then
    raise exception 'horario_bloqueado';
  end if;

  insert into citas
    (barberia_id, cliente_id, servicio_id, inicio, estado, origen, silla_id, barbero_id)
  values
    (v_cita.barberia_id, v_cliente, v_cita.servicio_id, p_inicio, 'confirmada', p_origen, v_silla, v_cita.barbero_id)
  returning id into v_nueva;

  return v_nueva;
end;
$$;

-- ------------------------------------------------------------
-- 15. Cita manual con profesional opcional
-- ------------------------------------------------------------

drop function if exists public.crear_cita(uuid, uuid, timestamptz, public.origen_cita, text, uuid);

create or replace function public.crear_cita(
  p_cliente  uuid,
  p_servicio uuid,
  p_inicio   timestamptz,
  p_origen   origen_cita default 'manual',
  p_nota     text default '',
  p_silla    uuid default null,
  p_barbero  uuid default null
) returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_local    uuid := public.mi_barberia();
  v_servicio servicios%rowtype;
  v_fin      timestamptz;
  v_silla    uuid;
  v_cita     uuid;
begin
  if v_local is null then raise exception 'sin_local'; end if;
  if not exists (
    select 1 from clientes where id = p_cliente and barberia_id = v_local
  ) then
    raise exception 'cliente_no_valido';
  end if;

  select * into v_servicio
    from servicios
   where id = p_servicio and barberia_id = v_local and activo;
  if not found then raise exception 'servicio_no_valido'; end if;

  if p_barbero is not null and not exists (
    select 1 from barberos where id = p_barbero and barberia_id = v_local
  ) then
    raise exception 'profesional_no_valido';
  end if;

  v_fin := p_inicio + make_interval(mins => v_servicio.minutos);

  perform public.validar_hueco(v_local, p_inicio, v_servicio.minutos);
  perform pg_advisory_xact_lock(hashtext(v_local::text));

  if p_silla is not null then
    if not exists (
      select 1 from sillas where id = p_silla and barberia_id = v_local and activa
    ) then
      raise exception 'silla_no_valida';
    end if;
    if exists (
      select 1 from citas ci
        join servicios s on s.id = ci.servicio_id
       where ci.silla_id = p_silla
         and ci.estado in ('pendiente', 'confirmada')
         and tstzrange(ci.inicio, ci.inicio + make_interval(mins => s.minutos), '[)')
             && tstzrange(p_inicio, v_fin, '[)')
    ) then
      raise exception 'horario_ocupado';
    end if;
    v_silla := p_silla;
  else
    v_silla := public.silla_libre(v_local, p_inicio, v_fin);
  end if;

  if v_silla is null then raise exception 'horario_ocupado'; end if;

  if exists (
    select 1 from bloqueos_agenda b
     where b.barberia_id = v_local
       and tstzrange(b.desde, b.hasta, '[)') && tstzrange(p_inicio, v_fin, '[)')
  ) then
    raise exception 'horario_bloqueado';
  end if;

  insert into citas
    (barberia_id, cliente_id, servicio_id, inicio, estado, origen, silla_id, nota, barbero_id)
  values
    (v_local, p_cliente, p_servicio, p_inicio, 'confirmada', p_origen, v_silla,
     coalesce(p_nota, ''), p_barbero)
  returning id into v_cita;

  return v_cita;
end;
$$;

revoke all on function public.crear_cita(uuid, uuid, timestamptz, public.origen_cita, text, uuid, uuid) from public;
grant execute on function public.crear_cita(uuid, uuid, timestamptz, public.origen_cita, text, uuid, uuid)
  to authenticated;
