-- ============================================================
-- JULEX · el compañero de trabajo
--
-- Tres columnas para que el panel pueda recomendar y medir:
--   clientes.cumple        cumpleaños (opcional)
--   mensajes_log.motivo    por qué se envió (recordatorio, hueco…)
--   mensajes_log.inicio    el hueco propuesto, para saber si se ocupó
-- ============================================================

alter table public.clientes add column if not exists cumple date;

alter table public.mensajes_log add column if not exists motivo text;
alter table public.mensajes_log add column if not exists inicio timestamptz;

create index if not exists mensajes_log_barberia_fecha_idx
  on public.mensajes_log (barberia_id, fecha desc);
