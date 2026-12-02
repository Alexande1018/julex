-- ============================================================
-- JULEX · ENTRE COLEGAS
--
-- Recomendar JULEX y ganar llaveros. Cada negocio tiene un código
-- permanente. Cuando un negocio invitado se da de alta con ese código y
-- paga su primera mensualidad, el recomendador gana un bloque de llaveros
-- (5 por defecto) tras un periodo de validación.
--
-- Decisiones:
--   · El bloque de llaveros se congela al crear la recomendación: cambiar
--     la configuración no altera premios ya generados.
--   · La recompensa no nace del formulario: nace del pago confirmado por
--     Stripe y de la suscripción activa al vencer la validación.
--   · El saldo no se guarda como un número editable: son bloques en
--     `entre_colegas_recomendaciones`. Reservar un pedido los pasa a
--     `reservada`; cancelar los libera; enviar los canjea. Así no hay
--     doble gasto ni carreras.
--   · El historial de movimientos es auditoría, no la fuente del saldo.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Configuración del programa
-- ------------------------------------------------------------

create table if not exists public.entre_colegas_config (
  id                       boolean primary key default true check (id),
  activo                   boolean not null default true,
  llaveros_por_recomendacion int not null default 5
    check (llaveros_por_recomendacion between 1 and 50),
  dias_validacion          int not null default 30
    check (dias_validacion between 0 and 365),
  coste_unitario           numeric(8,2) not null default 2.00
    check (coste_unitario >= 0),
  actualizado_en           timestamptz not null default now(),
  actualizado_por          uuid
);

insert into public.entre_colegas_config (id)
values (true)
on conflict (id) do nothing;

alter table public.entre_colegas_config enable row level security;

drop policy if exists "solo el admin ve la configuracion" on public.entre_colegas_config;
create policy "solo el admin ve la configuracion" on public.entre_colegas_config
  for select to authenticated using (public.soy_admin());

-- ------------------------------------------------------------
-- 2. Código permanente por establecimiento
-- ------------------------------------------------------------

alter table public.barberias
  add column if not exists codigo_recomendacion text;

create or replace function public.entre_colegas_codigo_nuevo()
returns text language plpgsql volatile
set search_path = public, pg_temp as $$
declare
  v_codigo text;
  i int;
begin
  for i in 1..30 loop
    select string_agg(
             substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789',
                   1 + floor(random() * 32)::int, 1),
             '' order by g)
      into v_codigo
      from generate_series(1, 6) g;

    if not exists (
      select 1 from public.barberias
       where upper(codigo_recomendacion) = v_codigo
    ) then
      return v_codigo;
    end if;
  end loop;
  raise exception 'sin_codigo_disponible';
end;
$$;

revoke all on function public.entre_colegas_codigo_nuevo() from public;

-- Los locales que ya existían reciben su código una sola vez.
do $$
declare
  r record;
begin
  for r in select id from public.barberias where codigo_recomendacion is null loop
    update public.barberias
       set codigo_recomendacion = public.entre_colegas_codigo_nuevo()
     where id = r.id;
  end loop;
end $$;

create unique index if not exists barberias_codigo_recomendacion_idx
  on public.barberias (codigo_recomendacion)
  where codigo_recomendacion is not null;

create or replace function public.entre_colegas_asignar_codigo()
returns trigger language plpgsql
set search_path = public, pg_temp as $$
begin
  if new.codigo_recomendacion is null or length(trim(new.codigo_recomendacion)) = 0 then
    new.codigo_recomendacion := public.entre_colegas_codigo_nuevo();
  else
    new.codigo_recomendacion := upper(trim(new.codigo_recomendacion));
  end if;
  return new;
end;
$$;

drop trigger if exists entre_colegas_codigo on public.barberias;
create trigger entre_colegas_codigo
  before insert on public.barberias
  for each row execute function public.entre_colegas_asignar_codigo();

-- ------------------------------------------------------------
-- 3. Recomendaciones y bloques de recompensa
-- ------------------------------------------------------------

create table if not exists public.entre_colegas_recomendaciones (
  id                uuid primary key default gen_random_uuid(),
  recomendador_id   uuid not null references public.barberias (id) on delete cascade,
  recomendado_id    uuid references public.barberias (id) on delete set null,
  recomendado_nombre text not null default '',
  codigo            text not null default '',
  origen            text not null default 'recomendacion'
    check (origen in ('recomendacion', 'ajuste')),
  estado            text not null default 'pendiente'
    check (estado in ('pendiente', 'pago_confirmado', 'en_validacion',
                      'disponible', 'reservada', 'canjeada', 'invalidada')),
  llaveros          int not null default 5 check (llaveros > 0),
  dias_validacion   int not null default 30 check (dias_validacion >= 0),
  creada_en         timestamptz not null default now(),
  pago_confirmado_en timestamptz,
  disponible_en     timestamptz,
  reservada_en      timestamptz,
  canjeada_en       timestamptz,
  invalidada_en     timestamptz,
  motivo            text not null default '',
  pedido_id         uuid references public.pedidos_llavero (id) on delete set null,
  revisar            boolean not null default false,
  revisar_motivo     text not null default '',
  constraint entre_colegas_no_auto check (recomendador_id <> recomendado_id)
);

create unique index if not exists entre_colegas_un_recomendado_idx
  on public.entre_colegas_recomendaciones (recomendado_id)
  where recomendado_id is not null;

create index if not exists entre_colegas_recomendador_idx
  on public.entre_colegas_recomendaciones (recomendador_id, estado, creada_en desc);

