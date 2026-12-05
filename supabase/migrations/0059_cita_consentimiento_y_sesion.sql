-- ============================================================
-- JULEX · arreglos del 2026-12-05 (parte 3)
-- 2) Cita + consentimiento en una sola transacción.
-- 4) Sesión del Escaparate emitida y validada en servidor.
-- ============================================================

create or replace function public.solicitar_cita_con_consentimiento(
  p_slug      text,
  p_servicio  uuid,
  p_inicio    timestamptz,
  p_nombre    text,
  p_telefono  text,
  p_token     text default null,
  p_origen    origen_cita default 'web',
  p_pin       text default null,
  p_barbero   uuid default null,
  p_version   text default ''
) returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_cita     uuid;
  v_barberia uuid;
  v_cliente  uuid;
begin
  -- Si el consentimiento falla, la cita se deshace: misma transacción.
  v_cita := public.solicitar_cita(
    p_slug, p_servicio, p_inicio, p_nombre, p_telefono, p_token, p_origen,
    p_pin, p_barbero);

  select barberia_id, cliente_id into v_barberia, v_cliente
    from public.citas where id = v_cita;

  insert into public.clientes_consentimiento
    (barberia_id, cliente_id, tipo, version, aceptado, ip)
  values
    (v_barberia, v_cliente, 'datos', left(coalesce(p_version, ''), 40), true,
     left(coalesce(public.ip_peticion(), ''), 60));

  return v_cita;
end;
$$;

revoke all on function public.solicitar_cita_con_consentimiento(text, uuid, timestamptz, text, text, text, origen_cita, text, uuid, text) from public;
grant execute on function public.solicitar_cita_con_consentimiento(text, uuid, timestamptz, text, text, text, origen_cita, text, uuid, text) to anon, authenticated;

-- 4) La sesión del Escaparate la emite el servidor y se valida contra una
--    tabla. No cabe una firma larga en la columna (límite 40), así que el
--    testigo es un id de 32 hex que solo existe si lo emitió esta función.
create table if not exists public.escaparate_sesiones (
  sesion     text primary key check (length(sesion) <= 40),
  creado_en  timestamptz not null default now()
);
alter table public.escaparate_sesiones enable row level security;

create or replace function public.escaparate_sesion()
returns text language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_id     text := replace(gen_random_uuid()::text, '-', '');
  v_secreto text := current_setting('app.escaparate_secret', true);
  v_sesion text;
begin
  perform public.limitar_peticion('escaparate:sesion:' || public.ip_peticion(), 30, 60);

  -- Con secreto se firma; sin él sigue siendo un id aleatorio emitido aquí.
  v_sesion := left(
    encode(extensions.hmac(v_id, coalesce(v_secreto, 'sin-secreto'), 'sha256'), 'hex'),
    32
  );

  insert into public.escaparate_sesiones (sesion) values (v_sesion)
  on conflict (sesion) do nothing;

  return v_sesion;
end;
$$;

revoke all on function public.escaparate_sesion() from public;
grant execute on function public.escaparate_sesion() to anon, authenticated;

create or replace function public.validar_sesion_escaparate()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.sesion is null or new.sesion = '' then
    return new;
  end if;

  if not exists (
    select 1 from public.escaparate_sesiones where sesion = new.sesion
  ) then
    -- Una sesión que no emitió el servidor no cuenta: se guarda el evento
    -- sin sesión (la columna es NOT NULL), para no perder la métrica.
    new.sesion := '';
  end if;
  return new;
end;
$$;

drop trigger if exists validar_sesion_escaparate on public.escaparate_eventos;
create trigger validar_sesion_escaparate
  before insert on public.escaparate_eventos
  for each row execute function public.validar_sesion_escaparate();
