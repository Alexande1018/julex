-- ============================================================
-- JULEX · arreglos del 2026-12-05 (backend)
--
-- 8) Una sola cifra de llaveros incluidos en el alta: 10.
-- 4) Vincular llavero solo a un cliente del mismo local.
-- 5) Auditoría de suscripciones, llaveros y pedidos, y de las
--    acciones automáticas (sin auth.uid()).
-- 2) Consentimiento real de cita con versión y fecha.
-- 7) Códigos de recomendación con entropía criptográfica.
-- ============================================================

-- 8) La oferta es 10 llaveros. La función y el alta deben decir lo mismo.
create or replace function public.llaveros_incluidos_alta()
returns int language sql immutable as $$
  select 10;
$$;

create or replace function public.reconciliar_cargos_llaveros()
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into cargos_llavero (barberia_id, llavero_id, importe, nota)
  select t.barberia_id, t.id, public.precio_llavero_extra(),
         'Llavero adicional a los 10 del alta'
    from (
      select l.id, l.barberia_id,
             row_number() over (partition by l.barberia_id order by l.creado_en, l.id) as rn
        from llaveros l
    ) t
   where t.rn > public.llaveros_incluidos_alta()
     and not exists (select 1 from cargos_llavero c where c.llavero_id = t.id)
  on conflict do nothing;
end;
$$;

-- 4) Vincular un llavero comprobando que el cliente es del mismo local.
--    La política de `llaveros` solo miraba el barberia_id del llavero.
create or replace function public.vincular_llavero(p_token text, p_cliente uuid)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_local  uuid := public.mi_barberia();
  v_ll     uuid;
  v_estado text;
begin
  if v_local is null then raise exception 'sin_local'; end if;

  select id, estado into v_ll, v_estado
    from public.llaveros
   where token = p_token and barberia_id = v_local
   for update;

  if v_ll is null then raise exception 'llavero_no_encontrado'; end if;
  if v_estado <> 'sin_asignar' then raise exception 'llavero_ya_asignado'; end if;

  if not exists (
    select 1 from public.clientes
     where id = p_cliente and barberia_id = v_local
  ) then
    raise exception 'cliente_de_otro_local';
  end if;

  update public.llaveros
     set estado = 'activo', cliente_id = p_cliente, asignado_en = now()
   where id = v_ll;
  return v_ll;
end;
$$;

revoke all on function public.vincular_llavero(text, uuid) from public;
grant execute on function public.vincular_llavero(text, uuid) to authenticated;

-- 5) Auditoría: también lo automático (webhook sin auth.uid()) y las
--    tablas que mueven dinero o llaveros.
create or replace function public.auditar_barberia()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if (auth.uid() is null or public.soy_admin()) and (
    new.estado_cobro      is distinct from old.estado_cobro or
    new.activo            is distinct from old.activo or
    new.proximo_pago      is distinct from old.proximo_pago or
    new.suspension_manual is distinct from old.suspension_manual
  ) then
    insert into public.admin_auditoria (actor, accion, objetivo, detalle)
    values (
      auth.uid(),
      'barberia',
      new.id::text,
      jsonb_build_object(
        'antes', jsonb_build_object(
          'estado_cobro', old.estado_cobro,
          'activo', old.activo,
          'proximo_pago', old.proximo_pago
        ),
        'despues', jsonb_build_object(
          'estado_cobro', new.estado_cobro,
          'activo', new.activo,
          'proximo_pago', new.proximo_pago
        )
      )
    );
  end if;
  return new;
end;
$$;

create or replace function public.auditar_cambio()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_antes   jsonb;
  v_despues jsonb;
  v_id      text;
begin
  if tg_op in ('UPDATE', 'DELETE') then
    v_antes := to_jsonb(old) - 'token';
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    v_despues := to_jsonb(new) - 'token';
  end if;

  v_id := coalesce(
    v_despues->>'id', v_antes->>'id',
    v_despues->>'barberia_id', v_antes->>'barberia_id', ''
  );

  insert into public.admin_auditoria (actor, accion, objetivo, detalle)
  values (
    auth.uid(),
    lower(tg_table_name),
    left(v_id, 80),
    jsonb_build_object('op', tg_op, 'antes', v_antes, 'despues', v_despues)
  );
  return null;