create index if not exists entre_colegas_pedido_idx
  on public.entre_colegas_recomendaciones (pedido_id)
  where pedido_id is not null;

alter table public.entre_colegas_recomendaciones enable row level security;

drop policy if exists "su recomendador las ve" on public.entre_colegas_recomendaciones;
create policy "su recomendador las ve" on public.entre_colegas_recomendaciones
  for select to authenticated
  using (recomendador_id = public.mi_barberia() or public.soy_admin());

-- No hay políticas de escritura: solo escriben las funciones definer.

-- ------------------------------------------------------------
-- 4. Historial de movimientos (auditoría)
-- ------------------------------------------------------------

create table if not exists public.entre_colegas_movimientos (
  id              bigserial primary key,
  barberia_id     uuid not null references public.barberias (id) on delete cascade,
  recomendacion_id uuid references public.entre_colegas_recomendaciones (id) on delete set null,
  pedido_id       uuid references public.pedidos_llavero (id) on delete set null,
  tipo            text not null
    check (tipo in ('pendiente', 'pago_confirmado', 'en_validacion', 'disponible',
                    'reservada', 'liberada', 'canjeada', 'invalidada', 'ajuste')),
  cantidad        int not null default 0,
  nota            text not null default '',
  actor           uuid,
  creado_en       timestamptz not null default now()
);

create index if not exists entre_colegas_movimientos_barberia_idx
  on public.entre_colegas_movimientos (barberia_id, creado_en desc);

alter table public.entre_colegas_movimientos enable row level security;

drop policy if exists "sus movimientos" on public.entre_colegas_movimientos;
create policy "sus movimientos" on public.entre_colegas_movimientos
  for select to authenticated
  using (barberia_id = public.mi_barberia() or public.soy_admin());

-- ------------------------------------------------------------
-- 5. Pedidos: recompensa y material pagado en el mismo pedido
-- ------------------------------------------------------------

alter table public.pedidos_llavero
  add column if not exists llaveros_recompensa int not null default 0
    check (llaveros_recompensa >= 0);

alter table public.pedidos_llavero
  add column if not exists llaveros_pagados int not null default 0
    check (llaveros_pagados >= 0);

alter table public.pedidos_llavero
  add column if not exists importe_material numeric(8,2) not null default 0
    check (importe_material >= 0);

alter table public.pedidos_llavero
  add column if not exists entre_colegas boolean not null default false;

-- Un pedido hecho desde el navegador no puede traer llaveros de recompensa:
-- eso solo lo hace `entre_colegas_solicitar()`, que reserva los bloques.
drop policy if exists "su local los pide" on public.pedidos_llavero;
create policy "su local los pide" on public.pedidos_llavero
  for insert to authenticated
  with check (
    barberia_id = public.mi_barberia()
    and cantidad >= 5
    and llaveros_recompensa = 0
    and not entre_colegas
  );

-- ------------------------------------------------------------
-- 6. Maduración: de «en validación» a «disponible»
-- ------------------------------------------------------------

create or replace function public.entre_colegas_madurar()
returns int language plpgsql security definer
set search_path = public, pg_temp as $$
declare
  r record;
  v_activa boolean;
  v_n int := 0;
begin
  for r in
    select * from public.entre_colegas_recomendaciones
     where estado = 'en_validacion'
       and disponible_en is not null
       and disponible_en <= now()
     order by disponible_en
     for update skip locked
  loop
    select coalesce(s.estado = 'activa' and b.estado_cobro = 'al_dia', false)
      into v_activa
      from public.barberias b
      left join public.suscripciones s on s.barberia_id = b.id
     where b.id = r.recomendado_id;

    if v_activa then
      update public.entre_colegas_recomendaciones
         set estado = 'disponible',
             revisar = false,
             revisar_motivo = ''
       where id = r.id;

      insert into public.entre_colegas_movimientos
        (barberia_id, recomendacion_id, tipo, cantidad, nota)
      values
        (r.recomendador_id, r.id, 'disponible', r.llaveros, 'Validación superada');

      v_n := v_n + 1;
    else
      update public.entre_colegas_recomendaciones
         set revisar = true,
             revisar_motivo = 'La suscripción del negocio invitado no está activa al vencer la validación.'
       where id = r.id;
    end if;
  end loop;

  return v_n;
end;
$$;

revoke all on function public.entre_colegas_madurar() from public, anon, authenticated;
grant execute on function public.entre_colegas_madurar() to service_role;

-- ------------------------------------------------------------
-- 7. Pago confirmado, suscripción y reembolso (servicio)
-- ------------------------------------------------------------

create or replace function public.entre_colegas_pago_confirmado(p_barberia uuid)
returns int language plpgsql security definer
set search_path = public, pg_temp as $$
declare
  r record;
  v_n int := 0;
begin
  for r in
    select * from public.entre_colegas_recomendaciones
     where recomendado_id = p_barberia
       and estado = 'pendiente'
     for update
  loop
    update public.entre_colegas_recomendaciones
       set estado = 'en_validacion',
           pago_confirmado_en = now(),
           disponible_en = now() + make_interval(days => r.dias_validacion)
     where id = r.id;

    insert into public.entre_colegas_movimientos
      (barberia_id, recomendacion_id, tipo, cantidad, nota)
    values
      (r.recomendador_id, r.id, 'pago_confirmado', 0,
       'Primer pago confirmado; empieza la validación');

    v_n := v_n + 1;
  end loop;

  perform public.entre_colegas_madurar();
  return v_n;
end;
$$;

