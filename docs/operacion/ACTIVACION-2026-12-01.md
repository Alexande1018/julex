# JULEX · Activación de las correcciones de la auditoría

> **Estado: aplicado en producción el 1 de diciembre de 2026 a las 16:35.** Migración 64/64, funciones desplegadas, web publicada, datos fiscales del emisor en Stripe guardados y webhook con los 8 eventos verificado. Esta guía queda para reinstalaciones, revisión y rollback. Lo que sigue pendiente (compra de prueba, SMTP, plan Pro/copias, `www`) está en la sección 10 del informe de auditoría.

**Fecha:** 1 de diciembre de 2026
**Migración:** `supabase/migrations/0048_endurecer_produccion.sql`
**Funciones:** `stripe-checkout`, `stripe-webhook`, `stripe-portal`, `stripe-pausa`, `stripe-recepcion`
**Web:** `dist/` (Cloudflare Pages)

> Este documento es el orden exacto para que las correcciones lleguen a producción sin dejar la app a medias. **La migración va primero.** El frontend nuevo consulta columnas que no existen hasta aplicarla.

---

## 0. Antes de tocar producción

1. **Copia de seguridad.** En Supabase → Database → Backups, crea una copia manual (o `pg_dump` con la cadena de conexión). No sigas sin una copia verificable.
2. **Ventana.** Hazlo con la web sin gente usando el panel (por la noche). El despliegue de funciones tarda un par de minutos.
3. **Accesos.** Necesitas:
   - Supabase: acceso al SQL Editor y a Edge Functions (o CLI con `SUPABASE_ACCESS_TOKEN`).
   - Stripe: dashboard en modo live y la clave secreta para los secrets.
   - Cloudflare Pages: el proyecto `julex` y el token del CI.
4. **No** apliques `supabase/aplicar_todo.sql` sobre una base existente: es el esquema completo para una base nueva. Sobre la actual se aplica **solo** `0048_endurecer_produccion.sql`.

---

## 1. Aplicar la migración

En Supabase → SQL Editor, pega y ejecuta **`supabase/migrations/0048_endurecer_produccion.sql`**.

Qué hace:

| Bloque | Efecto |
|---|---|
| Columnas fiscales | `barberias.nif`, `razon_social`, `direccion_fiscal`, `cp_fiscal`, `ciudad_fiscal`, `pais_fiscal`, `zona`. |
| Estado de pago | `suscripciones.checkout_session_id`, `pago_recibido_en`, `pago_estado`. |
| Límites | Tabla `limites_peticion` + `limitar_peticion()` para alta y reserva. |
| Errores | Tabla `errores` + `registrar_error()` para el navegador y las funciones. |
| Auditoría | Tabla `admin_auditoria` + trigger en `barberias`. |
| Cobro inicial | Trigger `fijar_cobro_inicial`: todo local nuevo nace `pendiente` con `proximo_pago`. |
| `crear_local` | Se revoca a `authenticated` (la web ya no lo usa). |
| Suspensión | `suspender_efectos` ya no banea la cuenta: se bloquea la escritura y se ocultan las páginas públicas, pero el dueño puede entrar a pagar. |
| Empleados | `es_dueno()`, `invitar_barbero()`, `quitar_barbero()` y políticas de ajustes solo para el dueño. |
| Reservas | `validar_hueco()` + `solicitar_cita()`/`mover_cita()`/`crear_cita()` validan horario, descanso y pasado. |
| Alta pública | Ya no crea el pedido de llaveros: lo crea el webhook al cobrar. |
| Local público | Devuelve `zona`. |

**Comprobación rápida** (SQL Editor):

```sql
select column_name from information_schema.columns
 where table_schema = 'public' and table_name = 'barberias'
   and column_name in ('nif','zona','direccion_fiscal');

select proname from pg_proc
 where proname in ('validar_hueco','crear_cita','limitar_peticion','invitar_barbero','es_dueno');
```

Deben aparecer las columnas y las funciones.

---

## 2. Limpiar los locales que ya existían

La migración **no** cambia los locales antiguos. Antes de abrir, revisa cuáles son demos y cuáles deben cobrar.

```sql
-- Locales que hoy no entran en el barrido de cobros
select id, nombre, slug, estado_cobro, proximo_pago, activo
  from barberias
 where proximo_pago is null
 order by creado_en;
```

Para cada uno, decide:

- **Cliente real:** poner `pendiente` y `proximo_pago = current_date - 1` (o la fecha que corresponda) para que entre en la escalera.
- **Demo/cortesía:** dejarlo fuera, pero con una nota y una fecha de revisión. No lo dejes sin decisión.

```sql
-- Ejemplo: activar el cobro de un local concreto
update barberias
   set estado_cobro = 'pendiente',
       proximo_pago = current_date - 1,
       nota_cobro  = 'Alta real; pendiente de primer cobro'
 where id = '<uuid>';
```

