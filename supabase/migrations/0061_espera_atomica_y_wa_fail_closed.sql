-- ============================================================
-- JULEX · arreglos del 2026-12-05 (parte 5)
-- 3) La espera y su consentimiento, en una transacción y con opt-in.
--    Se retira el consentimiento suelto (podía firmar cualquier espera).
-- 3) Ofertas de WhatsApp: fail-closed sin teléfono verificado.
-- ============================================================

create or replace function public.pedir_espera_con_consentimiento(
  p_slug        text,
  p_servicio    uuid,
  p_desde       date,
  p_hasta       date,
  p_nombre      text,
  p_telefono    text,
  p_preferencia text default 'cualquiera',
  p_token       text default null,
  p_version     text default ''
) returns json language plpgsql security definer
set search_path = public, pg_temp as $$
declare
  v_json     json;
  v_id       uuid;
  v_barberia uuid;
  v_cliente  uuid;
begin
  if coalesce(length(trim(p_version)), 0) = 0 then
    raise exception 'consentimiento_requerido';
  end if;

  -- Misma transacción: si falla el consentimiento, no queda la espera suelta.
  v_json := public.pedir_espera(
    p_slug, p_servicio, p_desde, p_hasta, p_nombre, p_telefono, p_preferencia, p_token);

  v_id := (v_json->>'espera_id')::uuid;

  select barberia_id, cliente_id into v_barberia, v_cliente
    from public.lista_espera where id = v_id;

  update public.lista_espera set cons_avisos = true where id = v_id;

  insert into public.clientes_consentimiento
    (barberia_id, cliente_id, tipo, version, aceptado, ip)
  values
    (v_barberia, v_cliente, 'avisos', left(coalesce(p_version, ''), 40), true,
     left(coalesce(public.ip_peticion(), ''), 60));

  return v_json;
end;
$$;

revoke all on function public.pedir_espera_con_consentimiento(text, uuid, date, date, text, text, text, text, text) from public;
grant execute on function public.pedir_espera_con_consentimiento(text, uuid, date, date, text, text, text, text, text) to anon, authenticated;

-- El consentimiento suelto aceptaba cualquier espera_id: se retira.
revoke all on function public.registrar_consentimiento_espera(uuid, text) from public, anon, authenticated;

create or replace function public.wa_ofertas_reclamar(p_limite int default 20)
returns json language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_json json;
begin
  update lista_espera_oferta
     set estado = 'caducada', resuelta_en = now()
   where estado in ('pendiente', 'enviada') and caduca < now();

  update lista_espera e
     set estado = 'esperando'
   where e.estado = 'ofrecido'
     and not exists (select 1 from lista_espera_oferta o
                      where o.espera_id = e.id
                        and o.estado in ('pendiente', 'enviada'));

  with candidatas as (
    select o.id
      from lista_espera_oferta o
      join lista_espera e on e.id = o.espera_id
      join barberias b on b.id = o.barberia_id
      join wa_linea w on w.barberia_id = o.barberia_id
     where o.estado = 'pendiente'
       and o.caduca > now()
       and w.estado = 'activa'
       and w.modo = 'real'
       -- Fail-closed: nunca se reclama una oferta para un teléfono que no
       -- haya aceptado avisos y esté verificado. Hoy verificado_en es null
       -- (no hay OTP): la lista queda bloqueada a propósito hasta SMS.
       and e.cons_avisos = true
       and e.verificado_en is not null
     order by o.inicio
     limit greatest(1, least(coalesce(p_limite, 20), 100))
     for update of o skip locked
  ), marcadas as (
    update lista_espera_oferta o
       set estado = 'enviada'
      from candidatas c
     where o.id = c.id
     returning o.*
  )
  select coalesce(json_agg(json_build_object(
           'oferta_id', m.id, 'espera_id', m.espera_id, 'barberia_id', m.barberia_id,
           'telefono', e.telefono, 'nombre', e.nombre,
           'inicio', m.inicio,
           'servicio', (select nombre from servicios where id = m.servicio_id),
           'local', (select nombre from barberias where id = m.barberia_id))), '[]'::json)
    into v_json
    from marcadas m join lista_espera e on e.id = m.espera_id;

  return v_json;
end;
$$;

revoke all on function public.wa_ofertas_reclamar(int) from public;
grant execute on function public.wa_ofertas_reclamar(int) to authenticated;
