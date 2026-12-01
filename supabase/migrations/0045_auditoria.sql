-- ============================================================
-- JULEX · cierre de la auditoría del 2026-12-01
--
-- 1. El alta nace sin pagar: estado pendiente y fecha de pago.
-- 2. `anon` deja de poder ejecutar las funciones internas.
-- ============================================================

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

  -- El alta nace sin pagar. Si el pago no llega, el barrido la deja en
  -- pendiente y después en solo lectura; el webhook la pone al día al cobrar.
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
-- 2. Cerrar a `anon` las funciones que no son públicas
-- ------------------------------------------------------------

revoke execute on function public.revisar_cobros() from anon;
revoke execute on function public.admin_activar(uuid, boolean) from anon;
revoke execute on function public.admin_cambiar_email(uuid, text) from anon;
revoke execute on function public.admin_cambiar_password(uuid, text) from anon;
revoke execute on function public.admin_locales() from anon;
revoke execute on function public.crear_local(text, text, text, tipo_negocio) from anon;
revoke execute on function public.crear_local_admin(text, text, text, text, text, tipo_negocio, text, text) from anon;
revoke execute on function public.crear_lote_admin(uuid, integer, text) from anon;
revoke execute on function public.marcar_pagado(uuid) from anon;
revoke execute on function public.marcar_material_cobrado(uuid) from anon;
revoke execute on function public.mover_pedido(uuid, text) from anon;
revoke execute on function public.pedir_llaveros(integer) from anon;
revoke execute on function public.cambiar_tipo_local(uuid, tipo_negocio) from anon;
revoke execute on function public.guardar_horario(jsonb) from anon;
revoke execute on function public.atender_cola(uuid, uuid) from anon;
revoke execute on function public.aplicar_recompensa(uuid) from anon;
revoke execute on function public.programar_resena(uuid, uuid, uuid) from anon;
revoke execute on function public.resolver_peticion_admin(uuid, text, text) from anon;
revoke execute on function public.resolver_solicitud_baja(uuid, text, text) from anon;
revoke execute on function public.peticion_baja_cliente(uuid) from anon;
revoke execute on function public.suspender_local(uuid, text) from anon;
revoke execute on function public.suspender_efectos(uuid) from anon;
revoke execute on function public.reactivar_efectos(uuid) from anon;
revoke execute on function public.silla_libre(uuid, timestamptz, timestamptz) from anon;
revoke execute on function public.sillas_activas(uuid) from anon;
revoke execute on function public.recepcion_panel(uuid) from anon;
revoke execute on function public.recepcion_requisitos(uuid) from anon;
revoke execute on function public.recepcion_aprobar(uuid, boolean) from anon;
revoke execute on function public.asistente_consumo(uuid) from anon;
revoke execute on function public.asistente_mensajes_hoy() from anon;
revoke execute on function public.asistente_mensajes_mes(uuid) from anon;
revoke execute on function public.asistente_mensajes_24h(uuid) from anon;
revoke execute on function public.asistente_registrar_turno(uuid, integer, integer, numeric, text, boolean) from anon;
revoke execute on function public.wa_desconectar(uuid) from anon;
revoke execute on function public.wa_desvincular(uuid, text) from anon;
revoke execute on function public.wa_espera_apuntar(uuid, text, text, uuid, date, date, text) from anon;
revoke execute on function public.wa_espera_mia(uuid, text) from anon;
revoke execute on function public.wa_espera_soltar(uuid, text) from anon;
revoke execute on function public.wa_mensaje_entrante(uuid, text, text, text, text) from anon;
revoke execute on function public.wa_mensaje_saliente(uuid, text, text, text, text, text, text, numeric) from anon;
revoke execute on function public.wa_oferta_resolver(uuid, boolean) from anon;
revoke execute on function public.wa_ofertas_reclamar(integer) from anon;
revoke execute on function public.wa_publico(uuid, text) from anon;
revoke execute on function public.wa_recepcion_pagada(uuid, boolean) from anon;
revoke execute on function public.wa_recordatorio_resultado(uuid, boolean, text) from anon;
revoke execute on function public.wa_recordatorios_reclamar(integer) from anon;
revoke execute on function public.wa_sincronizar_cobro() from anon;
revoke execute on function public.wa_token_de(uuid, text) from anon;
revoke execute on function public.wa_vincular_auto(uuid, text, text) from anon;
revoke execute on function public.wa_codigo_pedir(uuid, text) from anon;
revoke execute on function public.wa_codigo_comprobar(uuid, text, text) from anon;
revoke execute on function public.wa_aprobacion_crear(uuid, text, uuid, text) from anon;
revoke execute on function public.wa_aprobar(uuid, boolean, uuid) from anon;
revoke execute on function public.pin_barbero_estado(uuid) from anon;
revoke execute on function public.pin_barbero_quitar(uuid) from anon;
revoke execute on function public.limpiar_asistente() from anon;
revoke execute on function public.limpiar_stripe_eventos() from anon;
revoke execute on function public.limpiar_whatsapp() from anon;
revoke execute on function public.set_actualizado_en() from anon;
revoke execute on function public.cargo_llaveros_por_sentencia() from anon;
revoke execute on function public.al_liberar_cita() from anon;
