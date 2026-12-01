-- ============================================================
-- REVERSIÓN de 0049 (Escaparate)
--
-- Solo para una copia de seguridad o un entorno de pruebas.
-- Borra la configuración, la galería, las promociones y la medición;
-- también la columna `citas.barbero_id`, que pierde la preferencia de
-- profesional de las citas existentes.
--
-- Antes de ejecutarla:
--   1. Copia de la base de datos.
--   2. Restaura las funciones de reserva de 0048 (8/6 argumentos) o
--      vuelve a aplicar 0048 después de este script.
--   3. Si se había contratado Escaparate, quita el ítem en Stripe y
--      vuelve a desplegar el webhook anterior.
-- ============================================================

begin;

drop function if exists public.escaparate_estadisticas(uuid);
drop function if exists public.escaparate_bloquear(text, boolean);
drop function if exists public.escaparate_bloqueados();
drop function if exists public.registrar_evento_escaparate(text, text, text, text, uuid, text);
drop function if exists public.escaparate_anuncio(text);
drop function if exists public.escaparate_publico(text);
drop function if exists public.limpiar_escaparate();
drop function if exists public.wa_escaparate_pagado(uuid, boolean);
drop function if exists public.crear_escaparate_inicial();
drop function if exists public.limitar_fotos_escaparate();
drop function if exists public.proteger_escaparate_activo();

drop trigger if exists crear_escaparate on public.barberias;
drop trigger if exists proteger_escaparate_activo on public.barberias;
drop trigger if exists limitar_fotos_escaparate on public.escaparate_fotos;

drop table if exists public.escaparate_eventos;
drop table if exists public.escaparate_promos;
drop table if exists public.escaparate_fotos;
drop table if exists public.escaparates;

-- Las funciones nuevas de reserva se retiran; las de 0048 se restauran
-- reaplicando su bloque de reservas.
drop function if exists public.solicitar_cita(
  text, uuid, timestamptz, text, text, text, public.origen_cita, text, uuid
);
drop function if exists public.crear_cita(
  uuid, uuid, timestamptz, public.origen_cita, text, uuid, uuid
);

alter table public.citas drop column if exists barbero_id;
alter table public.barberias drop column if exists escaparate_activo;

commit;

-- Después: reaplicar el bloque de reservas de
-- supabase/migrations/0048_endurecer_produccion.sql (solicitar_cita,
-- mover_cita y crear_cita con sus firmas antiguas).