**Pedidos antiguos.** Revisa los pedidos creados antes de esta migración; el alta ya no los crea antes de pagar.

```sql
select p.id, p.barberia_id, b.nombre, p.cantidad, p.estado, p.origen, p.creado_en,
       b.estado_cobro, s.pago_estado
  from pedidos_llavero p
  join barberias b on b.id = p.barberia_id
  left join suscripciones s on s.barberia_id = b.id
 where p.estado = 'pedido'
 order by p.creado_en desc;
```

No envíes un pedido cuyo local no tenga pago (`pago_estado <> 'pagado'` y sin `marcar_pagado`). Cancela o deja en espera los que no correspondan.

**Datos fiscales.** Los locales antiguos no tienen NIF. Pídeselo a cada uno y guárdalo en Ajustes → Cumplimiento, o por SQL:

```sql
update barberias
   set nif = '<NIF>',
       razon_social = '<RAZÓN SOCIAL>',
       direccion_fiscal = '<DIRECCIÓN>',
       cp_fiscal = '<CP>',
       ciudad_fiscal = '<CIUDAD>'
 where id = '<uuid>';
```

Sin NIF, el checkout puede fallar con `nif_invalido` (es lo correcto: no se cobra con una factura rota).

---

## 3. Desplegar las funciones edge

Con la CLI autenticada, desde la raíz del repo:

```bash
npx supabase functions deploy stripe-checkout stripe-portal stripe-pausa stripe-recepcion
npx supabase functions deploy stripe-webhook --no-verify-jwt
```

Comprueba que los secrets están puestos:

```bash
npx supabase secrets list
```

Deben existir, como mínimo:

- `STRIPE_SECRET_KEY` (live)
- `STRIPE_PRICE_CUOTA` (25 €/mes)
- `STRIPE_PRICE_ALTA` (25 € primera mensualidad)
- `STRIPE_PRICE_LLAVERO` (2 €)
- `STRIPE_TAX_IVA` (tipo de IVA 21 %)
- `STRIPE_WEBHOOK_SECRET`
- `SITIO_URL=https://julex.app`
- `STRIPE_PORTAL_CONFIG` (opcional, pero recomendable)
- `STRIPE_PRICE_RECEPCION` o `config_secreta.stripe_price_recepcion` (complemento)

Si cambias una función y no el secreto, no hace falta reiniciar nada.

---

## 4. Stripe

1. **Webhook live** apuntando a:
   `https://<proyecto>.supabase.co/functions/v1/stripe-webhook`
   Eventos: `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `customer.subscription.paused`, `customer.subscription.resumed`, `invoice.paid`, `invoice.payment_failed`.
2. **Datos del emisor** en Stripe → Settings → Business details: nombre fiscal, NIF, dirección. Sin esto, la factura sale incompleta aunque el cliente tenga NIF.
3. **Facturas**: activa la emisión automática y revisa la serie/numeración con tu asesor.
4. **Portal de cliente**: configura "cancelar suscripción", "actualizar tarjeta" y "ver facturas".
5. **Tax rate**: el `STRIPE_TAX_IVA` debe ser el tipo del 21 % (no incluir el IVA en el precio; la web muestra 25 + 21 %).
6. **Precios**: comprueba que los tres IDs son los live y que la moneda es EUR.

---

## 5. Supabase Auth

En Authentication → URL Configuration:

- **Site URL:** `https://julex.app`
- **Redirect URLs:** `https://julex.app/nueva-clave` (y `http://localhost:5173/nueva-clave` solo para desarrollo).

En Authentication → Providers → Email:

- **Confirm email:** activado (la app no crea cuentas por registro directo; el alta las crea ya confirmadas).
- **SMTP:** configura un proveedor propio (Resend, Brevo, SES…). Sin SMTP, los correos de recuperación pueden no llegar o tardar.
- **Contraseña mínima:** 8.

En Authentication → Rate limits: deja los límites por defecto y añade los de la app (la migración ya limita altas y reservas por IP/teléfono).

**Registro público.** La app no lo necesita (el alta crea la cuenta). Si no lo usas, desactiva "Allow new users to sign up" en Authentication → Settings. Si lo dejas abierto, `crear_local` ya no permite crear un local gratis.

---

## 6. Cloudflare Pages

1. **Cabeceras.** `public/_headers` ya incluye HSTS, CSP, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy` y `COOP`. Se aplican en el siguiente despliegue.
2. **`www` → `julex.app`.** Crea una Bulk Redirect o una Redirect Rule en Cloudflare:
   - Si el host es `www.julex.app`, redirige 301 a `https://julex.app` conservando la ruta.
3. **Caché.** Purga la caché de Pages después del despliegue; el service worker sirve la navegación en red primero, pero conviene forzar.
4. **Comprueba** con `curl -sSI https://julex.app` que aparecen `content-security-policy`, `strict-transport-security` y `x-frame-options`.

---

## 7. Desplegar la web

