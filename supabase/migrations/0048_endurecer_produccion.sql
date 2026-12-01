-- ============================================================
-- JULEX · endurecimiento para producción · 1 dic 2026
--
-- Cierra los hallazgos P0/P1/P2 de la auditoría:
--   · cobro inicial y locales del admin (P1-01, P1-04)
--   · pedido de llaveros solo tras el pago (P1-03)
--   · reservas fuera de horario y en el pasado (P2-01)
--   · límites de peticiones en alta y reserva (P2-11)
--   · suspensión que permite volver a pagar (P2-09)
--   · datos fiscales y zona horaria (P1-02, P2-08)
--   · auditoría de admin y errores (P2-12, P2-03)
--   · empleados (P2-07)
--
-- No cambia ninguna firma existente salvo las funciones que se
-- reemplazan completas. Se puede aplicar sobre la base actual.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Datos fiscales y zona horaria del local
-- ------------------------------------------------------------

alter table public.barberias
  add column if not exists nif              text not null default '',
  add column if not exists razon_social     text not null default '',
  add column if not exists direccion_fiscal text not null default '',
  add column if not exists cp_fiscal        text not null default '',
  add column if not exists ciudad_fiscal    text not null default '',
  add column if not exists pais_fiscal      text not null default 'ES',
  add column if not exists zona             text not null default 'Europe/Madrid';

-- ------------------------------------------------------------
-- 2. Estado del checkout en la suscripción
-- ------------------------------------------------------------

alter table public.suscripciones
  add column if not exists checkout_session_id text,
  add column if not exists pago_recibido_en    timestamptz,
  add column if not exists pago_estado         text not null default 'sin_pago';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'suscripciones_pago_estado_chk') then
    alter table public.suscripciones
      add constraint suscripciones_pago_estado_chk
      check (pago_estado in ('sin_pago', 'procesando', 'pagado', 'fallido'));
  end if;
end $$;

create unique index if not exists suscripciones_checkout_session_id_idx
  on public.suscripciones (checkout_session_id)
  where checkout_session_id is not null;

-- ------------------------------------------------------------
-- 3. Límites de peticiones (sin servicio externo)
-- ------------------------------------------------------------

create table if not exists public.limites_peticion (
  id        bigserial primary key,
  clave     text not null,
  creado_en timestamptz not null default now()
);
create index if not exists limites_peticion_clave_idx
  on public.limites_peticion (clave, creado_en desc);
alter table public.limites_peticion enable row level security;