revoke all on function public.entre_colegas_pago_confirmado(uuid) from public, anon, authenticated;
grant execute on function public.entre_colegas_pago_confirmado(uuid) to service_role;

create or replace function public.entre_colegas_suscripcion(p_barberia uuid, p_estado text)
returns void language plpgsql security definer
set search_path = public, pg_temp as $$
declare
  r record;
begin
  if p_estado in ('canceled', 'unpaid', 'incomplete_expired') then
    for r in
      select * from public.entre_colegas_recomendaciones
       where recomendado_id = p_barberia
         and estado in ('pago_confirmado', 'en_validacion')
       for update
    loop
      update public.entre_colegas_recomendaciones
         set estado = 'invalidada',
             invalidada_en = now(),
             motivo = 'La suscripción del negocio invitado no siguió activa.',
             revisar = false,
             revisar_motivo = ''
       where id = r.id;

      insert into public.entre_colegas_movimientos
        (barberia_id, recomendacion_id, tipo, cantidad, nota)
      values
        (r.recomendador_id, r.id, 'invalidada', 0,
         'Suscripción cancelada antes de validarse');
    end loop;

    update public.entre_colegas_recomendaciones
       set revisar = true,
           revisar_motivo = 'La suscripción del negocio invitado se canceló después de generar la recompensa.'
     where recomendado_id = p_barberia
       and estado in ('disponible', 'reservada');
  elsif p_estado = 'past_due' then
    update public.entre_colegas_recomendaciones
       set revisar = true,
           revisar_motivo = 'El pago de la suscripción del negocio invitado ha fallado.'
     where recomendado_id = p_barberia
       and estado = 'en_validacion';
  elsif p_estado in ('active', 'trialing') then
    update public.entre_colegas_recomendaciones
       set revisar = false,
           revisar_motivo = ''
     where recomendado_id = p_barberia
       and revisar
       and estado = 'en_validacion';
  end if;
end;
$$;

revoke all on function public.entre_colegas_suscripcion(uuid, text) from public, anon, authenticated;
grant execute on function public.entre_colegas_suscripcion(uuid, text) to service_role;

create or replace function public.entre_colegas_reembolso(p_barberia uuid)
returns void language plpgsql security definer
set search_path = public, pg_temp as $$
declare
  r record;
begin
  for r in
    select * from public.entre_colegas_recomendaciones
     where recomendado_id = p_barberia
       and estado in ('pago_confirmado', 'en_validacion')
     for update
  loop
    update public.entre_colegas_recomendaciones
       set estado = 'invalidada',
           invalidada_en = now(),
           motivo = 'El pago del negocio invitado fue reembolsado.',
           revisar = false,
           revisar_motivo = ''
     where id = r.id;

    insert into public.entre_colegas_movimientos
      (barberia_id, recomendacion_id, tipo, cantidad, nota)
    values
      (r.recomendador_id, r.id, 'invalidada', 0, 'Pago reembolsado');
  end loop;

  update public.entre_colegas_recomendaciones
     set revisar = true,
         revisar_motivo = 'Se reembolsó el pago del negocio invitado; revisa la recompensa.'
   where recomendado_id = p_barberia
     and estado in ('disponible', 'reservada');
end;
$$;

revoke all on function public.entre_colegas_reembolso(uuid) from public, anon, authenticated;
grant execute on function public.entre_colegas_reembolso(uuid) to service_role;

-- ------------------------------------------------------------
-- 8. Panel del propietario
-- ------------------------------------------------------------

create or replace function public.entre_colegas_panel()
returns json language plpgsql security definer
set search_path = public, pg_temp as $$
declare
  v_local uuid := public.mi_barberia();
  v_cfg public.entre_colegas_config%rowtype;
  v_codigo text;
begin
  if v_local is null then return null; end if;
  if not public.es_dueno() then raise exception 'solo_dueno'; end if;

  select * into v_cfg from public.entre_colegas_config where id;
  if not found then raise exception 'programa_no_configurado'; end if;

  select codigo_recomendacion into v_codigo from public.barberias where id = v_local;
  if v_codigo is null then
    v_codigo := public.entre_colegas_codigo_nuevo();
    update public.barberias set codigo_recomendacion = v_codigo where id = v_local;
  end if;

  perform public.entre_colegas_madurar();

  return (
    select json_build_object(
      'activo', v_cfg.activo,
      'codigo', v_codigo,
      'llaveros_por_recomendacion', v_cfg.llaveros_por_recomendacion,
      'dias_validacion', v_cfg.dias_validacion,
      'resumen', json_build_object(
        'incorporados', count(*) filter (
          where r.pago_confirmado_en is not null and r.estado <> 'invalidada'),
        'pendientes', count(*) filter (where r.estado = 'pendiente'),
        'en_validacion', count(*) filter (
          where r.estado in ('pago_confirmado', 'en_validacion')),
        'ganados', coalesce(sum(r.llaveros) filter (
          where r.estado in ('disponible', 'reservada', 'canjeada')), 0),
        'disponibles', coalesce(sum(r.llaveros) filter (
          where r.estado = 'disponible'), 0),
        'reservados', coalesce(sum(r.llaveros) filter (
          where r.estado = 'reservada'), 0),
        'canjeados', coalesce(sum(r.llaveros) filter (
          where r.estado = 'canjeada'), 0),
        'invalidados', count(*) filter (where r.estado = 'invalidada')
      ),
      'recomendaciones', coalesce((
        select json_agg(json_build_object(
          'id', x.id,
          'nombre', x.recomendado_nombre,
          'estado', x.estado,
          'origen', x.origen,
          'llaveros', x.llaveros,
          'creada_en', x.creada_en,
          'disponible_en', x.disponible_en,
          'canjeada_en', x.canjeada_en,
          'motivo', case when x.estado = 'invalidada' then x.motivo else '' end
        ) order by x.creada_en desc)
        from (
          select * from public.entre_colegas_recomendaciones
           where recomendador_id = v_local
           order by creada_en desc
           limit 100
        ) x
      ), '[]'::json),
      'pedidos', coalesce((
        select json_agg(json_build_object(
          'id', p.id,
          'cantidad', p.cantidad,
          'llaveros_recompensa', p.llaveros_recompensa,
          'llaveros_pagados', p.llaveros_pagados,
          'importe_material', p.importe_material,
          'estado', p.estado,
          'creado_en', p.creado_en
        ) order by p.creado_en desc)
        from (
          select * from public.pedidos_llavero
           where barberia_id = v_local and entre_colegas
           order by creado_en desc
           limit 20
        ) p
      ), '[]'::json)
    )
    from public.entre_colegas_recomendaciones r
    where r.recomendador_id = v_local
  );
