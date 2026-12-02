-- ============================================================
-- JULEX · Compañero (asistente del equipo) · 2 dic 2026
--
-- El mismo motor conversacional del llavero, pero dentro de la app y
-- con el usuario autenticado. No sustituye a la RLS: la respeta.
--
--   · conversaciones y mensajes por usuario
--   · propuestas de escritura que el usuario confirma
--   · registro de acciones ejecutadas (auditoría)
--   · funciones de consulta agregada para no arrastrar toda la base
--     de datos en cada turno
--
-- Ninguna acción se ejecuta desde el navegador: se propone, se confirma
-- y se ejecuta aquí, con las mismas reglas que la agenda.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Conversaciones
-- ------------------------------------------------------------

create table if not exists public.companero_conversacion (
  id             uuid primary key default gen_random_uuid(),
  barberia_id    uuid not null references public.barberias (id) on delete cascade,
  barbero_id     uuid not null references auth.users (id) on delete cascade,
  canal          text not null default 'panel' check (canal in ('panel', 'admin')),
  estado         text not null default 'abierta' check (estado in ('abierta', 'cerrada')),
  tokens_entrada int not null default 0 check (tokens_entrada >= 0),
  tokens_salida  int not null default 0 check (tokens_salida >= 0),
  coste          numeric(10,6) not null default 0 check (coste >= 0),
  abierta_en     timestamptz not null default now(),
  cerrada_en     timestamptz
);
create index if not exists companero_conversacion_usuario
  on public.companero_conversacion (barbero_id, abierta_en desc);

create table if not exists public.companero_mensaje (
  id              uuid primary key default gen_random_uuid(),
  conversacion_id uuid not null references public.companero_conversacion (id) on delete cascade,
  papel           text not null check (papel in ('usuario', 'companero', 'sistema')),
  texto           text not null check (length(texto) between 1 and 8000),
  creado_en       timestamptz not null default now()
);
create index if not exists companero_mensaje_conversacion
  on public.companero_mensaje (conversacion_id, creado_en);

-- ------------------------------------------------------------
-- 2. Propuestas y auditoría
-- ------------------------------------------------------------

create table if not exists public.companero_accion (
  id              uuid primary key default gen_random_uuid(),
  barberia_id     uuid not null references public.barberias (id) on delete cascade,
  barbero_id      uuid not null references auth.users (id) on delete cascade,
  conversacion_id uuid references public.companero_conversacion (id) on delete set null,
  herramienta     text not null check (length(herramienta) between 1 and 60),
  argumentos      jsonb not null default '{}'::jsonb,
  resumen         text not null default '',
  riesgo          text not null default 'medio' check (riesgo in ('bajo', 'medio', 'alto')),
  clave           text not null default '',
  estado          text not null default 'propuesta'
    check (estado in ('propuesta', 'ejecutando', 'ejecutada', 'fallida', 'caducada')),
  resultado       jsonb,
  creado_en       timestamptz not null default now(),
  resuelto_en     timestamptz
);
create index if not exists companero_accion_usuario
  on public.companero_accion (barbero_id, creado_en desc);
-- Dos propuestas idénticas pendientes no pueden convivir: evita el doble clic.
create unique index if not exists companero_accion_pendiente_unica
  on public.companero_accion (barbero_id, clave)
  where estado = 'propuesta';

-- ------------------------------------------------------------
-- 3. RLS
-- ------------------------------------------------------------

alter table public.companero_conversacion enable row level security;
alter table public.companero_mensaje enable row level security;
alter table public.companero_accion enable row level security;

drop policy if exists "companero: conversaciones propias" on public.companero_conversacion;
drop policy if exists "companero: conversaciones propias lectura" on public.companero_conversacion;
drop policy if exists "companero: conversaciones propias alta" on public.companero_conversacion;
create policy "companero: conversaciones propias lectura" on public.companero_conversacion
  for select to authenticated
  using (barbero_id = auth.uid() and barberia_id = public.mi_barberia());
create policy "companero: conversaciones propias alta" on public.companero_conversacion
  for insert to authenticated
  with check (barbero_id = auth.uid() and barberia_id = public.mi_barberia());

drop policy if exists "companero: mensajes propios" on public.companero_mensaje;
drop policy if exists "companero: mensajes propios lectura" on public.companero_mensaje;
drop policy if exists "companero: mensajes propios alta" on public.companero_mensaje;
create policy "companero: mensajes propios lectura" on public.companero_mensaje
  for select to authenticated
  using (
    exists (
      select 1 from public.companero_conversacion c
       where c.id = conversacion_id
         and c.barbero_id = auth.uid()
         and c.barberia_id = public.mi_barberia()
    )
  );
create policy "companero: mensajes propios alta" on public.companero_mensaje
  for insert to authenticated
  with check (
    exists (
      select 1 from public.companero_conversacion c
       where c.id = conversacion_id
         and c.barbero_id = auth.uid()
         and c.barberia_id = public.mi_barberia()
    )
  );

