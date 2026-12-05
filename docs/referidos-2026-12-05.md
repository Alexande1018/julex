# Referidos «Entre Colegas»: fraude y pago (2026-12-05)

Análisis de solo lectura del código actual (`0053_entre_colegas.sql`). No se
ha cambiado el programa.

## Lo que ya impide abusos

- **No auto-recomendación**: `entre_colegas_no_auto check (recomendador_id <> recomendado_id)`.
- **La recompensa nace del pago confirmado**, no del formulario: el estado pasa
  por `pendiente → pago_confirmado → en_validacion → disponible`.
- **El premio no viaja en pedidos del navegador**: `llaveros_recompensa = 0`
  en pedidos públicos; solo se canjea desde el flujo del local.
- **Cancelación antes de validar**: si la suscripción del invitado se cancela en
  la ventana de validación, la recompensa se retira (`Suscripción cancelada
  antes de validarse`).
- **Cancelar un pedido devuelve la recompensa al saldo** (no se pierde ni se
  duplica).
- **Reembolso de servicio**: función `entre_colegas_reembolso` solo para
  `service_role`.

## Riesgos que quedan (no cubiertos por el código)

- **Sin límite por recomendador** (altas por semana/mes) ni detección de granjas
  de cuentas que paguen y cancelen después de la ventana.
- **Sin comprobación de identidad entre recomendador e invitado** más allá del
  mismo local (teléfono/correo/NIF no se cruzan).
- **Colusión con pago real**: el premio son 5 llaveros (coste unitario ~2 €);
  con la cuota de 25 € el margen sigue siendo positivo, pero conviene medir
  cancelaciones a los 30 días.
- **Sin tope de recompensas acumuladas** por local.

## Recomendación (sin implementar)

- Límite de 5 altas recomendadas por local y mes.
- Cruzar teléfono/correo/NIF del recomendador y del invitado; si coinciden,
  marcar `revisar` en vez de dar el premio.
- Métrica: % de recompensas que acaban en cancelación dentro de la ventana.