end;
$$;

revoke all on function public.entre_colegas_panel() from public, anon;
grant execute on function public.entre_colegas_panel() to authenticated;

-- ------------------------------------------------------------
-- 9. Solicitar los llaveros acumulados
-- ------------------------------------------------------------

create or replace function public.entre_colegas_solicitar(
  p_recompensa int default 0,
  p_pagados    int default 0
) returns json language plpgsql security definer
set search_path = public, pg_temp as $$
declare
  v_local    uuid := public.mi_barberia();
  v_cfg      public.entre_colegas_config%rowtype;
  v_recompensa int := greatest(0, coalesce(p_recompensa, 0));
  v_pagados    int := greatest(0, coalesce(p_pagados, 0));
  v_total    int;
  v_restante int;
  v_pedido   uuid := gen_random_uuid();
  v_importe  numeric;
  r          record;
begin
  if v_local is null then raise exception 'sin_local'; end if;
  if not public.es_dueno() then raise exception 'solo_dueno'; end if;

  select * into v_cfg from public.entre_colegas_config where id;
  if not found then raise exception 'programa_no_configurado'; end if;

  v_total := v_recompensa + v_pagados;
  if v_total < 5 then raise exception 'minimo_cinco'; end if;
  if v_total > 200 then raise exception 'demasiados_llaveros'; end if;

  v_importe := v_pagados * public.precio_llavero_extra();

  insert into public.pedidos_llavero
    (id, barberia_id, cantidad, origen, nota,
     llaveros_recompensa, llaveros_pagados, importe_material, entre_colegas)
  values
    (v_pedido, v_local, v_total, 'entre_colegas',
     'Entre colegas: ' || v_recompensa || ' de recompensa + ' ||
     v_pagados || ' de pago',
     v_recompensa, v_pagados, v_importe, true);

  v_restante := v_recompensa;

  if v_restante > 0 then
    for r in
      select * from public.entre_colegas_recomendaciones
       where recomendador_id = v_local
         and estado = 'disponible'
       order by disponible_en nulls last, creada_en
       for update skip locked
    loop
      exit when v_restante <= 0;

      if r.llaveros > v_restante then
        raise exception 'recompensa_no_divisible';
      end if;

      update public.entre_colegas_recomendaciones
         set estado = 'reservada',
             pedido_id = v_pedido,
             reservada_en = now()
       where id = r.id;

      insert into public.entre_colegas_movimientos
        (barberia_id, recomendacion_id, pedido_id, tipo, cantidad, nota)
      values
        (v_local, r.id, v_pedido, 'reservada', -r.llaveros,
         'Reservado para un pedido de llaveros');

      v_restante := v_restante - r.llaveros;
    end loop;

    if v_restante > 0 then
      raise exception 'recompensa_insuficiente';
    end if;
  end if;

  insert into public.entre_colegas_movimientos
    (barberia_id, pedido_id, tipo, cantidad, nota)
  values
    (v_local, v_pedido, 'reservada', 0,
     'Pedido creado: ' || v_recompensa || ' de recompensa, ' ||
     v_pagados || ' de pago');

  return json_build_object(
    'pedido_id', v_pedido,
    'cantidad', v_total,
    'recompensa', v_recompensa,
    'pagados', v_pagados,
    'importe_material', v_importe
  );
end;
$$;

revoke all on function public.entre_colegas_solicitar(int, int) from public, anon;
grant execute on function public.entre_colegas_solicitar(int, int) to authenticated;

-- ------------------------------------------------------------
-- 10. Pedidos: liberar al cancelar, canjear al confirmar
-- ------------------------------------------------------------

create or replace function public.mover_pedido(p_id uuid, p_estado text)
returns boolean language plpgsql security definer
set search_path = public, pg_temp as $$
declare
  v_pedido public.pedidos_llavero%rowtype;
  r record;