-- Las acciones se leen, pero no se escriben desde el navegador. Solo las
-- tocan las funciones security definer de abajo. Si el cliente pudiera
-- marcar una propuesta como ejecutada, la confirmación no serviría de nada.
drop policy if exists "companero: acciones propias" on public.companero_accion;
create policy "companero: acciones propias" on public.companero_accion
  for select to authenticated
  using (barbero_id = auth.uid() and barberia_id = public.mi_barberia());

drop policy if exists "companero: admin lee acciones" on public.companero_accion;
create policy "companero: admin lee acciones" on public.companero_accion
  for select to authenticated using (public.soy_admin());

grant select, insert on public.companero_conversacion to authenticated;
grant select, insert on public.companero_mensaje to authenticated;
grant select on public.companero_accion to authenticated;

-- ------------------------------------------------------------
-- 4. Quién es y qué local tiene
-- ------------------------------------------------------------

create or replace function public.companero_perfil()
returns json language plpgsql stable security definer
set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid();
  v_barbero record;
  v_local record;
begin
  if v_uid is null then return json_build_object('rol', null); end if;

  if public.soy_admin() then
    return json_build_object(
      'rol', 'admin',
      'barbero_id', v_uid,
      'nombre', 'Administrador',
      'barberia_id', null,
      'local', null,
      'es_dueno', false
    );
  end if;

  select b.id, b.nombre, b.rol, b.barberia_id
    into v_barbero
    from public.barberos b
   where b.id = v_uid;

  if not found then return json_build_object('rol', null); end if;

  select b.nombre, b.slug, b.tipo, coalesce(b.zona, 'Europe/Madrid') as zona,
         b.estado_cobro, b.proximo_pago, b.telefono, b.direccion,
         coalesce(b.google_resena_url, '') as google_resena_url,
         coalesce(b.activo, true) as activo
    into v_local
    from public.barberias b
   where b.id = v_barbero.barberia_id;

  return json_build_object(
    'rol', v_barbero.rol,
    'barbero_id', v_uid,
    'nombre', v_barbero.nombre,
    'barberia_id', v_barbero.barberia_id,
    'es_dueno', v_barbero.rol = 'dueno',
    'local', json_build_object(
      'nombre', v_local.nombre,
      'slug', v_local.slug,
      'tipo', v_local.tipo,
      'zona', v_local.zona,
      'estado_cobro', v_local.estado_cobro,
      'proximo_pago', v_local.proximo_pago,
      'telefono', coalesce(v_local.telefono, ''),
      'direccion', coalesce(v_local.direccion, ''),
      'google_resena_url', v_local.google_resena_url,
      'activo', v_local.activo
    )
  );
end;
$$;

revoke all on function public.companero_perfil() from public;
grant execute on function public.companero_perfil() to authenticated;

-- ------------------------------------------------------------
-- 5. Resumen del negocio
-- ------------------------------------------------------------

create or replace function public.companero_resumen(p_barberia uuid)
returns json language plpgsql stable security definer
set search_path = public, pg_temp as $$
declare
  v_zona      text;
  v_hoy       date;
  v_lunes     date;
  v_mes       date;
  v_resumen   json;
