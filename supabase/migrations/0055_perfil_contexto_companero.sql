-- JULEX · El Compañero distingue el área de administración del local.
-- Una cuenta puede tener permisos de admin y, además, estar vinculada como
-- dueño de un negocio. El contexto pedido por el cliente nunca concede
-- privilegios: el modo admin sigue dependiendo de public.soy_admin().

create or replace function public.companero_perfil(p_context text)
returns json language plpgsql stable security definer
set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid();
  v_barbero record;
  v_local record;
  v_admin boolean := public.soy_admin();
begin
  if v_uid is null then return json_build_object('rol', null); end if;

  if v_admin and lower(coalesce(p_context, '')) = 'admin' then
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

  if found then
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
        'google_resena_url', coalesce(v_local.google_resena_url, ''),
        'activo', coalesce(v_local.activo, true)
      )
    );
  end if;

  if v_admin then
    return json_build_object(
      'rol', 'admin',
      'barbero_id', v_uid,
      'nombre', 'Administrador',
      'barberia_id', null,
      'local', null,
      'es_dueno', false
    );
  end if;

  return json_build_object('rol', null);
end;
$$;

revoke all on function public.companero_perfil(text) from public;
grant execute on function public.companero_perfil(text) to authenticated;