begin
  if not public.soy_admin() then raise exception 'solo_admin'; end if;
  if p_estado not in ('enviado', 'entregado', 'cancelado') then
    raise exception 'estado_invalido';
  end if;

  select * into v_pedido from public.pedidos_llavero where id = p_id for update;
  if not found then raise exception 'pedido_no_encontrado'; end if;
  if v_pedido.estado = p_estado then return true; end if;

  if p_estado = 'cancelado' then
    -- Si aún no se había preparado, los bloques vuelven al saldo.
    if v_pedido.estado not in ('enviado', 'entregado') then
      for r in
        update public.entre_colegas_recomendaciones
           set estado = 'disponible',
               pedido_id = null,
               reservada_en = null
         where pedido_id = p_id and estado = 'reservada'
        returning *
      loop
        insert into public.entre_colegas_movimientos
          (barberia_id, recomendacion_id, pedido_id, tipo, cantidad, nota)
        values
          (r.recomendador_id, r.id, p_id, 'liberada', r.llaveros,
           'Pedido cancelado; la recompensa vuelve al saldo');
      end loop;
    end if;
  elsif p_estado in ('enviado', 'entregado') then
    if v_pedido.estado = 'cancelado' then raise exception 'pedido_cancelado'; end if;

    for r in
      update public.entre_colegas_recomendaciones
         set estado = 'canjeada',
             canjeada_en = coalesce(canjeada_en, now())
       where pedido_id = p_id and estado = 'reservada'
      returning *
    loop
      insert into public.entre_colegas_movimientos
        (barberia_id, recomendacion_id, pedido_id, tipo, cantidad, nota)
      values
        (r.recomendador_id, r.id, p_id, 'canjeada', 0,
         'Pedido confirmado y preparado');
    end loop;
  end if;

  update public.pedidos_llavero set
    estado = p_estado,
    enviado_en = case when p_estado = 'enviado' then coalesce(enviado_en, now()) else enviado_en end,
    entregado_en = case when p_estado = 'entregado' then now() else entregado_en end
  where id = p_id;

  return true;
end;
$$;

revoke all on function public.mover_pedido(uuid, text) from public, anon;
grant execute on function public.mover_pedido(uuid, text) to authenticated;

-- ------------------------------------------------------------
-- 11. Administración
-- ------------------------------------------------------------

create or replace function public.entre_colegas_admin()
returns json language plpgsql security definer
set search_path = public, pg_temp as $$
declare
  v_cfg public.entre_colegas_config%rowtype;
  v_metricas jsonb;
begin
  if not public.soy_admin() then raise exception 'solo_admin'; end if;

  select * into v_cfg from public.entre_colegas_config where id;
  perform public.entre_colegas_madurar();

  select jsonb_build_object(
    'total', count(*) filter (where r.origen = 'recomendacion'),
    'pendientes', count(*) filter (where r.origen = 'recomendacion' and r.estado = 'pendiente'),
    'convertidas', count(*) filter (
      where r.origen = 'recomendacion' and r.pago_confirmado_en is not null
        and r.estado <> 'invalidada'),
    'en_validacion', count(*) filter (
      where r.estado in ('pago_confirmado', 'en_validacion')),
    'disponibles', count(*) filter (where r.estado = 'disponible'),
    'reservadas', count(*) filter (where r.estado = 'reservada'),
    'canjeadas', count(*) filter (where r.estado = 'canjeada'),
    'invalidadas', count(*) filter (where r.estado = 'invalidada'),
    'recomendadores', count(distinct r.recomendador_id) filter (where r.origen = 'recomendacion'),
    'incidencias', count(*) filter (where r.revisar),
    'llaveros_generados', coalesce(sum(r.llaveros) filter (
      where r.pago_confirmado_en is not null and r.estado <> 'invalidada'), 0),
    'llaveros_disponibles', coalesce(sum(r.llaveros) filter (
      where r.estado = 'disponible'), 0),
    'llaveros_reservados', coalesce(sum(r.llaveros) filter (
      where r.estado = 'reservada'), 0),
    'llaveros_canjeados', coalesce(sum(r.llaveros) filter (
      where r.estado = 'canjeada'), 0)
  )
  into v_metricas
  from public.entre_colegas_recomendaciones r;

  return json_build_object(
    'config', json_build_object(
      'activo', v_cfg.activo,
      'llaveros_por_recomendacion', v_cfg.llaveros_por_recomendacion,
      'dias_validacion', v_cfg.dias_validacion,
      'coste_unitario', v_cfg.coste_unitario,
      'actualizado_en', v_cfg.actualizado_en
    ),
    'metricas', v_metricas || jsonb_build_object(
      'locales_activos', (select count(*) from public.barberias where activo),
      'recomendados_activos', (
        select count(distinct r.recomendado_id)
          from public.entre_colegas_recomendaciones r
          join public.suscripciones s on s.barberia_id = r.recomendado_id
         where s.estado = 'activa'
           and r.pago_confirmado_en is not null
           and r.estado <> 'invalidada'
      ),
      'mrr_recomendados', (
        select count(distinct r.recomendado_id) * public.cuota_mensual()
          from public.entre_colegas_recomendaciones r
          join public.suscripciones s on s.barberia_id = r.recomendado_id
         where s.estado = 'activa'
           and r.pago_confirmado_en is not null
           and r.estado <> 'invalidada'
      ),
      'llaveros_entregados', (
        select coalesce(sum(p.llaveros_recompensa), 0)
          from public.pedidos_llavero p
         where p.entre_colegas and p.estado = 'entregado'
      ),
      'llaveros_pendientes', (
        select coalesce(sum(p.llaveros_recompensa), 0)
          from public.pedidos_llavero p
         where p.entre_colegas and p.estado in ('pedido', 'enviado')
      ),
      'coste_estimado', (
        select coalesce(sum(r.llaveros), 0) * v_cfg.coste_unitario
          from public.entre_colegas_recomendaciones r
         where r.pago_confirmado_en is not null
           and r.estado <> 'invalidada'
      )
    ),
    'recomendaciones', coalesce((
      select json_agg(json_build_object(
        'id', r.id,
        'recomendador_id', r.recomendador_id,
        'recomendador', br.nombre,
        'recomendado', coalesce(nullif(r.recomendado_nombre, ''), 'Ajuste manual'),
        'codigo', r.codigo,
        'origen', r.origen,
        'estado', r.estado,
        'llaveros', r.llaveros,
        'creada_en', r.creada_en,
        'pago_confirmado_en', r.pago_confirmado_en,
        'disponible_en', r.disponible_en,
        'canjeada_en', r.canjeada_en,
        'invalidada_en', r.invalidada_en,
        'motivo', r.motivo,
        'revisar', r.revisar,
        'revisar_motivo', r.revisar_motivo,
        'pedido_id', r.pedido_id
      ) order by r.creada_en desc)
      from (
        select * from public.entre_colegas_recomendaciones
         order by creada_en desc limit 300
      ) r
      join public.barberias br on br.id = r.recomendador_id
    ), '[]'::json),
    'pedidos', coalesce((
      select json_agg(json_build_object(
        'id', p.id,
        'barberia', b.nombre,
        'cantidad', p.cantidad,
        'recompensa', p.llaveros_recompensa,
        'pagados', p.llaveros_pagados,
        'importe', p.importe_material,
        'estado', p.estado,
        'creado_en', p.creado_en,
        'enviado_en', p.enviado_en,
        'entregado_en', p.entregado_en
      ) order by p.creado_en desc)
      from (
        select * from public.pedidos_llavero
         where entre_colegas or llaveros_recompensa > 0
         order by creado_en desc limit 150
      ) p
      join public.barberias b on b.id = p.barberia_id
    ), '[]'::json),
    'movimientos', coalesce((
      select json_agg(json_build_object(
        'id', m.id,
        'barberia', b.nombre,
        'tipo', m.tipo,
        'cantidad', m.cantidad,
        'nota', m.nota,
        'creado_en', m.creado_en
      ) order by m.creado_en desc)
      from (
        select * from public.entre_colegas_movimientos
         order by creado_en desc limit 150
      ) m
      join public.barberias b on b.id = m.barberia_id
    ), '[]'::json)
  );