begin
  if p_barberia is null or not (coalesce(p_barberia = public.mi_barberia(), false) or public.soy_admin()) then
    raise exception 'sin_permiso';
  end if;

  select coalesce(zona, 'Europe/Madrid') into v_zona
    from public.barberias where id = p_barberia;
  if v_zona is null then raise exception 'local_no_encontrado'; end if;

  v_hoy := (now() at time zone v_zona)::date;
  v_lunes := date_trunc('week', v_hoy::timestamp)::date;
  v_mes := date_trunc('month', v_hoy::timestamp)::date;

  select json_build_object(
    'hoy', json_build_object(
      'citas', (select count(*) from public.citas c
                 where c.barberia_id = p_barberia
                   and (c.inicio at time zone v_zona)::date = v_hoy),
      'atendidas', (select count(*) from public.citas c
                 where c.barberia_id = p_barberia
                   and (c.inicio at time zone v_zona)::date = v_hoy
                   and c.estado = 'atendida'),
      'pendientes', (select count(*) from public.citas c
                 where c.barberia_id = p_barberia
                   and (c.inicio at time zone v_zona)::date = v_hoy
                   and c.estado = 'pendiente'),
      'noVino', (select count(*) from public.citas c
                 where c.barberia_id = p_barberia
                   and (c.inicio at time zone v_zona)::date = v_hoy
                   and c.estado = 'no_vino')
    ),
    'manana', json_build_object(
      'citas', (select count(*) from public.citas c
                 where c.barberia_id = p_barberia
                   and (c.inicio at time zone v_zona)::date = v_hoy + 1
                   and c.estado in ('pendiente', 'confirmada'))
    ),
    'semana', json_build_object(
      'citas', (select count(*) from public.citas c
                 where c.barberia_id = p_barberia
                   and (c.inicio at time zone v_zona)::date between v_lunes and v_lunes + 6
                   and c.estado in ('pendiente', 'confirmada')),
      'ingresos', (select coalesce(sum(v.precio), 0) from public.visitas v
                 where v.barberia_id = p_barberia
                   and (v.fecha at time zone v_zona)::date between v_lunes and v_lunes + 6)
    ),
    'mes', json_build_object(
      'citas', (select count(*) from public.citas c
                 where c.barberia_id = p_barberia
                   and (c.inicio at time zone v_zona)::date >= v_mes
                   and (c.inicio at time zone v_zona)::date <= v_hoy
                   and c.estado in ('pendiente', 'confirmada')),
      'ingresos', (select coalesce(sum(v.precio), 0) from public.visitas v
                 where v.barberia_id = p_barberia
                   and (v.fecha at time zone v_zona)::date >= v_mes
                   and (v.fecha at time zone v_zona)::date <= v_hoy),
      'nuevosClientes', (select count(*) from public.clientes c
                 where c.barberia_id = p_barberia
                   and (c.creado_en at time zone v_zona)::date >= v_mes)
    ),
    'clientes', json_build_object(
      'total', (select count(*) from public.clientes c where c.barberia_id = p_barberia),
      'activos30', (select count(distinct v.cliente_id) from public.visitas v
                 where v.barberia_id = p_barberia
                   and (v.fecha at time zone v_zona)::date >= v_hoy - 30),
      'inactivos60', (select count(*) from public.clientes c
                 where c.barberia_id = p_barberia
                   and exists (select 1 from public.visitas v where v.cliente_id = c.id)
                   and not exists (select 1 from public.visitas v
                                    where v.cliente_id = c.id
                                      and (v.fecha at time zone v_zona)::date >= v_hoy - 60)),
      'deberianVolver', (select count(*) from public.clientes c
                 where c.barberia_id = p_barberia
                   and exists (select 1 from public.visitas v where v.cliente_id = c.id)
                   and not exists (select 1 from public.visitas v
                                    where v.cliente_id = c.id
                                      and (v.fecha at time zone v_zona)::date >= v_hoy - 45)
                   and not exists (select 1 from public.citas ci
                                    where ci.cliente_id = c.id
                                      and ci.estado in ('pendiente', 'confirmada')
                                      and ci.inicio >= now()))
    ),
    'llaveros', json_build_object(
      'total', (select count(*) from public.llaveros l where l.barberia_id = p_barberia),
      'activos', (select count(*) from public.llaveros l
                 where l.barberia_id = p_barberia and l.estado = 'activo'),
      'sinAsignar', (select count(*) from public.llaveros l
                 where l.barberia_id = p_barberia and l.estado = 'sin_asignar')
    ),
    'cola', json_build_object(
      'esperando', (select count(*) from public.cola q
                 where q.barberia_id = p_barberia
                   and q.estado = 'esperando'
                   and (q.llegada_en at time zone v_zona)::date = v_hoy),
      'enSillon', (select count(*) from public.cola q
                 where q.barberia_id = p_barberia
                   and q.estado = 'sillon'
                   and (q.llegada_en at time zone v_zona)::date = v_hoy)
    ),
    'esperas', (select count(*) from public.lista_espera e
                 where e.barberia_id = p_barberia and e.estado in ('esperando', 'ofrecido')),
    'resenasPendientes', (select count(*) from public.resenas r
                 where r.barberia_id = p_barberia
                   and r.estado = 'pendiente'
                   and r.programada_para <= now()),
    'topServicio', (
      select json_build_object('nombre', s.nombre, 'veces', x.n)
        from (
          select c.servicio_id, count(*) as n
            from public.citas c
           where c.barberia_id = p_barberia
             and (c.inicio at time zone v_zona)::date >= v_mes
             and (c.inicio at time zone v_zona)::date <= v_hoy
             and c.estado in ('pendiente', 'confirmada', 'atendida')
           group by c.servicio_id
           order by n desc
           limit 1
        ) x
        join public.servicios s on s.id = x.servicio_id
    ),
    'topDia', (
      select json_build_object(
        'dia', case extract(dow from x.d)
                 when 0 then 'domingo' when 1 then 'lunes' when 2 then 'martes'
                 when 3 then 'miércoles' when 4 then 'jueves' when 5 then 'viernes'
                 else 'sábado' end || ' ' || to_char(x.d, 'DD/MM'),
        'citas', x.n
      )
        from (
          select (c.inicio at time zone v_zona)::date as d, count(*) as n
            from public.citas c
           where c.barberia_id = p_barberia
             and (c.inicio at time zone v_zona)::date >= v_hoy - 27
             and (c.inicio at time zone v_zona)::date <= v_hoy
             and c.estado in ('pendiente', 'confirmada', 'atendida')
           group by d
           order by n desc
           limit 1
        ) x
    ),
    'topEmpleado', (
      select json_build_object('nombre', b.nombre, 'citas', x.n)
        from (
          select c.barbero_id, count(*) as n
            from public.citas c
           where c.barberia_id = p_barberia
             and c.barbero_id is not null
             and (c.inicio at time zone v_zona)::date >= v_mes
             and (c.inicio at time zone v_zona)::date <= v_hoy
             and c.estado in ('pendiente', 'confirmada', 'atendida')
           group by c.barbero_id
           order by n desc
           limit 1
        ) x
        join public.barberos b on b.id = x.barbero_id
    )
  ) into v_resumen;

  return v_resumen;
