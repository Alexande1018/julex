-- JULEX · editar una cita desde la agenda
--
-- Hasta ahora el profesional podía confirmar, cancelar o marcar ausencia,
-- y el asistente podía mover una cita en nombre del cliente. Faltaba que
-- el propio local cambiara hora, servicio, puesto o profesional sin salir
-- del calendario.
--
-- No se valida el horario de apertura a propósito: el dueño puede meter
-- una cita en el descanso o fuera de hora si lo necesita. Lo que sí se
-- impide es pisar otra cita del mismo puesto o un bloqueo de la agenda.

create or replace function public.editar_cita(
  p_cita     uuid,
  p_inicio   timestamptz,
  p_servicio uuid,
  p_silla    uuid default null,
  p_barbero  uuid default null
) returns boolean language plpgsql security definer
set search_path = public, pg_temp as $$
declare
  v_local    uuid := public.mi_barberia();
  v_cita     citas%rowtype;
  v_servicio servicios%rowtype;
  v_fin      timestamptz;
  v_silla    uuid;
begin
  if v_local is null then raise exception 'sin_local'; end if;

  select * into v_cita
    from citas
   where id = p_cita
     and barberia_id = v_local
     and estado in ('pendiente', 'confirmada');
  if not found then raise exception 'cita_no_valida'; end if;

  select * into v_servicio
    from servicios
   where id = p_servicio and barberia_id = v_local and activo;
  if not found then raise exception 'servicio_no_valido'; end if;

  if p_barbero is not null and not exists (
    select 1 from barberos where id = p_barbero and barberia_id = v_local
  ) then
    raise exception 'profesional_no_valido';
  end if;

  v_fin := p_inicio + make_interval(mins => v_servicio.minutos);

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
         and ci.id <> p_cita
         and ci.estado in ('pendiente', 'confirmada')
         and tstzrange(ci.inicio, ci.inicio + make_interval(mins => s.minutos), '[)')
             && tstzrange(p_inicio, v_fin, '[)')
    ) then
      raise exception 'horario_ocupado';
    end if;
    v_silla := p_silla;
  else
    -- Sin puesto elegido: el primero libre. Si la cita ya tenía uno y
    -- sigue libre, se conserva.
    if v_cita.silla_id is not null and not exists (
      select 1 from citas ci
        join servicios s on s.id = ci.servicio_id
       where ci.silla_id = v_cita.silla_id
         and ci.id <> p_cita
         and ci.estado in ('pendiente', 'confirmada')
         and tstzrange(ci.inicio, ci.inicio + make_interval(mins => s.minutos), '[)')
             && tstzrange(p_inicio, v_fin, '[)')
    ) then
      v_silla := v_cita.silla_id;
    else
      v_silla := public.silla_libre(v_local, p_inicio, v_fin);
    end if;
    if v_silla is null then raise exception 'horario_ocupado'; end if;
  end if;

  if exists (
    select 1 from bloqueos_agenda b
     where b.barberia_id = v_local
       and tstzrange(b.desde, b.hasta, '[)') && tstzrange(p_inicio, v_fin, '[)')
  ) then
    raise exception 'horario_bloqueado';
  end if;

  update citas
     set inicio = p_inicio,
         servicio_id = p_servicio,
         silla_id = v_silla,
         barbero_id = coalesce(p_barbero, barbero_id)
   where id = p_cita;

  return true;
end;
$$;

revoke all on function public.editar_cita(uuid, timestamptz, uuid, uuid, uuid) from public;
grant execute on function public.editar_cita(uuid, timestamptz, uuid, uuid, uuid) to authenticated;