end;
$$;

revoke all on function public.entre_colegas_admin() from public, anon;
grant execute on function public.entre_colegas_admin() to authenticated;

create or replace function public.entre_colegas_guardar_config(
  p_activo boolean,
  p_llaveros int,
  p_dias int,
  p_coste numeric
) returns json language plpgsql security definer
set search_path = public, pg_temp as $$
declare
  v_antes public.entre_colegas_config%rowtype;
begin
  if not public.soy_admin() then raise exception 'solo_admin'; end if;
  if p_llaveros not between 1 and 50 then raise exception 'llaveros_invalidos'; end if;
  if p_dias not between 0 and 365 then raise exception 'dias_invalidos'; end if;
  if p_coste is null or p_coste < 0 then raise exception 'coste_invalido'; end if;

  select * into v_antes from public.entre_colegas_config where id for update;

  update public.entre_colegas_config
     set activo = coalesce(p_activo, activo),
         llaveros_por_recomendacion = p_llaveros,
         dias_validacion = p_dias,
         coste_unitario = p_coste,
         actualizado_en = now(),
         actualizado_por = auth.uid()
   where id;

  insert into public.admin_auditoria (actor, accion, objetivo, detalle)
  values (
    auth.uid(), 'entre_colegas_config', 'global',
    jsonb_build_object(
      'antes', jsonb_build_object(
        'activo', v_antes.activo,
        'llaveros', v_antes.llaveros_por_recomendacion,
        'dias', v_antes.dias_validacion,
        'coste', v_antes.coste_unitario
      ),
      'despues', jsonb_build_object(
        'activo', p_activo,
        'llaveros', p_llaveros,
        'dias', p_dias,
        'coste', p_coste
      )
    )
  );

  return json_build_object('ok', true);
end;
$$;

revoke all on function public.entre_colegas_guardar_config(boolean, int, int, numeric)
  from public, anon;
grant execute on function public.entre_colegas_guardar_config(boolean, int, int, numeric)
  to authenticated;

create or replace function public.entre_colegas_invalidar(
  p_recomendacion uuid,
  p_motivo text
) returns boolean language plpgsql security definer
set search_path = public, pg_temp as $$
declare
  v_r public.entre_colegas_recomendaciones%rowtype;
  v_cantidad int := 0;
begin
  if not public.soy_admin() then raise exception 'solo_admin'; end if;
  if length(trim(coalesce(p_motivo, ''))) < 4 then raise exception 'motivo_requerido'; end if;

  select * into v_r from public.entre_colegas_recomendaciones
   where id = p_recomendacion for update;
  if not found then raise exception 'recomendacion_no_encontrada'; end if;
  if v_r.estado in ('reservada', 'canjeada') then
    raise exception 'pedido_en_curso';
  end if;
  if v_r.estado = 'invalidada' then return true; end if;

  if v_r.estado = 'disponible' then v_cantidad := -v_r.llaveros; end if;

  update public.entre_colegas_recomendaciones
     set estado = 'invalidada',
         invalidada_en = now(),
         motivo = left(trim(p_motivo), 500),
         revisar = false,
         revisar_motivo = ''
   where id = p_recomendacion;

  insert into public.entre_colegas_movimientos
    (barberia_id, recomendacion_id, tipo, cantidad, nota, actor)
  values
    (v_r.recomendador_id, v_r.id, 'invalidada', v_cantidad,
     left(trim(p_motivo), 500), auth.uid());

  insert into public.admin_auditoria (actor, accion, objetivo, detalle)
  values (
    auth.uid(), 'entre_colegas_invalidar', p_recomendacion::text,
    jsonb_build_object('estado_antes', v_r.estado, 'motivo', p_motivo)
  );

  return true;