end;
$$;

revoke all on function public.companero_resumen(uuid) from public;
grant execute on function public.companero_resumen(uuid) to authenticated;

-- ------------------------------------------------------------
-- 6. Clientes
-- ------------------------------------------------------------

create or replace function public.companero_clientes(
  p_barberia uuid,
  p_filtro   text default 'todos',
  p_dias     int default 60,
  p_q        text default '',
  p_limite   int default 12
) returns json language plpgsql stable security definer
set search_path = public, pg_temp as $$
declare
  v_zona  text;
  v_hoy   date;
  v_dias  int := greatest(1, least(coalesce(p_dias, 60), 365));
  v_tope  int := greatest(1, least(coalesce(p_limite, 12), 40));
  v_filtro text := coalesce(nullif(trim(p_filtro), ''), 'todos');
begin
  if p_barberia is null or not (coalesce(p_barberia = public.mi_barberia(), false) or public.soy_admin()) then
    raise exception 'sin_permiso';
  end if;

  select coalesce(zona, 'Europe/Madrid') into v_zona from public.barberias where id = p_barberia;
  v_hoy := (now() at time zone v_zona)::date;

  return coalesce((
    select json_agg(x order by x.dias desc nulls last, x.nombre)
      from (
        select c.id, c.nombre, c.telefono, c.codigo,
               u.ultima as ultima_visita,
               case when u.ultima is null then null
                    else v_hoy - (u.ultima at time zone v_zona)::date end as dias,
               (select count(*) from public.citas ci
                 where ci.cliente_id = c.id
                   and ci.estado in ('pendiente', 'confirmada')
                   and ci.inicio >= now()) as citas_futuras,
               (coalesce(c.cons_marketing, false) or coalesce(c.cons_promociones, false)) as consentimiento,
               exists (select 1 from public.llaveros l
                        where l.cliente_id = c.id and l.estado = 'activo') as llavero
          from public.clientes c
          left join lateral (
            select max(v.fecha) as ultima
              from public.visitas v
             where v.cliente_id = c.id
          ) u on true
         where c.barberia_id = p_barberia
           and (
             coalesce(trim(p_q), '') = ''
             or translate(lower(c.nombre), 'áéíóúüñ', 'aeiouun')
                  like '%' || translate(lower(trim(p_q)), 'áéíóúüñ', 'aeiouun') || '%'
             or c.telefono like '%' || trim(p_q) || '%'
             or lower(c.codigo) = lower(trim(p_q))
             or c.id::text = trim(p_q)
           )
           and (
             v_filtro = 'todos'
             or (v_filtro = 'inactivos' and u.ultima is not null
                 and v_hoy - (u.ultima at time zone v_zona)::date > v_dias)
             or (v_filtro = 'activos' and u.ultima is not null
                 and v_hoy - (u.ultima at time zone v_zona)::date <= v_dias)
           )
         order by dias desc nulls last, c.nombre
         limit v_tope
      ) x
  ), '[]'::json);
end;
$$;

revoke all on function public.companero_clientes(uuid, text, int, text, int) from public;
grant execute on function public.companero_clientes(uuid, text, int, text, int) to authenticated;

-- ------------------------------------------------------------
-- 7. Agenda y huecos
-- ------------------------------------------------------------

create or replace function public.companero_agenda(
  p_barberia uuid,
  p_desde    date,
  p_hasta    date,
  p_q        text default '',
  p_limite   int default 60
) returns json language plpgsql stable security definer
set search_path = public, pg_temp as $$
declare
  v_zona text;
  v_tope int := greatest(1, least(coalesce(p_limite, 60), 200));
begin
  if p_barberia is null or not (coalesce(p_barberia = public.mi_barberia(), false) or public.soy_admin()) then
    raise exception 'sin_permiso';
  end if;

  select coalesce(zona, 'Europe/Madrid') into v_zona from public.barberias where id = p_barberia;

  return coalesce((
    select json_agg(x order by x.inicio)
      from (
        select c.id, c.inicio, c.estado,
               cl.nombre as cliente, cl.id as cliente_id, cl.telefono,
               s.nombre as servicio, s.id as servicio_id, s.minutos, s.precio,
               b.nombre as barbero, b.id as barbero_id,
               c.silla_id
          from public.citas c
          join public.clientes cl on cl.id = c.cliente_id
          join public.servicios s on s.id = c.servicio_id
          left join public.barberos b on b.id = c.barbero_id
         where c.barberia_id = p_barberia
           and (c.inicio at time zone v_zona)::date between p_desde and p_hasta
           and (
             coalesce(trim(p_q), '') = ''
             or translate(lower(cl.nombre), 'áéíóúüñ', 'aeiouun')
                  like '%' || translate(lower(trim(p_q)), 'áéíóúüñ', 'aeiouun') || '%'
             or translate(lower(s.nombre), 'áéíóúüñ', 'aeiouun')
                  like '%' || translate(lower(trim(p_q)), 'áéíóúüñ', 'aeiouun') || '%'
             or c.id::text = trim(p_q)
           )
         order by c.inicio
         limit v_tope
      ) x
  ), '[]'::json);
