-- ============================================================
-- JULEX · la reseña se pide una hora después de la visita
--
-- Antes el aviso nacía con dos horas de espera. El compañero lo
-- enseña en cuanto pasa una hora, que es cuando la visita aún
-- está fresca y el cliente sigue con el móvil en la mano.
-- ============================================================

alter table public.resenas
  alter column programada_para set default (now() + interval '1 hour');