end;
$$;


create or replace function public.entre_colegas_aprobar(p_recomendacion uuid)
returns boolean language plpgsql security definer
set search_path = public, pg_temp as $$
declare
  v_r public.entre_colegas_recomendaciones%rowtype;
begin
  if not public.soy_admin() then raise exception 'solo_admin'; end if;

  select * into v_r from public.entre_colegas_recomendaciones
   where id = p_recomendacion for update;
  if not found then raise exception 'recomendacion_no_encontrada'; end if;

  if v_r.estado in ('pago_confirmado', 'en_validacion') then
    update public.entre_colegas_recomendaciones
       set estado = 'disponible',
           disponible_en = coalesce(disponible_en, now()),
           revisar = false,
           revisar_motivo = ''
     where id = p_recomendacion;

    insert into public.entre_colegas_movimientos
      (barberia_id, recomendacion_id, tipo, cantidad, nota, actor)
    values
      (v_r.recomendador_id, v_r.id, 'disponible', v_r.llaveros,
       'Aprobada manualmente tras revisión', auth.uid());
  elsif v_r.estado in ('disponible', 'reservada') then
    update public.entre_colegas_recomendaciones
       set revisar = false,
           revisar_motivo = ''
     where id = p_recomendacion;
  else
    raise exception 'estado_no_aprobable';
  end if;

  insert into public.admin_auditoria (actor, accion, objetivo, detalle)
  values (
    auth.uid(), 'entre_colegas_aprobar', p_recomendacion::text,
    jsonb_build_object('estado', v_r.estado, 'llaveros', v_r.llaveros)
  );

  return true;
end;
$$;

revoke all on function public.entre_colegas_aprobar(uuid) from public, anon;
grant execute on function public.entre_colegas_aprobar(uuid) to authenticated;

revoke all on function public.entre_colegas_invalidar(uuid, text) from public, anon;
grant execute on function public.entre_colegas_invalidar(uuid, text) to authenticated;

create or replace function public.entre_colegas_ajuste(
  p_barberia uuid,
  p_llaveros int,
  p_motivo text
) returns uuid language plpgsql security definer
set search_path = public, pg_temp as $$
declare
  v_id uuid;
begin
  if not public.soy_admin() then raise exception 'solo_admin'; end if;
  if p_llaveros is null or p_llaveros <= 0 or p_llaveros > 200 then
    raise exception 'llaveros_invalidos';
  end if;
  if length(trim(coalesce(p_motivo, ''))) < 4 then raise exception 'motivo_requerido'; end if;
  if not exists (select 1 from public.barberias where id = p_barberia) then
    raise exception 'local_no_encontrado';
  end if;

  insert into public.entre_colegas_recomendaciones
    (recomendador_id, recomendado_id, recomendado_nombre, codigo, origen, estado,
     llaveros, dias_validacion, disponible_en, motivo)
  values
    (p_barberia, null, 'Ajuste manual', '', 'ajuste', 'disponible',
     p_llaveros, 0, now(), left(trim(p_motivo), 500))
  returning id into v_id;

  insert into public.entre_colegas_movimientos
    (barberia_id, recomendacion_id, tipo, cantidad, nota, actor)
  values
    (p_barberia, v_id, 'ajuste', p_llaveros, left(trim(p_motivo), 500), auth.uid());

  insert into public.admin_auditoria (actor, accion, objetivo, detalle)
  values (
    auth.uid(), 'entre_colegas_ajuste', p_barberia::text,
    jsonb_build_object('llaveros', p_llaveros, 'motivo', p_motivo)
  );

  return v_id;
end;
$$;

revoke all on function public.entre_colegas_ajuste(uuid, int, text) from public, anon;
grant execute on function public.entre_colegas_ajuste(uuid, int, text) to authenticated;

-- ------------------------------------------------------------
-- 12. El alta captura la invitación
-- ------------------------------------------------------------

drop function if exists public.crear_alta_publica(
  text, text, text, text, public.tipo_negocio, text, text, text, text, text, text, text, int);

create or replace function public.crear_alta_publica(
  p_nombre      text,
  p_slug        text,
  p_email       text,
  p_password    text,
  p_tipo        tipo_negocio default 'barberia',
  p_domicilio   text default '',
  p_correo      text default '',
  p_direccion   text default '',
  p_cp          text default '',
  p_ciudad      text default '',
  p_provincia   text default '',
  p_telefono    text default '',
  p_llaveros    int default 10,
  p_ref         text default null
) returns json language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid      uuid := gen_random_uuid();
  v_barberia uuid;
  v_slug     text;
  v_email    text := lower(trim(p_email));
  v_llaveros int := greatest(10, least(200, coalesce(p_llaveros, 10)));
  v_prefijo  text;
  v_ref      public.barberias%rowtype;
  v_cfg      public.entre_colegas_config%rowtype;
  v_recomendacion uuid;
  v_ref_codigo text;