end;
$$;

revoke all on function public.companero_agenda(uuid, date, date, text, int) from public;
grant execute on function public.companero_agenda(uuid, date, date, text, int) to authenticated;

create or replace function public.companero_huecos(
  p_barberia uuid,
  p_fecha    date,
  p_minutos  int default 30
) returns json language plpgsql stable security definer
set search_path = public, pg_temp as $$
declare
  v_slug text;
  v_zona text;
begin
  if p_barberia is null or not (coalesce(p_barberia = public.mi_barberia(), false) or public.soy_admin()) then
    raise exception 'sin_permiso';
  end if;

  select slug, coalesce(zona, 'Europe/Madrid') into v_slug, v_zona
    from public.barberias where id = p_barberia;
  if v_slug is null then return '[]'::json; end if;

  return public.huecos_asistente(v_slug, p_fecha, greatest(10, least(p_minutos, 240)), 30, v_zona);
end;
$$;

revoke all on function public.companero_huecos(uuid, date, int) from public;
grant execute on function public.companero_huecos(uuid, date, int) to authenticated;

-- ------------------------------------------------------------
-- 8. Servicios, equipo, llaveros, cola
-- ------------------------------------------------------------

create or replace function public.companero_servicios(p_barberia uuid)
returns json language plpgsql stable security definer
set search_path = public, pg_temp as $$
begin
  if p_barberia is null or not (coalesce(p_barberia = public.mi_barberia(), false) or public.soy_admin()) then
    raise exception 'sin_permiso';
  end if;

  return coalesce((
    select json_agg(json_build_object(
      'id', s.id, 'nombre', s.nombre, 'precio', s.precio, 'minutos', s.minutos,
      'activo', s.activo
    ) order by s.orden, s.nombre)
      from public.servicios s
     where s.barberia_id = p_barberia and s.activo
  ), '[]'::json);
end;
$$;

revoke all on function public.companero_servicios(uuid) from public;
grant execute on function public.companero_servicios(uuid) to authenticated;

create or replace function public.companero_equipo(p_barberia uuid)
returns json language plpgsql stable security definer
set search_path = public, pg_temp as $$
declare
  v_zona text;
  v_mes  date;
begin
  if p_barberia is null or not (coalesce(p_barberia = public.mi_barberia(), false) or public.soy_admin()) then
    raise exception 'sin_permiso';
  end if;

  select coalesce(zona, 'Europe/Madrid') into v_zona from public.barberias where id = p_barberia;
  v_mes := date_trunc('month', (now() at time zone v_zona)::date::timestamp)::date;

  return coalesce((
    select json_agg(json_build_object(
      'id', b.id, 'nombre', b.nombre, 'rol', b.rol,
      'citas_mes', (select count(*) from public.citas c
                     where c.barbero_id = b.id
                       and (c.inicio at time zone v_zona)::date >= v_mes)
    ) order by b.nombre)
      from public.barberos b
     where b.barberia_id = p_barberia
  ), '[]'::json);
end;
$$;

revoke all on function public.companero_equipo(uuid) from public;
grant execute on function public.companero_equipo(uuid) to authenticated;

create or replace function public.companero_llaveros(
  p_barberia uuid,
  p_estado   text default 'todos'
) returns json language plpgsql stable security definer
set search_path = public, pg_temp as $$
declare
  v_estado text := coalesce(nullif(trim(p_estado), ''), 'todos');
begin
  if p_barberia is null or not (coalesce(p_barberia = public.mi_barberia(), false) or public.soy_admin()) then
    raise exception 'sin_permiso';
  end if;

  return json_build_object(
    'total', (select count(*) from public.llaveros where barberia_id = p_barberia),
    'activos', (select count(*) from public.llaveros where barberia_id = p_barberia and estado = 'activo'),
    'sin_asignar_num', (select count(*) from public.llaveros where barberia_id = p_barberia and estado = 'sin_asignar'),
    'retirados', (select count(*) from public.llaveros where barberia_id = p_barberia and estado = 'retirado'),
    'sin_asignar', coalesce((
      select json_agg(json_build_object('id', l.id, 'codigo_corto', l.codigo_corto,
                                        'lote', l.lote) order by l.creado_en)
        from public.llaveros l
       where l.barberia_id = p_barberia and l.estado = 'sin_asignar'
         and v_estado in ('todos', 'sin_asignar')
    ), '[]'::json),
    'activos_lista', coalesce((
      select json_agg(json_build_object('id', l.id, 'codigo_corto', l.codigo_corto,
                                        'cliente', c.nombre, 'cliente_id', l.cliente_id)
                      order by l.asignado_en desc)
        from public.llaveros l
        left join public.clientes c on c.id = l.cliente_id
       where l.barberia_id = p_barberia and l.estado = 'activo'
         and v_estado in ('todos', 'activo')
    ), '[]'::json)
  );
