-- ============================================================
-- JULEX · permisos mínimos (2026-12-05, parte 6)
--
-- Supabase concede EXECUTE a anon/authenticated por privilegios
-- por defecto. Se cierra lo que no debe ser público:
--   · consentimientos sueltos que no usan las RPC atómicas,
--   · resumen de administración fuera de authenticated,
--   · helpers y funciones de trigger que nadie llama por RPC.
-- ============================================================

-- Consentimientos sueltos: la UI usa las RPC atómicas (cita/espera).
-- Sin caller real, se cierran del todo: podían insertar un consentimiento
-- afirmativo de otra persona sin token ni identidad.
revoke all on function public.registrar_consentimiento(text, uuid, text, text, boolean)
  from public, anon, authenticated;
revoke all on function public.registrar_consentimiento_cita(uuid, text)
  from public, anon, authenticated;

-- Administración: solo cuentas autenticadas (el cuerpo ya exige soy_admin()).
revoke all on function public.admin_resumen() from public, anon;
grant execute on function public.admin_resumen() to authenticated;

-- Llavero: solo el local autenticado (el cuerpo exige mi_barberia()).
revoke all on function public.vincular_llavero(text, uuid) from public, anon;
grant execute on function public.vincular_llavero(text, uuid) to authenticated;

-- Helpers y funciones de trigger: se ejecutan por el trigger, no por RPC.
revoke all on function public.activar_local_al_confirmar() from public, anon, authenticated;
revoke all on function public.auditar_barberia() from public, anon, authenticated;
revoke all on function public.auditar_cambio() from public, anon, authenticated;
revoke all on function public.marcar_autorreferencia() from public, anon, authenticated;
revoke all on function public.validar_sesion_escaparate() from public, anon, authenticated;