El CI publica en cada push a `main`:

```bash
git add ...
git commit -m "Endurecimiento de producción: cobro, fiscalidad, reservas y empleados"
git push origin main
```

Antes de pulsar:

- `npm test` (364 comprobaciones: 38 + 88 + 238 de esquema).
- `npm run typecheck`.
- `npm run build`.
- `npm run sql:generar` y comprobar que `supabase/aplicar_todo.sql` está actualizado (el CI lo exige).

**Orden obligatorio:** migración → funciones → web. Si despliegas la web antes, `Ajustes` y `crear_cita` fallarán contra la base antigua.

---

## 8. Copias de seguridad y monitorización

### Copias

- Confirma el plan de Supabase. Para producción hacen falta copias diarias y, si es posible, PITR.
- Haz una **restauración de prueba** en un proyecto de staging y anota el resultado.
- Documenta RPO (cuánto dato puedes perder) y RTO (cuánto tardas en volver).
- La política de privacidad dice "copias de 30 días": ajústala al plan real o cambia el plan.

### Monitorización

- La tabla `errores` recoge errores del navegador (con límite por IP) y de `stripe-checkout`/`stripe-webhook`. El panel de administración muestra los últimos.
- Configura una alerta externa (Sentry, GlitchTip, UptimeRobot o una regla de Supabase) para:
  - `stripe-webhook` con 5xx.
  - `checkout.session.completed` sin suscripción creada.
  - `revisar_cobros` sin cambios cuando toca.
  - Caída de `https://julex.app`.
- Revisa `errores` y `admin_auditoria` una vez al día durante el piloto.

---

## 9. Pruebas de aceptación (una por una)

### Cobro

- [ ] Alta nueva: el local queda `pendiente`, sin pedido de llaveros.
- [ ] Checkout: 30,25 € (25 + 21 %).
- [ ] Pago con tarjeta propia: webhook recibido, suscripción creada, local `al_dia`, pedido de llaveros creado, factura con NIF.
- [ ] Segundo clic en "Activar pago" después de pagar: no se crea otra sesión; la UI dice "Pago recibido · activando".
- [ ] Pago repetido forzado: el servidor lo rechaza o lo marca como procesando; no se cobra dos veces.
- [ ] Alta abandonada: no hay pedido enviable.
- [ ] Local creado desde el admin: `pendiente` y entra en el barrido.
- [ ] `crear_local` con una cuenta normal: permiso denegado.

### Reservas

- [ ] Reserva en el pasado: rechazada (`hora_pasada`).
- [ ] Reserva a las 03:00: rechazada (`fuera_de_horario`).
- [ ] Reserva en descanso: rechazada (`en_descanso`).
- [ ] Reserva válida: se guarda a la hora correcta (Madrid/Canarias).
- [ ] Cita manual desde el panel: pasa por `crear_cita` y no se solapa.
- [ ] 30 reservas seguidas desde la misma IP: se cortan.

### Acceso y roles

- [ ] Recuperación de contraseña: llega el correo, el enlace abre `/nueva-clave`, se guarda la nueva.
- [ ] Empleado invitado: entra, ve cola/agenda/clientes, no ve Ajustes.
- [ ] Empleado llamando a `stripe-checkout`/`stripe-portal`/`stripe-pausa`: 403.
- [ ] Dueño: ve Ajustes y puede invitar/quitar empleados.
- [ ] Local suspendido: el dueño entra, ve el aviso, paga y se reactiva; no puede escribir mientras está suspendido.

### Legal y operación

- [ ] Factura con NIF del negocio y de JULEX, dirección, base, IVA y número.
- [ ] `https://julex.app` con HSTS/CSP/frame-ancestors.
- [ ] Datos fiscales editables en Ajustes.
- [ ] Descarga JSON del negocio desde Ajustes → Datos.
- [ ] `errores` y `admin_auditoria` con filas tras las pruebas.
- [ ] Copia de seguridad restaurada en staging.

---

## 10. Rollback

- **Base:** restaura la copia previa. La migración es aditiva, pero reemplaza funciones; si algo va mal, la restauración es la vía limpia.
- **Funciones:** vuelve a desplegar las versiones del commit anterior (`git show <commit>:supabase/functions/...`).
- **Web:** Cloudflare Pages guarda los despliegues; puedes volver al anterior desde el panel.
- **Datos:** no borres columnas nuevas durante el piloto; deja la migración aplicada.

---

## 11. Lo que sigue dependiendo de ti

- **NIF y dirección fiscal** de cada cliente: no se pueden inventar.
- **Stripe live**: precios, impuestos, webhook, portal y datos del emisor.
- **Supabase**: plan, copias, SMTP, `site_url` y redirect URLs.
- **Cloudflare**: `www`, caché y cabeceras.
- **Asesoría legal/fiscal**: factura, IVA, DPA y condiciones.
- **Llavero físico**: grabar un NTAG y probarlo en Android/iOS.