end;
$$;

revoke all on function public.companero_llaveros(uuid, text) from public;
grant execute on function public.companero_llaveros(uuid, text) to authenticated;

create or replace function public.companero_cola(p_barberia uuid)
returns json language plpgsql stable security definer
set search_path = public, pg_temp as $$
declare
  v_zona text;
begin
  if p_barberia is null or not (coalesce(p_barberia = public.mi_barberia(), false) or public.soy_admin()) then
    raise exception 'sin_permiso';
  end if;

  select coalesce(zona, 'Europe/Madrid') into v_zona from public.barberias where id = p_barberia;

  return json_build_object(
    'esperando', coalesce((
      select json_agg(json_build_object(
        'id', q.id, 'cliente', cl.nombre, 'cliente_id', q.cliente_id,
        'servicio', s.nombre, 'servicio_id', q.servicio_id,
        'llegada', q.llegada_en,
        'minutos', round(extract(epoch from (now() - q.llegada_en)) / 60)::int
      ) order by q.llegada_en)
        from public.cola q
        join public.clientes cl on cl.id = q.cliente_id
        left join public.servicios s on s.id = q.servicio_id
       where q.barberia_id = p_barberia and q.estado = 'esperando'
         and (q.llegada_en at time zone v_zona)::date = (now() at time zone v_zona)::date
    ), '[]'::json),
    'sillon', coalesce((
      select json_agg(json_build_object(
        'id', q.id, 'cliente', cl.nombre, 'cliente_id', q.cliente_id,
        'servicio', s.nombre, 'servicio_id', q.servicio_id,
        'inicio', q.inicio_en,
        'minutos', round(extract(epoch from (now() - q.inicio_en)) / 60)::int,
        'silla_id', q.silla_id
      ) order by q.inicio_en)
        from public.cola q
        join public.clientes cl on cl.id = q.cliente_id
        left join public.servicios s on s.id = q.servicio_id
       where q.barberia_id = p_barberia and q.estado = 'sillon'
         and (q.llegada_en at time zone v_zona)::date = (now() at time zone v_zona)::date
    ), '[]'::json)
  );
end;
$$;

revoke all on function public.companero_cola(uuid) from public;
grant execute on function public.companero_cola(uuid) to authenticated;

-- ------------------------------------------------------------
-- 9. Suscripción, escaparate y recepción
-- ------------------------------------------------------------

create or replace function public.companero_suscripcion(p_barberia uuid)
returns json language plpgsql stable security definer
set search_path = public, pg_temp as $$
declare
begin
  if p_barberia is null or not (coalesce(p_barberia = public.mi_barberia(), false) or public.soy_admin()) then
    raise exception 'sin_permiso';
  end if;

  return (
    select json_build_object(
      'estado_cobro', b.estado_cobro,
      'proximo_pago', b.proximo_pago,
      'activo', b.activo,
      'cuota', 25,
      'recepcion_activa', coalesce(b.recepcion_activa, false),
      'escaparate_activo', coalesce(b.escaparate_activo, false),
      'suscripcion', (select s.estado from public.suscripciones s where s.barberia_id = p_barberia),
      'periodo_fin', (select s.periodo_fin from public.suscripciones s where s.barberia_id = p_barberia)
    )
      from public.barberias b where b.id = p_barberia
  );
end;
$$;

revoke all on function public.companero_suscripcion(uuid) from public;
grant execute on function public.companero_suscripcion(uuid) to authenticated;

create or replace function public.companero_escaparate(p_barberia uuid)
returns json language plpgsql stable security definer
set search_path = public, pg_temp as $$
begin
  if p_barberia is null or not (coalesce(p_barberia = public.mi_barberia(), false) or public.soy_admin()) then
    raise exception 'sin_permiso';
  end if;

  return json_build_object(
    'contratado', (select coalesce(b.escaparate_activo, false) from public.barberias b where b.id = p_barberia),
    'publicado', coalesce((select e.publicado from public.escaparates e where e.barberia_id = p_barberia), false),
    'fotos', (select count(*) from public.escaparate_fotos f where f.barberia_id = p_barberia and f.activo),
    'promos', (select count(*) from public.escaparate_promos p where p.barberia_id = p_barberia and p.activo),
    'visitas_30', (select count(*) from public.escaparate_eventos ev
                    where ev.barberia_id = p_barberia
                      and ev.creado_en >= now() - interval '30 days')
  );
end;
$$;

revoke all on function public.companero_escaparate(uuid) from public;
grant execute on function public.companero_escaparate(uuid) to authenticated;