create or replace function public.ip_peticion()
returns text language sql stable set search_path = public, pg_temp as $$
  select coalesce(
    nullif(
      split_part(
        coalesce(nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-forwarded-for', ''),
        ',', 1
      ),
      ''
    ),
    'sin_ip'
  );
$$;

create or replace function public.limitar_peticion(
  p_clave    text,
  p_max      int,
  p_minutos  int
) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_headers text := coalesce(current_setting('request.headers', true), '');
  v_n       int;
  v_ventana interval;
begin
  -- Sin cabeceras de PostgREST (tests, SQL directo) no se limita.
  if v_headers = '' or p_clave is null or p_max <= 0 then
    return;
  end if;

  v_ventana := make_interval(mins => greatest(1, p_minutos));

  -- Serializa el contador de esta clave para que dos peticiones
  -- simultáneas no pasen las dos.
  perform pg_advisory_xact_lock(hashtext(p_clave));

  delete from public.limites_peticion
   where clave = p_clave and creado_en < now() - v_ventana;

  select count(*) into v_n
    from public.limites_peticion
   where clave = p_clave and creado_en > now() - v_ventana;

  if v_n >= p_max then
    raise exception 'demasiadas_peticiones'
      using hint = 'Espera unos minutos antes de volver a intentarlo.';
  end if;

  insert into public.limites_peticion (clave) values (p_clave);
end;
$$;

revoke all on function public.limitar_peticion(text, int, int) from public;
grant execute on function public.limitar_peticion(text, int, int) to anon, authenticated;

-- ------------------------------------------------------------
-- 4. Errores de cliente y servidor (monitorización mínima)
-- ------------------------------------------------------------

create table if not exists public.errores (
  id         bigserial primary key,
  origen     text not null default '',
  mensaje    text not null default '',
  contexto   jsonb not null default '{}'::jsonb,
  url        text not null default '',
  user_agent text not null default '',
  creado_en  timestamptz not null default now()
);
create index if not exists errores_creado_en_idx on public.errores (creado_en desc);
alter table public.errores enable row level security;

drop policy if exists "admin lee errores" on public.errores;
create policy "admin lee errores" on public.errores
  for select to authenticated using (public.soy_admin());

create or replace function public.registrar_error(
  p_origen   text,
  p_mensaje  text,
  p_contexto jsonb default '{}'::jsonb,
  p_url      text default '',
  p_ua       text default ''
) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.limitar_peticion('error:' || public.ip_peticion(), 20, 60);

  insert into public.errores (origen, mensaje, contexto, url, user_agent)
  values (
    left(coalesce(p_origen, ''), 40),
    left(coalesce(p_mensaje, ''), 500),
    coalesce(p_contexto, '{}'::jsonb),
    left(coalesce(p_url, ''), 300),
    left(coalesce(p_ua, ''), 300)
  );
end;
$$;

revoke all on function public.registrar_error(text, text, jsonb, text, text) from public;
grant execute on function public.registrar_error(text, text, jsonb, text, text) to anon, authenticated;

-- ------------------------------------------------------------
-- 5. Auditoría de acciones del administrador
-- ------------------------------------------------------------

create table if not exists public.admin_auditoria (
  id        bigserial primary key,
  actor     uuid,
  accion    text not null,
  objetivo  text not null default '',
  detalle   jsonb not null default '{}'::jsonb,
  creado_en timestamptz not null default now()
);
create index if not exists admin_auditoria_creado_en_idx
  on public.admin_auditoria (creado_en desc);
alter table public.admin_auditoria enable row level security;

drop policy if exists "admin lee auditoria" on public.admin_auditoria;
create policy "admin lee auditoria" on public.admin_auditoria
  for select to authenticated using (public.soy_admin());

create or replace function public.auditar_barberia()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is not null and public.soy_admin() and (
    new.estado_cobro      is distinct from old.estado_cobro or
    new.activo            is distinct from old.activo or
    new.proximo_pago      is distinct from old.proximo_pago or
    new.suspension_manual is distinct from old.suspension_manual
  ) then
    insert into public.admin_auditoria (actor, accion, objetivo, detalle)
    values (
      auth.uid(),
      'barberia',
      new.id::text,
      jsonb_build_object(
        'antes', jsonb_build_object(
          'estado_cobro', old.estado_cobro,
          'activo', old.activo,
          'proximo_pago', old.proximo_pago
        ),
        'despues', jsonb_build_object(
          'estado_cobro', new.estado_cobro,
          'activo', new.activo,
          'proximo_pago', new.proximo_pago
        )
      )
    );
  end if;
  return new;
end;
$$;

drop trigger if exists auditar_barberia on public.barberias;
create trigger auditar_barberia
  after update on public.barberias
  for each row execute function public.auditar_barberia();

-- ------------------------------------------------------------
-- 6. Cobro inicial: ningún local nace gratis
-- ------------------------------------------------------------

create or replace function public.fijar_cobro_inicial()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if new.proximo_pago is null then
    new.estado_cobro := 'pendiente';
    new.proximo_pago := current_date - 1;
  end if;
  return new;
end;
$$;

drop trigger if exists fijar_cobro_inicial on public.barberias;
create trigger fijar_cobro_inicial
  before insert on public.barberias
  for each row execute function public.fijar_cobro_inicial();

-- `crear_local` queda fuera del alcance de las cuentas normales.
-- La web ya no lo usa: el alta pasa por `crear_alta_publica`.
revoke execute on function public.crear_local(text, text, text, public.tipo_negocio)
  from authenticated, anon;

-- ------------------------------------------------------------
-- 7. Suspensión: se cierra la escritura, no la puerta a pagar
-- ------------------------------------------------------------

create or replace function public.suspender_efectos(p_local uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform set_config('julex.escritura', 'si', true);

  update public.llaveros
     set suspendido = true
   where barberia_id = p_local and not suspendido;

  -- No se banea la cuenta: el dueño tiene que poder entrar a pagar.
  -- La escritura ya está bloqueada por `exigir_cobro_al_dia` y las
  -- páginas públicas desaparecen porque `barberias.activo = false`.
end;
$$;

create or replace function public.reactivar_efectos(p_local uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform set_config('julex.escritura', 'si', true);

  update public.llaveros
     set suspendido = false
   where barberia_id = p_local and suspendido;

  -- Desbanea cuentas que se bloquearon con la versión anterior.
  update auth.users
     set banned_until = null, updated_at = now()
   where id in (select id from public.barberos where barberia_id = p_local)
     and banned_until is not null;
end;
$$;

-- ------------------------------------------------------------
-- 8. Dueño y empleado
-- ------------------------------------------------------------

create or replace function public.es_dueno()
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.barberos
     where id = auth.uid() and rol = 'dueno'
  );
$$;

revoke all on function public.es_dueno() from public;
grant execute on function public.es_dueno() to authenticated;

-- El dueño es el único que cambia el local, servicios, horarios y sillas.
drop policy if exists "local propio: edición" on public.barberias;
create policy "local propio: edición" on public.barberias
  for update to authenticated
  using (id = public.mi_barberia() and public.es_dueno())
  with check (id = public.mi_barberia() and public.es_dueno());

drop policy if exists "solo su local" on public.servicios;
create policy "servicios: lectura del local" on public.servicios
  for select to authenticated using (barberia_id = public.mi_barberia());
create policy "servicios: solo el dueño" on public.servicios
  for all to authenticated
  using (barberia_id = public.mi_barberia() and public.es_dueno())
  with check (barberia_id = public.mi_barberia() and public.es_dueno());

drop policy if exists "solo su local" on public.horarios;
create policy "horarios: lectura del local" on public.horarios
  for select to authenticated using (barberia_id = public.mi_barberia());
create policy "horarios: solo el dueño" on public.horarios
  for all to authenticated
  using (barberia_id = public.mi_barberia() and public.es_dueno())
  with check (barberia_id = public.mi_barberia() and public.es_dueno());

drop policy if exists "solo su local" on public.sillas;
create policy "sillas: lectura del local" on public.sillas
  for select to authenticated using (barberia_id = public.mi_barberia());
create policy "sillas: solo el dueño" on public.sillas
  for all to authenticated
  using (barberia_id = public.mi_barberia() and public.es_dueno())
  with check (barberia_id = public.mi_barberia() and public.es_dueno());

create or replace function public.invitar_barbero(p_email text, p_nombre text)
returns json language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_local  uuid := public.mi_barberia();
  v_uid    uuid;
  v_email  text := lower(trim(p_email));
  v_pass   text;
begin
  if not public.es_dueno() then raise exception 'solo_dueno'; end if;
  if length(trim(p_nombre)) < 2 then raise exception 'nombre_invalido'; end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[a-z]{2,}$' then raise exception 'email_invalido'; end if;

  select id into v_uid from auth.users where email = v_email;

  if v_uid is not null then
    if exists (select 1 from public.barberos where id = v_uid) then
      raise exception 'ya_tiene_local';
    end if;
  else
    v_uid  := gen_random_uuid();
    v_pass := substr(replace(gen_random_uuid()::text, '-', ''), 1, 12);

    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
      is_sso_user, is_anonymous, confirmation_token, recovery_token, email_change,
      email_change_token_new, email_change_token_current, phone_change,
      phone_change_token, reauthentication_token)
    values (
      '00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated',
      v_email, extensions.crypt(v_pass, extensions.gen_salt('bf')), now(), now(), now(),
      '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb,
      false, false, '', '', '', '', '', '', '', '');

    insert into auth.identities (id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at)
    values (gen_random_uuid(), v_uid,
            jsonb_build_object('sub', v_uid::text, 'email', v_email),
            'email', v_uid::text, now(), now(), now());
  end if;

  insert into public.barberos (id, barberia_id, nombre, rol)
  values (v_uid, v_local, trim(p_nombre), 'barbero');

  return json_build_object(
    'id', v_uid,
    'email', v_email,
    'nombre', trim(p_nombre),
    'password_temporal', v_pass,
    'nueva_cuenta', v_pass is not null
  );
end;
$$;

revoke all on function public.invitar_barbero(text, text) from public;
grant execute on function public.invitar_barbero(text, text) to authenticated;

create or replace function public.quitar_barbero(p_id uuid)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not public.es_dueno() then raise exception 'solo_dueno'; end if;
  if p_id = auth.uid() then raise exception 'no_te_quites_a_ti'; end if;

  delete from public.barberos
   where id = p_id
     and barberia_id = public.mi_barberia()
     and rol = 'barbero';

  return found;
end;
$$;

revoke all on function public.quitar_barbero(uuid) from public;
grant execute on function public.quitar_barbero(uuid) to authenticated;

-- ------------------------------------------------------------
-- 9. Validación de hueco (horario, descanso, pasado)
-- ------------------------------------------------------------

create or replace function public.validar_hueco(
  p_barberia uuid,
  p_inicio   timestamptz,
  p_minutos  int
) returns void language plpgsql stable security definer
set search_path = public, pg_temp as $$
declare
  v_zona  text;
  v_local timestamp;
  v_dia   date;
  v_hora  time;
  v_fin   time;
  v_abre  time;
  v_cierra time;
  v_desde time;
  v_hasta time;
begin
  if p_inicio <= now() + interval '30 minutes' then
    raise exception 'hora_pasada';
  end if;

  select coalesce(zona, 'Europe/Madrid') into v_zona
    from public.barberias where id = p_barberia;
  if v_zona is null then raise exception 'local_no_encontrado'; end if;

  v_local := p_inicio at time zone v_zona;
  v_dia   := v_local::date;
  v_hora  := v_local::time;
  v_fin   := (v_local + make_interval(mins => p_minutos))::time;

  select abre, cierra, descanso_desde, descanso_hasta
    into v_abre, v_cierra, v_desde, v_hasta
    from public.horarios
   where barberia_id = p_barberia
     and dia_semana = extract(dow from v_dia)::int;

  if not found then raise exception 'fuera_de_horario'; end if;
  if v_hora < v_abre or v_fin > v_cierra or v_fin <= v_hora then
    raise exception 'fuera_de_horario';
  end if;
  if v_desde is not null and v_hasta is not null
     and v_hora < v_hasta and v_fin > v_desde then
    raise exception 'en_descanso';
  end if;
end;
$$;

revoke all on function public.validar_hueco(uuid, timestamptz, int) from public;
grant execute on function public.validar_hueco(uuid, timestamptz, int) to authenticated;

-- ------------------------------------------------------------
-- 10. Reserva pública: horario, pasado y límites
-- ------------------------------------------------------------

create or replace function public.solicitar_cita(
  p_slug      text,
  p_servicio  uuid,
  p_inicio    timestamptz,
  p_nombre    text,
  p_telefono  text,
  p_token     text default null,
  p_origen    origen_cita default 'web',
  p_pin       text default null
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

  insert into citas (barberia_id, cliente_id, servicio_id, inicio, estado, origen, silla_id)
  values (v_barberia, v_cliente, v_servicio.id, p_inicio, 'confirmada', p_origen, v_silla)
  returning id into v_cita;

  return v_cita;
end;
$$;

-- ------------------------------------------------------------
-- 11. Mover una cita con las mismas reglas
-- ------------------------------------------------------------

drop function if exists public.mover_cita(text, uuid, timestamptz, text);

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

  insert into citas (barberia_id, cliente_id, servicio_id, inicio, estado, origen, silla_id)
  values (v_cita.barberia_id, v_cliente, v_cita.servicio_id, p_inicio, 'confirmada', p_origen, v_silla)
  returning id into v_nueva;

  return v_nueva;
end;
$$;

-- ------------------------------------------------------------
-- 12. Cita manual del panel: mismo cerrojo que la pública
-- ------------------------------------------------------------

create or replace function public.crear_cita(
  p_cliente  uuid,
  p_servicio uuid,
  p_inicio   timestamptz,
  p_origen   origen_cita default 'manual',
  p_nota     text default '',
  p_silla    uuid default null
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

  insert into citas (barberia_id, cliente_id, servicio_id, inicio, estado, origen, silla_id, nota)
  values (v_local, p_cliente, p_servicio, p_inicio, 'confirmada', p_origen, v_silla, coalesce(p_nota, ''))
  returning id into v_cita;

  return v_cita;
end;
$$;

revoke all on function public.crear_cita(uuid, uuid, timestamptz, public.origen_cita, text, uuid) from public;
grant execute on function public.crear_cita(uuid, uuid, timestamptz, public.origen_cita, text, uuid) to authenticated;

-- ------------------------------------------------------------
-- 13. Alta pública: sin pedido antes de pagar, con límites
-- ------------------------------------------------------------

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
  p_llaveros    int default 10
) returns json language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid      uuid := gen_random_uuid();
  v_barberia uuid;
  v_slug     text;
  v_email    text := lower(trim(p_email));
  v_llaveros int := greatest(10, least(200, coalesce(p_llaveros, 10)));
  v_prefijo  text;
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

  -- Los llaveros existen desde ya, sin asignar. Su pedido físico nace
  -- en el webhook, cuando el pago está confirmado.
  v_prefijo := upper(substr(regexp_replace(v_slug, '[^a-z0-9]', '', 'g'), 1, 3));

  insert into llaveros (barberia_id, token, codigo_corto, lote, estado)
  select v_barberia,
         substr(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 1, 12),
         v_prefijo || '-' || lpad(g::text, 3, '0'),
         'alta',
         'sin_asignar'
    from generate_series(1, v_llaveros) g;

  -- Nace sin pagar: `fijar_cobro_inicial` ya deja pendiente y fecha.
  update barberias
     set estado_cobro = 'pendiente',
         proximo_pago = current_date - 1
   where id = v_barberia;

  return json_build_object(
    'barberia_id', v_barberia,
    'slug', v_slug,
    'email', v_email,
    'llaveros', v_llaveros
  );
end;
$$;

-- ------------------------------------------------------------
-- 14. El local público lleva su zona horaria
-- ------------------------------------------------------------

create or replace function public.local_publico(p_slug text)
returns json language sql stable security definer set search_path = public, pg_temp as $$
  select json_build_object(
    'id', b.id, 'nombre', b.nombre, 'slug', b.slug, 'color', b.color,
    'direccion', b.direccion, 'telefono', b.telefono, 'logo_url', b.logo_url,
    'fidelidad_meta', b.fidelidad_meta, 'tipo', b.tipo,
    'domicilio_legal', b.domicilio_legal, 'correo_legal', b.correo_legal,
    'zona', b.zona,
    'servicios', coalesce((
      select json_agg(json_build_object('id', s.id, 'nombre', s.nombre,
                                        'precio', s.precio, 'minutos', s.minutos) order by s.orden)
      from servicios s where s.barberia_id = b.id and s.activo), '[]'::json)
  )
  from barberias b
  where b.slug = p_slug and b.activo;
$$;
