-- ============================================================
-- JULEX · arreglos del 2026-12-05 (parte 2)
--
-- 1) El alta no confirma el correo ni activa el local: nace
--    inactivo hasta que el usuario confirma de verdad.
-- 2) Consentimiento de cita y de lista de espera.
-- 3) Lista de espera: casilla explícita y verificación preparada
--    (sin proveedor OTP configurado; deshabilitada).
-- 6) Sesión del Escaparate firmada si hay secreto; si no, no rompe.
-- ============================================================

-- La firma con 13 parámetros quedó obsoleta al añadirse el referido.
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
    v_email, extensions.crypt(p_password, extensions.gen_salt('bf')), null, now(), now(),
    '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb,
    false, false, '', '', '', '', '', '', '', '');

  insert into auth.identities (id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), v_uid,
          jsonb_build_object('sub', v_uid::text, 'email', v_email),
          'email', v_uid::text, now(), now(), now());

  insert into barberias (
    nombre, slug, color, tipo, domicilio_legal, correo_legal,
    direccion_envio, cp_envio, ciudad_envio, provincia_envio, telefono_contacto, activo
  ) values (
    trim(p_nombre), v_slug, '#3E4A35', p_tipo,
    trim(coalesce(p_domicilio, '')), trim(coalesce(p_correo, '')),
    trim(p_direccion), trim(coalesce(p_cp, '')), trim(p_ciudad),
    trim(coalesce(p_provincia, '')), trim(coalesce(p_telefono, '')), false
  ) returning id into v_barberia;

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
-- 1) Activar el local solo cuando el correo quede confirmado.
create or replace function public.activar_local_al_confirmar()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.email_confirmed_at is not null and old.email_confirmed_at is null then
    update public.barberias b
       set activo = true
      from public.barberos e
     where e.id = new.id
       and b.id = e.barberia_id
       and b.activo = false;
  end if;
  return new;
end;
$$;

drop trigger if exists activar_local_al_confirmar on auth.users;
create trigger activar_local_al_confirmar
  after update of email_confirmed_at on auth.users
  for each row execute function public.activar_local_al_confirmar();

-- 2) Consentimiento de la cita, a partir del id de la cita.
create or replace function public.registrar_consentimiento_cita(
  p_cita    uuid,
  p_version text default ''
) returns bigint language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_barberia uuid;
  v_cliente  uuid;
  v_id       bigint;
begin
  perform public.limitar_peticion('consent:cita:' || public.ip_peticion(), 60, 60);

  select barberia_id, cliente_id into v_barberia, v_cliente
    from public.citas where id = p_cita;
  if v_barberia is null then raise exception 'cita_no_encontrada'; end if;

  insert into public.clientes_consentimiento
    (barberia_id, cliente_id, tipo, version, aceptado, ip)
  values
    (v_barberia, v_cliente, 'datos', left(coalesce(p_version, ''), 40), true,
     left(coalesce(public.ip_peticion(), ''), 60))
  returning id into v_id;
  return v_id;
end;
$$;

revoke all on function public.registrar_consentimiento_cita(uuid, text) from public;
grant execute on function public.registrar_consentimiento_cita(uuid, text) to anon, authenticated;

-- 3) Lista de espera: casilla explícita y verificación preparada.
alter table public.lista_espera
  add column if not exists cons_avisos boolean not null default false;
alter table public.lista_espera
  add column if not exists verificado_en timestamptz;

create or replace function public.registrar_consentimiento_espera(
  p_espera  uuid,
  p_version text default ''
) returns bigint language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_barberia uuid;
  v_cliente  uuid;
  v_id       bigint;
begin
  perform public.limitar_peticion('consent:espera:' || public.ip_peticion(), 30, 60);

  select barberia_id, cliente_id into v_barberia, v_cliente
    from public.lista_espera where id = p_espera;
  if v_barberia is null then raise exception 'espera_no_encontrada'; end if;

  update public.lista_espera set cons_avisos = true where id = p_espera;

  insert into public.clientes_consentimiento
    (barberia_id, cliente_id, tipo, version, aceptado, ip)
  values
    (v_barberia, v_cliente, 'avisos', left(coalesce(p_version, ''), 40), true,
     left(coalesce(public.ip_peticion(), ''), 60))
  returning id into v_id;
  return v_id;
end;
$$;

revoke all on function public.registrar_consentimiento_espera(uuid, text) from public;
grant execute on function public.registrar_consentimiento_espera(uuid, text) to anon, authenticated;

-- 6) Sesión del Escaparate: firmada si hay secreto; si no, testigo anónimo.
create or replace function public.escaparate_sesion()
returns text language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_secreto text := current_setting('app.escaparate_secret', true);
  v_id      text := gen_random_uuid()::text;
begin
  perform public.limitar_peticion('escaparate:sesion:' || public.ip_peticion(), 30, 60);

  -- Sin secreto configurado no se rompe: se devuelve un testigo anónimo
  -- y la deduplicación sigue funcionando por id.
  if v_secreto is null or length(v_secreto) < 16 then
    return 'anon-' || v_id;
  end if;

  return encode(extensions.hmac(v_id, v_secreto, 'sha256'), 'hex') || '.' || v_id;
end;
$$;

revoke all on function public.escaparate_sesion() from public;
grant execute on function public.escaparate_sesion() to anon, authenticated;
