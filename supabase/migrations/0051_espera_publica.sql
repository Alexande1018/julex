-- JULEX · «Avísame si queda un hueco» desde la reserva web
--
-- La tabla `lista_espera` y su motor ya existían (migración 0031): cuando
-- una cita se cancela, un trigger ofrece el hueco al primero al que le
-- encaja. Lo que faltaba era la puerta pública: el cliente no tenía forma
-- de apuntarse desde la reserva.
--
-- Esta función es esa puerta. Habla el mismo idioma que el resto del
-- motor: ventana de fechas, preferencia de mañana/tarde y un teléfono
-- normalizado. No crea clientes: deja nombre y teléfono, y enlaza al
-- cliente si ya existe.

create index if not exists lista_espera_telefono
  on public.lista_espera (barberia_id, telefono);

create or replace function public.pedir_espera(
  p_slug        text,
  p_servicio    uuid,
  p_desde       date,
  p_hasta       date,
  p_nombre      text,
  p_telefono    text,
  p_preferencia text default 'cualquiera',
  p_token       text default null
) returns json language plpgsql security definer
set search_path = public, pg_temp as $$
declare
  v_barberia uuid;
  v_cliente  uuid;
  v_telefono text := public.normalizar_telefono(p_telefono);
  v_desde    date := greatest(coalesce(p_desde, current_date), current_date);
  v_hasta    date := p_hasta;
  v_nombre   text := left(coalesce(trim(p_nombre), ''), 80);
  v_pref     text := case when p_preferencia in ('manana', 'tarde', 'cualquiera')
                          then p_preferencia else 'cualquiera' end;
  v_id       uuid;
  v_puesto   int;
begin
  perform public.limitar_peticion('espera:ip:' || public.ip_peticion(), 20, 60);
  if v_telefono <> '' then
    perform public.limitar_peticion('espera:tel:' || v_telefono, 5, 1440);
  end if;

  select id into v_barberia from barberias where slug = p_slug and activo;
  if v_barberia is null then raise exception 'local_no_encontrado'; end if;

  if length(v_telefono) <> 9 then raise exception 'telefono_no_valido'; end if;

  if p_servicio is not null then
    if not exists (
      select 1 from servicios
       where id = p_servicio and barberia_id = v_barberia and activo
    ) then
      raise exception 'servicio_no_valido';
    end if;
  end if;

  if v_hasta is not null and v_hasta < v_desde then
    raise exception 'ventana_invalida';
  end if;

  -- Si viene de su tarjeta, se enlaza. Si no, por teléfono. Si tampoco,
  -- la espera se queda con nombre y teléfono, que es lo que hace falta
  -- para avisarle.
  if p_token is not null then
    select id into v_cliente from clientes
     where token_publico = p_token and barberia_id = v_barberia;
  end if;
  if v_cliente is null then
    select id into v_cliente from clientes
     where barberia_id = v_barberia
       and public.normalizar_telefono(telefono) = v_telefono
     limit 1;
  end if;

  if v_nombre = '' and v_cliente is not null then
    v_nombre := coalesce(
      (select left(nombre, 80) from clientes where id = v_cliente),
      v_nombre
    );
  end if;
  if coalesce(v_nombre, '') = '' then raise exception 'nombre_no_valido'; end if;

  -- Ya estaba esperando: se actualiza la ventana, no se duplica.
  select id into v_id from lista_espera
   where barberia_id = v_barberia
     and telefono = v_telefono
     and estado in ('esperando', 'ofrecido')
   order by creado_en desc
   limit 1;

  if v_id is not null then
    update lista_espera
       set cliente_id = coalesce(v_cliente, cliente_id),
           servicio_id = coalesce(p_servicio, servicio_id),
           desde = v_desde,
           hasta = v_hasta,
           preferencia = v_pref,
           nombre = v_nombre
     where id = v_id;
  else
    insert into lista_espera
      (barberia_id, cliente_id, telefono, nombre, servicio_id, desde, hasta, preferencia)
    values
      (v_barberia, v_cliente, v_telefono, v_nombre, p_servicio, v_desde, v_hasta, v_pref)
    returning id into v_id;
  end if;

  select count(*) + 1 into v_puesto
    from lista_espera e
   where e.barberia_id = v_barberia
     and e.estado = 'esperando'
     and e.creado_en < (select creado_en from lista_espera where id = v_id);

  return json_build_object('apuntado', true, 'espera_id', v_id, 'puesto', v_puesto);
end;
$$;

revoke all on function public.pedir_espera(text, uuid, date, date, text, text, text, text) from public;
grant execute on function public.pedir_espera(text, uuid, date, date, text, text, text, text)
  to anon, authenticated;
