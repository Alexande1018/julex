# JULEX · Estado de producción · 1 de diciembre de 2026

**Veredicto: la web está en producción; el servicio está listo para un piloto controlado de 3-5 locales, no para una apertura general sin supervisión.**

La diferencia no está en la web ni en los flujos principales, que están probados. Está en el cobro real: nunca se ha completado un pago en producción, así que el camino alta → Stripe → webhook → local al día está desplegado pero no verificado con una tarjeta.

---

## Lo comprobado

| Área | Evidencia |
|---|---|
| Código | `6e02db4`; CI en verde; `typecheck` y build limpios |
| Pruebas | 231 de esquema + 88 de WhatsApp + 38 del asistente = **357** |
| Seguridad | `anon` recibe 401 en `revisar_cobros` y `admin_locales`; `clientes` devuelve `[]`; RLS activa |
| Auth | `site_url` = `https://julex.app`; contraseña mínima 8 |
| Web | Portada y funciones cargan sin errores de consola; cifras, copy y fondo ambiental publicados |
| Cobro automático | Precios Stripe 25 €/mes, 25 € primera mensualidad y 2 € llavero; webhook configurado; barrido diario a las 06:00 |
| Alta pública | Nace en `pendiente` con `proximo_pago`; el webhook la pone al día al cobrar |
| Datos | 3 locales, 4 usuarios, 10 clientes, 20 citas; sin restos de pruebas |

## Bloqueos antes de cobrar sin supervisión

1. **Ningún pago real completado.** No hay suscripciones activas. Los dos eventos de Stripe son de la prueba de JULY (`customer.subscription.updated` y `.deleted`); no hay ningún `checkout.session.completed` ni `invoice.paid`. El flujo de cobro no se ha ejercitado de principio a fin.
2. **Los locales creados desde el admin no se cobran.** `crear_local_admin` y `crear_local` no ponen `proximo_pago`, y `revisar_cobros` ignora a quien no lo tiene. Además, Barbería Centro y Barbería Pablo están `al_dia` sin suscripción: o son demos, o están usando JULEX gratis.
3. **Sin captcha ni límites** en el alta y la reserva públicas (`security_captcha_enabled: false`). Un bot puede crear altas en serie: cada una genera usuario, local, diez llaveros, pedido y sesión de Stripe.
4. **Sin monitorización de errores.** No hay Sentry ni alertas; un fallo en producción no se ve hasta que llama el cliente.
5. **El pedido de llaveros nace antes de pagar.** Hay 3 pedidos, 2 abiertos; el administrador debe comprobar el estado de cobro antes de enviar, o el pedido debe crearse solo tras el pago.
6. **No verificado**: panel de administración (sin credenciales), copias de seguridad y plan de Supabase, entrega real de correos (SMTP), llavero físico y configuración de WhatsApp/IA en un local real.

## Qué no es un bloqueo

- La web, los flujos de agenda, cola, ficha, tarjeta, reserva, llavero, sellos, panel y ajustes.
- La seguridad de la base: aislamiento por local, permisos y cierre de RPC internas.
- Los precios y la coherencia entre web, `precios.ts`, migración y Stripe.
- El compañero: prepara los mensajes y los envía el profesional desde su WhatsApp o SMS; el agente oficial de Meta sigue desactivado a propósito.

## Plan de cierre

1. **Prueba de pago real** con una tarjeta propia: alta, pago, webhook, local `al_dia`, `proximo_pago` y suscripción. Después, reembolso o cancelación.
2. **Cobro de los locales del admin**: poner `pendiente` y `proximo_pago` al crearlos, o usar solo el alta pública para clientes de pago. Decidir qué pasa con los dos locales actuales.
3. **Límite o captcha** en alta y reserva.
4. **Monitorización** de errores y alertas.
5. **Pedido de llaveros solo tras el pago** (o comprobación obligatoria).
6. **Piloto de 3-5 locales** con el primer pago mirado a mano. Después, apertura.

---

Referencias: [auditoría integral](INFORME-AUDITORIA-2026-12-01.md) · [README](../README.md)