create or replace function public.companero_recepcion(p_barberia uuid)
returns json language plpgsql stable security definer
set search_path = public, pg_temp as $$
begin
  if p_barberia is null or not (coalesce(p_barberia = public.mi_barberia(), false) or public.soy_admin()) then
    raise exception 'sin_permiso';
  end if;

  return json_build_object(
    'contratada', (select coalesce(b.recepcion_activa, false) from public.barberias b where b.id = p_barberia),
    'estado', (select w.estado from public.wa_linea w where w.barberia_id = p_barberia),
    'modo', (select w.modo from public.wa_linea w where w.barberia_id = p_barberia),
    'telefono', (select w.telefono_visible from public.wa_linea w where w.barberia_id = p_barberia),
    'conversaciones_30', (select count(*) from public.asistente_conversacion a
                           where a.barberia_id = p_barberia
                             and a.canal = 'whatsapp'
                             and a.abierta_en >= now() - interval '30 days'),
    'pendientes_aprobar', (select count(*) from public.wa_aprobacion p
                            where p.barberia_id = p_barberia and p.estado = 'pendiente')
  );
end;
$$;

revoke all on function public.companero_recepcion(uuid) from public;
grant execute on function public.companero_recepcion(uuid) to authenticated;

-- ------------------------------------------------------------
-- 10. Propuestas: crear y confirmar
-- ------------------------------------------------------------

create or replace function public.companero_proponer(
  p_herramienta text,
  p_argumentos  jsonb,
  p_resumen     text,
  p_riesgo      text,
  p_clave       text
) returns json language plpgsql security definer
set search_path = public, pg_temp as $$
declare
  v_local uuid := public.mi_barberia();
  v_id    uuid;
  v_existe uuid;
BEGIN
  if v_local is null then raise exception 'sin_local'; end if;
  if not exists (select 1 from public.barberos where id = auth.uid() and barberia_id = v_local) then
    raise exception 'sin_permiso';
  end if;
  if exists (select 1 from public.barberias
              where id = v_local and estado_cobro in ('lectura', 'suspendido')) then
    raise exception 'solo_lectura';
  end if;

  -- La misma propuesta pendiente se reutiliza: el doble clic no crea dos.
  select id into v_existe
    from public.companero_accion
   where barbero_id = auth.uid()
     and clave = p_clave
     and estado = 'propuesta'
     and creado_en > now() - interval '15 minutes'
   limit 1;
  if v_existe is not null then
    return json_build_object('id', v_existe, 'ya_existia', true);
  end if;

  update public.companero_accion
     set estado = 'caducada', resuelto_en = now()
   where barbero_id = auth.uid() and clave = p_clave and estado = 'propuesta';

  insert into public.companero_accion
    (barberia_id, barbero_id, herramienta, argumentos, resumen, riesgo, clave)
  values
    (v_local, auth.uid(), p_herramienta, coalesce(p_argumentos, '{}'::jsonb),
     coalesce(p_resumen, ''), coalesce(nullif(p_riesgo, ''), 'medio'), coalesce(p_clave, ''))
  returning id into v_id;

  return json_build_object('id', v_id, 'ya_existia', false);
end;
$$;

revoke all on function public.companero_proponer(text, jsonb, text, text, text) from public;
grant execute on function public.companero_proponer(text, jsonb, text, text, text) to authenticated;

create or replace function public.companero_confirmar(p_accion uuid)
returns json language plpgsql security definer
set search_path = public, pg_temp as $$
declare
  v_local uuid := public.mi_barberia();
  v_accion public.companero_accion%rowtype;
  v_resultado jsonb;
  v_id uuid;
  v_codigo text;
  v_estado text;
