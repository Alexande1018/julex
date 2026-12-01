-- ============================================================
-- JULEX · precios de diciembre de 2026: 25 €/mes, sin alta
--
--   alta ............. 0 € (se paga la primera mensualidad)
--   cuota ............ 25 €/mes plana, no sube con los llaveros
--   incluidos ........ 10 llaveros, su material no se cobra
--   llavero extra .... 2 € una sola vez, desde el 11.º
--   pedido mínimo .... 5 llaveros
--   IVA .............. 21 %, aparte
--
-- Sustituye a 0015, 0017 y 0020, que se quedan como historia y no
-- se editan. Para cambiar un precio hay que tocar tres sitios a la
-- vez: esta migración, src/lib/precios.ts y los precios de Stripe.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Los tres números que manda la base de datos
-- ------------------------------------------------------------

create or replace function public.llaveros_incluidos_alta()
returns int language sql immutable as $$
  select 10;
$$;

create or replace function public.precio_llavero_extra()
returns numeric language sql immutable as $$
  select 2::numeric;
$$;

create or replace function public.cuota_mensual()
returns numeric language sql immutable as $$
  select 25::numeric;
$$;

alter table public.cargos_llavero alter column importe set default 2;

-- El tope de 40 €/mes desaparece con la cuota plana. La función del
-- tope y el disparador por fila de 0015 quedaron sin uso cuando 0020
-- pasó a contar por sentencia: se retiran para que no vuelva el modelo
-- viejo por accidente.
drop function if exists public.apuntar_cargo_llavero() cascade;
drop function if exists public.llaveros_incluidos() cascade;

-- ------------------------------------------------------------
-- 2. El local pide más llaveros
-- ------------------------------------------------------------

create or replace function public.pedir_llaveros(p_cantidad int)
returns json language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_local   uuid := public.mi_barberia();
  v_activos int;
  v_id      uuid;
begin
  if v_local is null then return null; end if;
  if p_cantidad < 5 then raise exception 'minimo_cinco'; end if;

  select count(*) into v_activos
    from llaveros where barberia_id = v_local and estado = 'activo';

  insert into pedidos_llavero (barberia_id, cantidad, nota)
  values (v_local, p_cantidad, '')
  returning id into v_id;

  return json_build_object(
    'id', v_id,
    'cantidad', p_cantidad,
    'activos', v_activos,
    'cuota', public.cuota_mensual(),
    'extras', p_cantidad,
    'importe_extra', p_cantidad * public.precio_llavero_extra()
  );
end;
$$;

revoke all on function public.pedir_llaveros(int) from public;
grant execute on function public.pedir_llaveros(int) to authenticated;

-- ------------------------------------------------------------
-- 3. Alta a distancia: 10 llaveros por defecto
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

  -- Cuenta con el correo ya confirmado: el alta no espera verificación.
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

  -- Los llaveros existen desde ya, sin asignar. Se graban y se envían
  -- cuando el pago está confirmado.
  v_prefijo := upper(substr(regexp_replace(v_slug, '[^a-z0-9]', '', 'g'), 1, 3));

  insert into llaveros (barberia_id, token, codigo_corto, lote, estado)
  select v_barberia,
         substr(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 1, 12),
         v_prefijo || '-' || lpad(g::text, 3, '0'),
         'alta',
         'sin_asignar'
    from generate_series(1, v_llaveros) g;

  -- El alta deja el envío pendiente: el administrador lo ve como aviso
  -- hasta que lo marca como enviado o lo cancela.
  insert into pedidos_llavero (barberia_id, cantidad, nota, origen)
  values (v_barberia, v_llaveros, 'Alta: ' || v_llaveros || ' llaveros', 'alta');

  return json_build_object(
    'barberia_id', v_barberia,
    'slug', v_slug,
    'email', v_email,
    'llaveros', v_llaveros
  );
end;
$$;

revoke all on function public.crear_alta_publica(text, text, text, text, tipo_negocio, text, text, text, text, text, text, text, int) from public;
grant execute on function public.crear_alta_publica(text, text, text, text, tipo_negocio, text, text, text, text, text, text, text, int) to anon, authenticated;
