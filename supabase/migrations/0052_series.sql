-- JULEX · citas recurrentes
--
-- «Cada dos semanas, con el mismo profesional». Una serie es un grupo de
-- citas que comparten `serie_id`, el mismo puesto y el mismo profesional.
-- Si una fecha ya está ocupada, se salta y se informa: una serie con un
-- hueco declarado es mejor que una serie que pisa otra cita.
--
-- No se toca `crear_cita`: una cita suelta se sigue creando igual. La
-- serie tiene su propia función para que la operación sea atómica.

alter table public.citas
  add column if not exists serie_id uuid;

alter table public.citas
  add column if not exists serie_cada_semanas smallint;

alter table public.citas drop constraint if exists citas_serie_cada_check;
alter table public.citas
  add constraint citas_serie_cada_check
  check (serie_cada_semanas is null or serie_cada_semanas between 1 and 4);

create index if not exists citas_serie on public.citas (serie_id, inicio);

create or replace function public.crear_serie(
  p_cliente       uuid,
  p_servicio      uuid,
  p_inicio        timestamptz,
  p_cada_semanas  int default 2,
  p_veces         int default 6,
  p_silla         uuid default null,
  p_barbero       uuid default null
) returns json language plpgsql security definer
set search_path = public, pg_temp as $$
declare
  v_local    uuid := public.mi_barberia();
  v_servicio servicios%rowtype;
  v_silla    uuid;
  v_serie    uuid := gen_random_uuid();
  v_inicio   timestamptz;
  v_fin      timestamptz;
  v_cada     int := greatest(1, least(coalesce(p_cada_semanas, 2), 4));
  v_veces    int := greatest(2, least(coalesce(p_veces, 2), 12));
  v_creadas  uuid[] := '{}';
  v_saltadas timestamptz[] := '{}';
  v_cita     uuid;
  i          int;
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

  if p_barbero is not null and not exists (
    select 1 from barberos where id = p_barbero and barberia_id = v_local
  ) then
    raise exception 'profesional_no_valido';
  end if;

  perform pg_advisory_xact_lock(hashtext(v_local::text));

  if p_silla is not null then
    if not exists (
      select 1 from sillas where id = p_silla and barberia_id = v_local and activa
    ) then
      raise exception 'silla_no_valida';
    end if;
    v_silla := p_silla;
  else
    v_fin := p_inicio + make_interval(mins => v_servicio.minutos);
    v_silla := public.silla_libre(v_local, p_inicio, v_fin);
    if v_silla is null then raise exception 'serie_sin_huecos'; end if;
  end if;

  for i in 0 .. v_veces - 1 loop
    v_inicio := p_inicio + make_interval(weeks => i * v_cada);
    v_fin := v_inicio + make_interval(mins => v_servicio.minutos);

    if v_inicio <= now() + interval '30 minutes' then
      v_saltadas := v_saltadas || v_inicio;
      continue;
    end if;

    if exists (
      select 1 from citas ci
        join servicios s on s.id = ci.servicio_id
       where ci.silla_id = v_silla
         and ci.estado in ('pendiente', 'confirmada')
         and tstzrange(ci.inicio, ci.inicio + make_interval(mins => s.minutos), '[)')
             && tstzrange(v_inicio, v_fin, '[)')
    ) then
      v_saltadas := v_saltadas || v_inicio;
      continue;
    end if;

    if exists (
      select 1 from bloqueos_agenda b
       where b.barberia_id = v_local
         and tstzrange(b.desde, b.hasta, '[)') && tstzrange(v_inicio, v_fin, '[)')
    ) then
      v_saltadas := v_saltadas || v_inicio;
      continue;
    end if;

    insert into citas
      (barberia_id, cliente_id, servicio_id, inicio, estado, origen, silla_id,
       barbero_id, serie_id, serie_cada_semanas)
    values
      (v_local, p_cliente, p_servicio, v_inicio, 'confirmada', 'manual', v_silla,
       p_barbero, v_serie, v_cada)
    returning id into v_cita;

    v_creadas := v_creadas || v_cita;
  end loop;

  if cardinality(v_creadas) = 0 then
    raise exception 'serie_sin_huecos';
  end if;

  return json_build_object(
    'serie_id', v_serie,
    'creadas', to_jsonb(v_creadas),
    'saltadas', to_jsonb(v_saltadas)
  );
end;
$$;

revoke all on function public.crear_serie(uuid, uuid, timestamptz, int, int, uuid, uuid) from public;
grant execute on function public.crear_serie(uuid, uuid, timestamptz, int, int, uuid, uuid)
  to authenticated;