begin
  perform public.limitar_peticion('alta:ip:' || public.ip_peticion(), 5, 60);
  perform public.limitar_peticion('alta:email:' || v_email, 3, 1440);

  if length(trim(p_nombre)) < 2 then raise exception 'nombre_invalido'; end if;
  if length(trim(p_password)) < 8 then raise exception 'password_corta'; end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[a-z]{2,}$' then raise exception 'email_invalido'; end if;
  if length(trim(p_direccion)) < 5 or length(trim(p_ciudad)) < 2 then
    raise exception 'direccion_incompleta';
  end if;
  if exists (select 1 from auth.users where email = v_email) then
    raise exception 'email_en_uso';
  end if;

  v_slug := lower(regexp_replace(trim(p_slug), '[^a-zA-Z0-9]+', '-', 'g'));
  v_slug := trim(both '-' from v_slug);
  if length(v_slug) < 2 then raise exception 'slug_invalido'; end if;
  if exists (select 1 from barberias where slug = v_slug) then
    v_slug := v_slug || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 4);
  end if;

  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
    is_sso_user, is_anonymous, confirmation_token, recovery_token, email_change,
    email_change_token_new, email_change_token_current, phone_change,
    phone_change_token, reauthentication_token)
  values (
    '00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated',
    v_email, extensions.crypt(p_password, extensions.gen_salt('bf')), now(), now(), now(),
    '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb,
    false, false, '', '', '', '', '', '', '', '');

  insert into auth.identities (id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), v_uid,
          jsonb_build_object('sub', v_uid::text, 'email', v_email),
          'email', v_uid::text, now(), now(), now());

  insert into barberias (
    nombre, slug, color, tipo, domicilio_legal, correo_legal,
    direccion_envio, cp_envio, ciudad_envio, provincia_envio, telefono_contacto)
  values (
    trim(p_nombre), v_slug, '#3E4A35', p_tipo,
    trim(coalesce(p_domicilio, '')), trim(coalesce(p_correo, '')),
    trim(p_direccion), trim(coalesce(p_cp, '')), trim(p_ciudad),
    trim(coalesce(p_provincia, '')), trim(coalesce(p_telefono, '')))
  returning id into v_barberia;

  insert into barberos (id, barberia_id, nombre, rol)
  values (v_uid, v_barberia, trim(p_nombre), 'dueno');

  perform public.sembrar_local(v_barberia, p_tipo);

  insert into horarios (barberia_id, dia_semana, abre, cierra)
  select v_barberia, d, '10:00', '20:00' from generate_series(0, 6) as d;

  v_prefijo := upper(substr(regexp_replace(v_slug, '[^a-z0-9]', '', 'g'), 1, 3));

  insert into llaveros (barberia_id, token, codigo_corto, lote, estado)
  select v_barberia,
         substr(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 1, 12),
         v_prefijo || '-' || lpad(g::text, 3, '0'),
         'alta',
         'sin_asignar'
    from generate_series(1, v_llaveros) g;

  update barberias
     set estado_cobro = 'pendiente',
         proximo_pago = current_date - 1
   where id = v_barberia;

  -- Atribución de la invitación. Un código inválido no bloquea el alta:
  -- simplemente no hay recomendación.
  v_ref_codigo := upper(trim(coalesce(p_ref, '')));
  if v_ref_codigo <> '' then
    select * into v_ref from public.barberias
     where upper(codigo_recomendacion) = v_ref_codigo
       and activo
     limit 1;

    select * into v_cfg from public.entre_colegas_config where id;

    if v_ref.id is not null
       and v_cfg.activo
       and v_ref.id <> v_barberia
       -- No se permite recomendar el mismo negocio con otro correo/teléfono.
       and (
         coalesce(regexp_replace(v_ref.telefono_contacto, '\D', '', 'g'), '') = ''
         or regexp_replace(v_ref.telefono_contacto, '\D', '', 'g')
            <> regexp_replace(coalesce(p_telefono, ''), '\D', '', 'g')
       )
       and (
         coalesce(lower(v_ref.correo_legal), '') = ''
         or lower(v_ref.correo_legal) <> v_email
       )
       and not exists (
         select 1 from public.entre_colegas_recomendaciones
          where recomendado_id = v_barberia
       )
    then
      insert into public.entre_colegas_recomendaciones
        (recomendador_id, recomendado_id, recomendado_nombre, codigo, origen,
         estado, llaveros, dias_validacion)
      values
        (v_ref.id, v_barberia, trim(p_nombre), v_ref_codigo, 'recomendacion',
         'pendiente', v_cfg.llaveros_por_recomendacion, v_cfg.dias_validacion)
      returning id into v_recomendacion;
    end if;
  end if;

  return json_build_object(
    'barberia_id', v_barberia,
    'slug', v_slug,
    'email', v_email,
    'llaveros', v_llaveros,
    'recomendacion', v_recomendacion is not null
  );
end;
$$;

revoke all on function public.crear_alta_publica(
  text, text, text, text, public.tipo_negocio, text, text, text, text, text, text, text, int, text)
  from public;
grant execute on function public.crear_alta_publica(
  text, text, text, text, public.tipo_negocio, text, text, text, text, text, text, text, int, text)
  to anon, authenticated;

-- ------------------------------------------------------------
-- 13. Barrido diario
-- ------------------------------------------------------------

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if exists (select 1 from cron.job where jobname = 'entre-colegas-madurar') then
      perform cron.unschedule('entre-colegas-madurar');
    end if;
    perform cron.schedule(
      'entre-colegas-madurar',
      '20 6 * * *',
      'select public.entre_colegas_madurar()'
    );
  end if;
exception when others then
  raise notice 'pg_cron no disponible para Entre colegas: %', sqlerrm;
end $$;