begin
  if v_local is null then return jsonb_build_object('ok', false, 'error', 'sin_local'); end if;

  select * into v_accion
    from public.companero_accion
   where id = p_accion
     and barbero_id = auth.uid()
     and barberia_id = v_local
   for update;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'propuesta_no_encontrada');
  end if;
  if v_accion.estado <> 'propuesta' then
    return jsonb_build_object('ok', false, 'error', 'ya_resuelta', 'estado', v_accion.estado);
  end if;
  if v_accion.creado_en < now() - interval '15 minutes' then
    update public.companero_accion set estado = 'caducada', resuelto_en = now() where id = p_accion;
    return jsonb_build_object('ok', false, 'error', 'propuesta_caducada');
  end if;

  select estado_cobro into v_estado from public.barberias where id = v_local;
  if v_estado in ('lectura', 'suspendido') then
    update public.companero_accion
       set estado = 'fallida', resuelto_en = now(),
           resultado = jsonb_build_object('error', 'solo_lectura')
     where id = p_accion;
    return jsonb_build_object('ok', false, 'error', 'solo_lectura');
  end if;

  update public.companero_accion set estado = 'ejecutando' where id = p_accion;

  begin
    case v_accion.herramienta
      when 'crear_cita' then
        v_id := public.crear_cita(
          (v_accion.argumentos ->> 'cliente_id')::uuid,
          (v_accion.argumentos ->> 'servicio_id')::uuid,
          (v_accion.argumentos ->> 'inicio')::timestamptz,
          'manual',
          coalesce(v_accion.argumentos ->> 'nota', ''),
          null,
          null
        );
        v_resultado := jsonb_build_object(
          'cita_id', v_id,
          'inicio', (select inicio from public.citas where id = v_id)
        );

      when 'mover_cita' then
        perform public.editar_cita(
          (v_accion.argumentos ->> 'cita_id')::uuid,
          (v_accion.argumentos ->> 'inicio')::timestamptz,
          (v_accion.argumentos ->> 'servicio_id')::uuid,
          null,
          null
        );
        v_resultado := jsonb_build_object(
          'movida', true,
          'inicio', (v_accion.argumentos ->> 'inicio')
        );

      when 'cancelar_cita' then
        update public.citas
           set estado = 'cancelada'
         where id = (v_accion.argumentos ->> 'cita_id')::uuid
           and barberia_id = v_local
           and estado in ('pendiente', 'confirmada');
        if not found then raise exception 'cita_no_abierta'; end if;
        v_resultado := jsonb_build_object('cancelada', true);

      when 'marcar_cita' then
        update public.citas
           set estado = (v_accion.argumentos ->> 'estado')::public.estado_cita
         where id = (v_accion.argumentos ->> 'cita_id')::uuid
           and barberia_id = v_local;
        if not found then raise exception 'cita_no_encontrada'; end if;
        v_resultado := jsonb_build_object('estado', v_accion.argumentos ->> 'estado');

      when 'crear_cliente' then
        perform pg_advisory_xact_lock(hashtext('cliente:' || v_local::text));
        select 'P-' || lpad((coalesce(max(substring(codigo from 3)::int), 0) + 1)::text, 4, '0')
          into v_codigo
          from public.clientes where barberia_id = v_local;
        insert into public.clientes
          (barberia_id, codigo, nombre, telefono, notas, cons_datos)
        values
          (v_local, v_codigo,
           trim(v_accion.argumentos ->> 'nombre'),
           coalesce(trim(v_accion.argumentos ->> 'telefono'), ''),
           coalesce(v_accion.argumentos ->> 'notas', ''),
           true)
        returning id into v_id;
        v_resultado := jsonb_build_object('cliente_id', v_id, 'codigo', v_codigo);

      when 'anadir_cola' then
        if exists (
          select 1 from public.cola q
           where q.cliente_id = (v_accion.argumentos ->> 'cliente_id')::uuid
             and q.barberia_id = v_local
             and q.estado in ('esperando', 'sillon')
        ) then
          raise exception 'ya_esta_en_cola';
        end if;
        insert into public.cola (barberia_id, cliente_id, servicio_id, origen)
        values (
          v_local,
          (v_accion.argumentos ->> 'cliente_id')::uuid,
          nullif(v_accion.argumentos ->> 'servicio_id', '')::uuid,
          'mostrador'
        )
        returning id into v_id;
        v_resultado := jsonb_build_object('cola_id', v_id);

      when 'aplicar_recompensa' then
        perform public.aplicar_recompensa((v_accion.argumentos ->> 'cliente_id')::uuid);
        v_resultado := jsonb_build_object('aplicada', true);

      when 'vincular_llavero' then
        update public.llaveros
           set estado = 'activo',
               cliente_id = (v_accion.argumentos ->> 'cliente_id')::uuid,
               asignado_en = now()
         where id = (v_accion.argumentos ->> 'llavero_id')::uuid
           and barberia_id = v_local
           and estado = 'sin_asignar';
        if not found then raise exception 'llavero_no_disponible'; end if;
        v_resultado := jsonb_build_object('vinculado', true);

      else
        raise exception 'herramienta_no_soportada';
    end case;

    update public.companero_accion
       set estado = 'ejecutada', resultado = v_resultado, resuelto_en = now()
     where id = p_accion;

    return jsonb_build_object('ok', true, 'resultado', v_resultado);
  exception when others then
    update public.companero_accion
       set estado = 'fallida', resuelto_en = now(),
           resultado = jsonb_build_object('error', SQLERRM)
     where id = p_accion;
    return jsonb_build_object('ok', false, 'error', SQLERRM);
  end;
end;
$$;

revoke all on function public.companero_confirmar(uuid) from public;
grant execute on function public.companero_confirmar(uuid) to authenticated;

-- ------------------------------------------------------------
-- 11. Registrar el consumo del turno
-- ------------------------------------------------------------

create or replace function public.companero_registrar_turno(
  p_conversacion uuid,
  p_entrada      int,
  p_salida       int,
  p_coste        numeric
) returns void language plpgsql security definer
set search_path = public, pg_temp as $$
begin
  update public.companero_conversacion
     set tokens_entrada = tokens_entrada + greatest(0, coalesce(p_entrada, 0)),
         tokens_salida  = tokens_salida  + greatest(0, coalesce(p_salida, 0)),
         coste          = coste + greatest(0, coalesce(p_coste, 0))
   where id = p_conversacion
     and barbero_id = auth.uid()
     and barberia_id = public.mi_barberia();
end;
$$;

revoke all on function public.companero_registrar_turno(uuid, int, int, numeric) from public;
grant execute on function public.companero_registrar_turno(uuid, int, int, numeric) to authenticated;
