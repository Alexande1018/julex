-- ============================================================
-- JULEX · WhatsApp sin mínimo de llaveros
--
-- La recepción se puede conectar desde el primer día. Se mantienen las
-- condiciones comerciales y operativas: local activo, cuenta al día y
-- complemento de recepción pagado.
-- ============================================================

create or replace function public.recepcion_requisitos(p_barberia uuid)
returns json language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_cobro   text;
  v_activo  boolean;
  v_pagada  boolean;
  v_linea   wa_linea%rowtype;
begin
  if p_barberia is distinct from public.mi_barberia() then
    return json_build_object('error', 'sin_permiso');
  end if;

  select estado_cobro, activo, recepcion_activa
    into v_cobro, v_activo, v_pagada
    from barberias where id = p_barberia;

  select * into v_linea from wa_linea where barberia_id = p_barberia;

  return json_build_object(
    'cobro', coalesce(v_cobro, 'al_dia'),
    'local_activo', coalesce(v_activo, false),
    'pagada', coalesce(v_pagada, false),
    'pausa_por_cobro', coalesce(v_linea.ultimo_error = 'local_suspendido', false),
    'puede', coalesce(v_activo, false)
             and coalesce(v_cobro, 'al_dia') <> 'suspendido'
             and coalesce(v_pagada, false)
  );
end;
$$;

revoke all on function public.recepcion_requisitos(uuid) from public, anon;
grant execute on function public.recepcion_requisitos(uuid) to authenticated, service_role;
