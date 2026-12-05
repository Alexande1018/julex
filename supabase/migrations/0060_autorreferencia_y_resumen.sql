-- ============================================================
-- JULEX · arreglos del 2026-12-05 (parte 4)
-- 7) Autorreferencia: si la identidad del propietario coincide
--    (NIF, correo legal, teléfono o email de acceso), la recompensa
--    se marca para revisión en vez de darse por buena.
--    El pago confirmado sigue siendo requisito.
-- 5) Resumen agregado para la cabina del administrador.
-- ============================================================

create or replace function public.marcar_autorreferencia()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_motivo text := '';
begin
  if new.recomendado_id is null or new.recomendado_id = new.recomendador_id then
    return new;
  end if;

  if exists (
    select 1 from public.barberias a, public.barberias b
     where a.id = new.recomendador_id and b.id = new.recomendado_id
       and a.nif is not null and b.nif is not null
       and length(trim(a.nif)) >= 5 and lower(trim(a.nif)) = lower(trim(b.nif))
  ) then
    v_motivo := 'mismo NIF';
  elsif exists (
    select 1 from public.barberias a, public.barberias b
     where a.id = new.recomendador_id and b.id = new.recomendado_id
       and a.correo_legal is not null and b.correo_legal is not null
       and lower(trim(a.correo_legal)) = lower(trim(b.correo_legal))
  ) then
    v_motivo := 'mismo correo legal';
  elsif exists (
    select 1 from public.barberias a, public.barberias b
     where a.id = new.recomendador_id and b.id = new.recomendado_id
       and regexp_replace(coalesce(a.telefono_contacto, ''), '\D', '', 'g') <> ''
       and regexp_replace(coalesce(a.telefono_contacto, ''), '\D', '', 'g')
           = regexp_replace(coalesce(b.telefono_contacto, ''), '\D', '', 'g')
  ) then
    v_motivo := 'mismo teléfono';
  elsif exists (
    select 1
      from auth.users ua
      join public.barberos ea on ea.id = ua.id
      join auth.users ub on lower(ub.email) = lower(ua.email)
      join public.barberos eb on eb.id = ub.id
     where ea.barberia_id = new.recomendador_id
       and eb.barberia_id = new.recomendado_id
  ) then
    v_motivo := 'mismo email de acceso';
  end if;

  if v_motivo <> '' then
    new.revisar := true;
    new.revisar_motivo := 'Posible autorreferencia: ' || v_motivo;
  end if;
  return new;
end;
$$;

drop trigger if exists marcar_autorreferencia on public.entre_colegas_recomendaciones;
create trigger marcar_autorreferencia
  before insert on public.entre_colegas_recomendaciones
  for each row execute function public.marcar_autorreferencia();

-- Una recomendación marcada para revisión no madura sola: no pasa a
-- disponible hasta que el administrador la revise.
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
       and revisar = false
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

-- Resumen agregado para la cabina. Solo administrador; sin teléfonos ni NIF.
create or replace function public.admin_resumen()
returns json language plpgsql security definer set search_path = public, pg_temp as $$
declare v json;
begin
  if not public.soy_admin() then raise exception 'solo_admin'; end if;

  select json_build_object(
    'locales', (select count(*) from public.barberias),
    'al_dia', (select count(*) from public.barberias where estado_cobro = 'al_dia'),
    'pendientes', (select count(*) from public.barberias where estado_cobro = 'pendiente'),
    'lectura', (select count(*) from public.barberias where estado_cobro = 'lectura'),
    'suspendidos', (select count(*) from public.barberias where estado_cobro = 'suspendido'),
    'mrr_estimado', (select count(*) * 25 from public.barberias where activo),
    'mrr_confirmado', (select count(*) * 25 from public.barberias where estado_cobro = 'al_dia'),
    'clientes', (select count(*) from public.clientes),
    -- Citas del mes en curso: desde el día 1 hasta el día 1 del mes siguiente,
    -- sin las canceladas (una cita cancelada no se atiende).
    'citas_mes', (select count(*) from public.citas
                   where inicio >= date_trunc('month', now())
                     and inicio < date_trunc('month', now()) + interval '1 month'
                     and estado <> 'cancelada'),
    'citas_pendientes', (select count(*) from public.citas where estado = 'pendiente'),
    'llaveros', (select count(*) from public.llaveros),
    'llaveros_activos', (select count(*) from public.llaveros where estado = 'activo'),
    'pedidos_abiertos', (select count(*) from public.pedidos_llavero where estado in ('pedido', 'enviado')),
    'bajas_pendientes', (select count(*) from public.solicitudes_baja where estado in ('recibida', 'en_curso'))
  ) into v;

  return v;
end;
$$;

revoke all on function public.admin_resumen() from public;
grant execute on function public.admin_resumen() to authenticated;
