-- ============================================================
-- JULEX · la recepción deja de pedir 40 llaveros
--
-- El mínimo de 40 venía del techo de la cuota: con la cuota plana
-- de 25 €/mes ese techo ya no existe, así que el listón pasa a ser
-- el de los llaveros incluidos en el alta (10). Se sigue pidiendo
-- que estén activos —asignados a clientes— antes de conectar el
-- número, para no abrir WhatsApp en un local a medio montar.
-- ============================================================

create or replace function public.recepcion_requisitos(p_barberia uuid)
returns json language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_minimo   int := 10;
  v_activos  int;
  v_cobro    text;
  v_activo   boolean;
  v_pagada   boolean;
  v_linea    wa_linea%rowtype;
begin
  if p_barberia is distinct from public.mi_barberia() then
    return json_build_object('error', 'sin_permiso');
  end if;

  select count(*) into v_activos
    from llaveros where barberia_id = p_barberia and estado = 'activo';

  select estado_cobro, activo, recepcion_activa into v_cobro, v_activo, v_pagada
    from barberias where id = p_barberia;

  select * into v_linea from wa_linea where barberia_id = p_barberia;

  return json_build_object(
    'llaveros_activos', v_activos,
    'minimo', v_minimo,
    'faltan', greatest(0, v_minimo - v_activos),
    'cobro', coalesce(v_cobro, 'al_dia'),
    'local_activo', coalesce(v_activo, false),
    'pagada', coalesce(v_pagada, false),
    'pausa_por_cobro', coalesce(v_linea.ultimo_error = 'local_suspendido', false),
    -- La cuenta puede activar la recepción: los 10 llaveros activos,
    -- el complemento pagado y el cobro al día.
    'puede', v_activos >= v_minimo
             and coalesce(v_activo, false)
             and coalesce(v_cobro, 'al_dia') <> 'suspendido'
             and coalesce(v_pagada, false)
  );
end;
$$;

revoke all on function public.recepcion_requisitos(uuid) from public, anon;
grant execute on function public.recepcion_requisitos(uuid) to authenticated, service_role;