end;
$$;

drop trigger if exists auditar_suscripciones on public.suscripciones;
create trigger auditar_suscripciones
  after insert or update or delete on public.suscripciones
  for each row execute function public.auditar_cambio();

drop trigger if exists auditar_llaveros on public.llaveros;
create trigger auditar_llaveros
  after insert or update or delete on public.llaveros
  for each row execute function public.auditar_cambio();

drop trigger if exists auditar_pedidos_llavero on public.pedidos_llavero;
create trigger auditar_pedidos_llavero
  after insert or update or delete on public.pedidos_llavero
  for each row execute function public.auditar_cambio();

-- 2) Consentimiento con versión, fecha e IP. La cita la crea
--    solicitar_cita(); aquí queda la prueba de lo que aceptó el cliente.
create table if not exists public.clientes_consentimiento (
  id          bigserial primary key,
  barberia_id uuid not null references public.barberias (id) on delete cascade,
  cliente_id  uuid references public.clientes (id) on delete set null,
  tipo        text not null check (tipo in ('datos', 'avisos', 'marketing')),
  version     text not null default '',
  aceptado    boolean not null default true,
  ip          text not null default '',
  creado_en   timestamptz not null default now()
);

create index if not exists clientes_consentimiento_cliente_idx
  on public.clientes_consentimiento (cliente_id, creado_en desc);
create index if not exists clientes_consentimiento_barberia_idx
  on public.clientes_consentimiento (barberia_id, creado_en desc);

alter table public.clientes_consentimiento enable row level security;

drop policy if exists "el local lee sus consentimientos" on public.clientes_consentimiento;
create policy "el local lee sus consentimientos" on public.clientes_consentimiento
  for select to authenticated
  using (barberia_id = public.mi_barberia() or public.soy_admin());

create or replace function public.registrar_consentimiento(
  p_slug      text,
  p_cliente   uuid,
  p_tipo      text,
  p_version   text,
  p_aceptado  boolean default true
) returns bigint language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_local uuid;
  v_id    bigint;
begin
  perform public.limitar_peticion('consent:' || public.ip_peticion(), 60, 60);

  select id into v_local from public.barberias where slug = p_slug and activo;
  if v_local is null then raise exception 'local_no_encontrado'; end if;
  if p_tipo not in ('datos', 'avisos', 'marketing') then raise exception 'tipo_no_valido'; end if;
  if not exists (
    select 1 from public.clientes where id = p_cliente and barberia_id = v_local
  ) then
    raise exception 'cliente_de_otro_local';
  end if;

  insert into public.clientes_consentimiento
    (barberia_id, cliente_id, tipo, version, aceptado, ip)
  values
    (v_local, p_cliente, p_tipo, left(coalesce(p_version, ''), 40),
     coalesce(p_aceptado, true), left(coalesce(public.ip_peticion(), ''), 60))
  returning id into v_id;

  return v_id;
end;
$$;

revoke all on function public.registrar_consentimiento(text, uuid, text, text, boolean) from public;
grant execute on function public.registrar_consentimiento(text, uuid, text, text, boolean) to anon, authenticated;

-- 7) Código de recomendación con bytes de uuid, no con random().
create or replace function public.entre_colegas_codigo_nuevo()
returns text language plpgsql volatile
set search_path = public, pg_temp as $$
declare
  v_codigo text;
  v_bytes  bytea;
  i int;
begin
  for i in 1..30 loop
    v_bytes := decode(md5(gen_random_uuid()::text), 'hex');
    select string_agg(
             substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789',
                    (get_byte(v_bytes, g - 1) % 32) + 1, 1),
             '' order by g)
      into v_codigo
      from generate_series(1, 6) g;

    if not exists (
      select 1 from public.barberias
       where upper(codigo_recomendacion) = v_codigo
    ) then
      return v_codigo;
    end if;
  end loop;
  raise exception 'sin_codigo_disponible';
end;
$$;

revoke all on function public.entre_colegas_codigo_nuevo() from public;
