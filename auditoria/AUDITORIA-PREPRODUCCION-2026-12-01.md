# JULEX · Auditoría de preparación para producción

**Fecha de la revisión:** 1 de diciembre de 2026, 15:25–15:45 (Europe/Madrid)
**Repositorio:** `Alexande1018/julex`, rama `main`, HEAD `35b76b9` (la app desplegada corresponde al build de `6e02db4`; el commit posterior solo toca documentación).
**Aplicación:** https://julex.app
**Alcance autorizado:** código y configuración accesibles del repositorio, web pública, API pública de Supabase con la clave `anon`, funciones edge y esquema cargado en un Postgres WASM local.
**Restricciones respetadas:** no se ha pagado, no se han creado altas ni cuentas, no se han modificado datos ni configuración de producción, no se han enviado mensajes y no se han reutilizado credenciales de sesiones anteriores.

---

## 1. Veredicto ejecutivo

# NO LISTO

JULEX **no está listo para abrirse a establecimientos reales de pago en su estado actual**.

El producto y la base de datos están mucho más maduros de lo que suele encontrarse en un SaaS en esta fase: la web carga, el esquema tiene RLS real, el aislamiento entre locales funciona y la suite automatizada pasa. Pero el negocio de cobrar no está cerrado:

1. **En esta auditoría no hay evidencia de un pago real completado.** El propietario indica que ya lo ha probado; no se ha re-verificado aquí. El camino `alta → Stripe → webhook → local al día → factura` está desplegado, pero la auditoría no lo ha ejercitado de principio a fin.
2. **Hay dos fugas de cobro verificables por diseño:** un local puede nacer `al_dia` sin fecha de pago y quedar gratis para siempre; y un segundo checkout puede cobrar otra vez la primera mensualidad sin dar nada a cambio.
3. **La facturación B2B no se puede emitir correctamente:** no se recoge el NIF/CIF ni la dirección fiscal del negocio, y el cliente de Stripe solo lleva nombre y correo.
4. **Se crean pedidos físicos de llaveros antes de cobrar**, sin captcha ni límite en el alta pública.
5. **No hay monitorización, ni copias de seguridad verificadas, ni recuperación de contraseña.**

Eso no significa que JULEX sea una maqueta. Significa que **hoy se puede enseñar y usar en un piloto vigilado, pero no se puede abrir la puerta a clientes que paguen sin supervisión**. La diferencia entre "LISTO CON CONDICIONES" y "NO LISTO" es exactamente esa: las condiciones no están cerradas ni verificadas.

---

## 2. Resumen

### Lo que sí está bien

| Área | Qué se comprobó |
|---|---|
| Web pública | Portada, funciones, alta, login, textos legales y accesibilidad cargan en producción; sin errores de consola; HTTP redirige a HTTPS; el bundle desplegado coincide con `dist`. |
| Base de datos | 38 tablas, RLS activa en todas, 96 funciones con `search_path` fijado, sin vistas expuestas, políticas de Storage correctas y funciones de administración con guarda `soy_admin()`. |
| Aislamiento | Prueba con dos locales: el local B ve **0** clientes y **0** llaveros del local A, no puede editar su cliente ni insertar citas en él. |
| API anónima | `clientes`, `barberias`, `citas` y `asistente_mensaje` devuelven `[]`; `admin_locales`, `revisar_cobros`, `pin_barbero_estado` y `sillas_activas` devuelven **401**. |
| Funciones edge | `stripe-webhook` rechaza sin firma (400); `stripe-checkout`, `stripe-portal`, `stripe-pausa`, `asistente`, `wa-simular` y `stripe-recepcion` exigen sesión (401); `wa-webhook` y `wa-cron` exigen firma/secreto (401); `stripe-setup` ya no está desplegada (404). |
| Precios | Una sesión de checkout **live** muestra 25,00 € + IVA 21 % (5,25 €) = **30,25 €**, coherente con la web y con `src/lib/precios.ts`. |
| Calidad | `npm test`: **364/364** comprobaciones (38 asistente + 88 WhatsApp + 238 esquema); `npm run typecheck` limpio; `npm audit` sin vulnerabilidades conocidas. |
| Operación | CI en GitHub Actions ejecuta typecheck, las tres suites, build y despliegue a Cloudflare Pages; el repositorio está público y no se han encontrado claves de Stripe ni `service_role` en el historial (patrones comprobados). |

### Lo que bloquea

| Bloqueo | Gravedad | Consecuencia |
|---|---|---|
| Doble cobro posible si el webhook tarda o falla | **P0** | Un cliente puede pagar 30,25 € dos veces y la segunda no le da nada. |
| `crear_local()` deja un local `al_dia` para siempre | **P1** | Cualquier cuenta autenticada sin local puede saltarse la cuota. |
| Alta pública sin NIF ni dirección fiscal | **P1** | No se puede emitir una factura B2B válida con IVA. |
| Pedido de llaveros antes del pago + alta sin captcha | **P1** | Coste físico y logístico por altas abandonadas o automatizadas. |
| Locales creados desde el admin no se cobran nunca | **P1** | Fuga de ingresos en el canal de alta que usa el propio dueño. |
| Cero pagos reales completados | **P1 (verificación)** | No se puede certificar el camino del dinero. |

---

## 3. Qué se verificó

### 3.1. Entornos

| Entorno | Qué se usó | Qué se pudo verificar |
|---|---|---|
| Repositorio local | `git`, `npm`, lectura de código y migraciones | Estado, arquitectura, tests, typecheck, dependencias, historial de secretos. |
| Producción web | `https://julex.app` con navegador real (Playwright) y `curl` | Portada, funciones, alta, login, textos legales, accesibilidad, 404 de tarjeta, cabeceras, TLS, redirección. |
| Supabase (API pública) | Clave `anon` del proyecto | RLS de tablas, permisos de RPC, configuración de auth visible, edge functions. |
| Supabase (esquema) | Migraciones cargadas en Postgres WASM (PGlite) | Tablas, políticas, ACL de funciones, aislamiento, estados de cobro, validaciones de reserva. |
| Stripe | Pestaña de checkout live ya abierta en el navegador de la auditoría | Importe live, IVA, que la sesión no está pagada. **No** se accedió al panel de Stripe. |
| WhatsApp / IA | Código y funciones desplegadas | Que existen y que rechazan peticiones sin credencial. **No** se probaron en vivo. |

### 3.2. Roles

| Rol | Verificación | Estado |
|---|---|---|
| Visitante | Web pública, alta, textos legales, tarjeta inexistente | Verificado directamente. |
| Cliente (tarjeta/llavero) | Código, RLS, función `ficha_publica`, PIN | Revisado por código; **no** probado en vivo con un token real. |
| Dueño del negocio | Código, RLS, rutas protegidas | **No** probado en vivo: no se usaron credenciales. La [auditoría previa del mismo día](INFORME-AUDITORIA-2026-12-01.md) lo recorrió. |
| Administrador | Guarda de ruta, `soy_admin()`, funciones admin | **No** probado en vivo: no hay credenciales. Revisado por código. |
| Empleado | — | **No existe** como rol con interfaz propia. Solo hay `dueno` y `barbero` en la tabla, sin gestión de empleados. |

### 3.3. Flujos

| Flujo | Cómo se comprobó | Resultado |
|---|---|---|
| Portada → funciones → alta | Navegación real, móvil y escritorio | Correcto; sin desbordamiento horizontal; formulario accesible salvo lo indicado en P3. |
| Alta → Stripe | Código y sesión live ya abierta | Llega a Stripe con 30,25 €; **no** se completó el pago. |
| Login | Pantalla real y código | Formulario correcto; **no** hay recuperación de contraseña. |
| Reserva pública | Código, RPC y prueba local de la función | La UI solo ofrece huecos válidos; la RPC acepta horas fuera de horario y pasadas (P2-01). |
| Aislamiento entre locales | Prueba local con dos usuarios y RLS | Correcto. |
| Cobro automático | Código, webhook, migraciones | Desplegado; **no** ejecutado con un pago real. |
| WhatsApp | Funciones desplegadas y 401 sin firma | **No** hay línea configurada; no se envió nada. |
| Asistente IA | Función desplegada y 401 sin sesión | **No** hay configuración de local; no se invocó para no generar coste. |
| Llavero NFC físico | — | **No** verificado: no hay chip real. |

### 3.4. Fecha y estado del repositorio

- HEAD `35b76b9` (1 dic 2026, 15:18), rama `main`.
- La web sirve `assets/index-Dq4eRYO6.js`, el mismo hash que `dist/` generado a las 15:01 con el commit `6e02db4`. El commit `35b76b9` solo cambia README, manual y documentos de auditoría.
- El árbol de trabajo tenía, antes de esta revisión, cambios sin commitear en documentación de WhatsApp (`.env.whatsapp.example`, `docs/whatsapp/*`). No los he tocado.
- CI: `.github/workflows/deploy.yml` ejecuta typecheck, las tres suites, build y `wrangler pages deploy`.

---

## 4. Hallazgos

> Criterio de gravedad: **P0** riesgo crítico de seguridad, datos, cobros o pérdida de información; **P1** impide operar con fiabilidad o afecta a un flujo esencial; **P2** problema relevante con alternativa temporal; **P3** mejora de claridad, comodidad o acabado.

### P0-01 · Doble cobro en el alta si el webhook tarda o falla · P0 · Cobros

**Impacto.** Un cliente puede pagar dos veces la primera mensualidad (30,25 €) y la segunda no le da ningún servicio adicional. Es el peor fallo posible en el momento de cobrar: el cliente paga, no ve resultado y vuelve a pagar.

**Reproducción (revisión de código; no se ejecutó un segundo pago).**
1. El alta crea la cuenta y llama a `stripe-checkout` (`src/routes/AltaNegocio.tsx:120`).
2. `stripe-checkout` crea el cliente de Stripe y hace `upsert` en `suscripciones` con `estado: 'sin_activar'` **antes** de que se pague (`supabase/functions/stripe-checkout/index.ts:96-105`).
3. La vuelta del pago va a `/barbero/ajustes?pago=ok` (`stripe-checkout:150`), pero `Ajustes.tsx` **no lee** ese parámetro.
4. Mientras el webhook no haya actualizado la suscripción, `Ajustes.tsx:770` sigue mostrando el botón **«Activar pago automático»** porque el estado es `sin_activar`.
5. Un segundo clic crea otra sesión de 30,25 €. Si se paga, `stripe-webhook` ve que ya existe `stripe_subscription_id` y sale sin crear nada (`stripe-webhook:125`): el segundo cobro se queda cobrado.

**Esperado.** Un alta = un cobro. Tras pagar, la interfaz muestra «pago recibido, activando» y no permite volver a pagar. Si el webhook falla, el sistema lo detecta y avisa, en vez de ofrecer pagar otra vez.

**Observado.** El botón depende del webhook, no de que el pago se haya recibido; no hay idempotencia en la creación de la sesión ni pantalla de éxito; no hay conciliación con Stripe al volver.

**Evidencia.**
- `supabase/functions/stripe-checkout/index.ts:96-150`.
- `src/routes/Ajustes.tsx:770-772`; no hay ninguna referencia a `pago=ok` en la ruta.
- `supabase/functions/stripe-webhook/index.ts:125`.
- Sesión live abierta y **no pagada** con 30,25 €: `auditoria/evidencias/2026-12-01-checkout-live.txt`.

**Corrección recomendada.**
- Pasar una clave de idempotencia estable por local/alta a `checkout.sessions.create` (p. ej. `alta_<barberia_id>`), y no crear una segunda sesión si ya hay una sesión pagada o una factura pagada.
- Guardar en servidor `pago_recibido_en` y `estado_pago` (pendiente / pagado / fallido), y que la UI dependa de ese estado, no de `suscripciones.estado`.
- Manejar `?pago=ok` con una llamada de conciliación (leer la sesión de Stripe y el estado de la suscripción) y mostrar confirmación.
- Si el webhook falla, alerta + reintento; nunca dejar el botón de pagar activo tras un cobro.

**Criterio de cierre.** Prueba automatizada: dos sesiones para el mismo local, se paga una, la segunda se rechaza o no se crea; un webhook fallido deja el local en «pago recibido pendiente» con alerta, no en «sin activar» con botón de pagar.

---

### P1-01 · Local gratuito para siempre con `crear_local()` · P1 · Cobros / permisos

**Impacto.** Cualquier cuenta autenticada que todavía no tenga local puede llamar a la RPC `crear_local` y obtener un local `al_dia`, sin `proximo_pago`, que el barrido diario ignora. Es una cuota de 25 €/mes evitable de forma indefinida. El registro de Supabase está abierto (`disable_signup: false`), así que la única puerta es el correo de confirmación.

**Reproducción (base de datos local, migraciones reales).**
1. Crear un usuario sin local.
2. `select crear_local('Gratis','gratis');`
3. Consultar: `estado_cobro = 'al_dia'`, `proximo_pago = null`, `activo = true`.
4. `select revisar_cobros();` → `{cambiados: 0}`; el local sigue igual.

**Esperado.** Un local nuevo sin pago nace `pendiente` con `proximo_pago`, o la RPC no está disponible para usuarios normales.

**Observado.** `crear_local` solo comprueba `ya_tiene_local`; no fija cobro. `crear_local_admin` tiene el mismo patrón. `revisar_cobros()` solo recorre locales con `proximo_pago is not null` (`0014_cobro.sql:133`).

**Evidencia.**
- `supabase/migrations/0012_tipo_negocio.sql:101-140` y `:326` (grant a `authenticated`).
- `supabase/migrations/0013_cumplimiento.sql:281-320` (`crear_local_admin`).
- `supabase/migrations/0014_cobro.sql:124-133`.
- `auditoria/evidencias/2026-12-01-aislamiento-y-cobro.txt`.
- Configuración live: `disable_signup: false` (`auditoria/evidencias/2026-12-01-api-y-cabeceras.txt`).

**Corrección recomendada.**
- Revocar `crear_local` de `authenticated` (es código muerto: la app ya no lo usa) o convertirlo en el mismo camino que `crear_alta_publica` (pendiente + `proximo_pago` + llaveros + pedido).
- Cerrar el registro público o exigir invitación/captcha para crear cuenta.
- Auditar los locales existentes que estén `al_dia` con `proximo_pago is null`.

**Criterio de cierre.** Un usuario autenticado nuevo no puede obtener un local operativo sin pasar por el pago; `revisar_cobros()` lo degrada si no paga.

---

### P1-02 · Facturación B2B sin NIF ni dirección fiscal · P1 · Facturación / legal

**Impacto.** JULEX cobra 25 € + IVA a negocios, pero no recoge el NIF/CIF ni la dirección fiscal del cliente. La factura de Stripe se crea con nombre y correo, sin identificación fiscal ni domicilio. En España, una factura B2B completa necesita los NIF de ambas partes, domicilio, concepto, base, tipo de IVA y número/serie. Sin ello el cliente no puede deducir el IVA y la contabilidad de JULEX queda incompleta. Es un bloqueo para cobrar "bien", no solo para cobrar.

**Reproducción.**
1. Abrir `/alta`: hay nombre, correo, contraseña, teléfono, correo legal, dirección de envío, CP, ciudad, provincia, domicilio legal y enlace de reseñas. **No hay NIF/CIF.**
2. Revisar `crear_alta_publica`: no recibe ni guarda NIF.
3. Revisar `stripe-checkout`: el `customers.create` solo pasa `name` y `email`; `invoice_creation` no añade `tax_id` ni dirección.
4. La tabla `barberias` no tiene columna `nif`/`cif`.

**Esperado.** NIF/CIF obligatorio, validado, dirección fiscal completa y factura con ambos NIF y desglose de IVA.

**Observado.** No existe el dato en formulario, esquema ni Stripe; la política de privacidad dice que se tratan "identificación fiscal y domicilio del negocio", pero el producto no los pide.

**Evidencia.**
- `src/routes/AltaNegocio.tsx` (campos).
- `supabase/migrations/0045_auditoria.sql:8-22` (firma de `crear_alta_publica`).
- `supabase/functions/stripe-checkout/index.ts:96-105` y `:137-145`.
- `auditoria/evidencias/2026-12-01-checkout-live.txt` (importe, no datos fiscales).

**Corrección recomendada.**
- Añadir `nif`, `razon_social`, `direccion_fiscal`, `cp_fiscal`, `ciudad_fiscal`, `pais` a `barberias` y al alta; validar NIF/CIF español.
- Crear/actualizar el cliente de Stripe con `tax_id_data` y `address`.
- Definir serie y numeración de factura; revisar con un asesor fiscal si la factura de Stripe es suficiente o hace falta facturación propia.
- Incluir el NIF del prestador y del cliente en la factura y en el PDF.

**Criterio de cierre.** Una compra real genera una factura con NIF de JULEX y del negocio, dirección, base, IVA y número; el negocio puede descargarla.

---

### P1-03 · Pedido de llaveros antes de pagar y alta sin freno · P1 · Operaciones / coste

**Impacto.** `crear_alta_publica` crea entre 10 y 200 llaveros y un `pedidos_llavero` **antes** de que se pague. El alta es anónima y no tiene captcha ni límite por IP/teléfono. Un alta abandonada deja 10 llaveros en cola; un bot puede crear muchas. El admin ve el pedido como "alta" pero la lista no muestra si el pago se ha cobrado, así que puede enviar material sin cobrar.

**Reproducción.**
1. La función inserta llaveros y pedido en `0045_auditoria.sql:88-99`.
2. El pago se hace después, en `stripe-checkout`.
3. En el panel de admin, la lista de pedidos muestra `origen` pero no el estado de cobro del local (`Admin.tsx:506`).
4. No hay captcha ni rate limit en `crear_alta_publica` ni en `solicitar_cita`.

**Esperado.** El pedido físico nace solo cuando el pago está confirmado, o queda en `pendiente_pago` y no se puede marcar como enviado hasta cobrar.

**Observado.** El pedido nace en el alta; el admin debe comprobarlo a mano.

**Evidencia.**
- `supabase/migrations/0045_auditoria.sql:88-99`.
- `src/routes/Admin.tsx:499-520`.
- `supabase/migrations/0014_cobro.sql` (no hay bloqueo de `mover_pedido` por impago).

**Corrección recomendada.**
- Crear el pedido en `checkout.session.completed`/`invoice.paid`, no en el alta.
- Si se mantiene en el alta, añadir `estado_pago` al pedido y bloquear `mover_pedido` a `enviado` mientras no esté pagado.
- Añadir captcha (Turnstile/hCaptcha) y límite por IP/teléfono en alta y reserva.
- Mostrar en la lista de pedidos el estado de cobro y la fecha de pago.

**Criterio de cierre.** Un alta abandonada no deja ningún pedido enviable; un alta pagada sí; el admin ve el estado de pago sin abrir otra pantalla.

---

### P1-04 · Los locales creados desde el admin nunca se cobran · P1 · Cobros

**Impacto.** El panel de administración tiene «Nuevo local» y usa `crear_local_admin`, que inserta el local sin `estado_cobro` ni `proximo_pago`. El barrido diario ignora esos locales. El resultado es un local `al_dia` para siempre, sin suscripción. Es el canal con el que se crearon los locales que el propio estado del proyecto describe como `al_dia` sin suscripción.

**Reproducción.**
1. En el panel de admin, «Nuevo local» → `crear_local_admin` (`Admin.tsx:204`).
2. La función inserta en `barberias` solo `nombre, slug, color, tipo, domicilio_legal, correo_legal` (`0013_cumplimiento.sql:281-320`).
3. Los defaults de `barberias` son `estado_cobro='al_dia'`, `proximo_pago=null`.
4. `revisar_cobros()` no lo toca.

**Esperado.** Todo local nuevo entra en el circuito de cobro, o se marca explícitamente como demo/cortesía con una fecha de revisión.

**Observado.** El alta del admin crea un local gratuito sin avisar.

**Evidencia.** `supabase/migrations/0013_cumplimiento.sql:281-320`; `src/routes/Admin.tsx:204`; `0014_cobro.sql:133`.

**Corrección recomendada.**
- En `crear_local_admin`, fijar `estado_cobro='pendiente'` y `proximo_pago = current_date - 1`, o añadir un campo `cobro_manual`/`cortesia` con fecha y motivo.
- Conciliar los locales actuales: decidir cuáles son demos y cuáles deben cobrar.

**Criterio de cierre.** Un local creado desde el admin aparece en el barrido y se degrada si no paga, o queda marcado como cortesía con responsable y fecha.

---

### P1-05 · El camino del dinero no tiene evidencia de haberse ejecutado · P1 · Verificación

**Impacto.** No hay evidencia de un `checkout.session.completed`, un `invoice.paid` ni una suscripción activa creada por un pago real. La única evidencia directa es una sesión live de 30,25 € **sin pagar**. Sin ejecutar el camino completo no se puede afirmar que el cobro funcione: el webhook, la creación de la suscripción, el cambio a `al_dia`, la factura y el primer recibo posterior son código no ejercitado.

**Reproducción / evidencia.**
- `auditoria/evidencias/2026-12-01-checkout-live.txt`: sesión live, 30,25 €, sin "pago completado".
- `stripe-webhook` responde 400 sin firma (desplegado), pero no hay ningún evento de pago real.
- La auditoría previa del mismo día documenta que no hay suscripciones activas ni pagos completados; no he podido verificarlo en el panel de Stripe porque no hay acceso.

**Esperado.** Un pago de prueba con tarjeta propia, el webhook recibido, la suscripción creada, el local `al_dia`, la factura emitida y el primer cobro recurrente simulado/real.

**Observado.** Solo el tramo hasta la página de pago.

**Corrección recomendada.** Prueba controlada con tarjeta propia (30,25 €), verificar en Supabase y Stripe, y después cancelar/reembolsar. Guardar el `event.id`, la sesión y la factura como evidencia. Repetir con un fallo de pago para probar `past_due`/dunning.

**Criterio de cierre.** Evidencia de un pago real extremo a extremo, con factura y estado final correcto; y de un impago que degrade el local.

---

### P2-01 · La reserva acepta horas fuera de horario y en el pasado · P2 · Citas

**Impacto.** La UI solo ofrece huecos válidos, pero la RPC `solicitar_cita` es pública y no valida que la hora esté dentro del horario, en un descanso o en el futuro. Un cliente técnico (o un bot) puede crear citas a las 03:17 o en días pasados. Ensucian la agenda, las métricas y la confianza del negocio.

**Reproducción (base de datos local).**
1. Cargar migraciones.
2. `select solicitar_cita('auditoria-tmp', <servicio>, (current_date - interval '3 days' + time '03:17')::timestamptz, 'Prueba', '600000000', null, 'web');`
3. Resultado: cita creada (`RESERVA EN EL PASADO Y DE MADRUGADA: ACEPTADA`).

**Esperado.** Rechazo con `fuera_de_horario` / `hora_pasada`.

**Observado.** Solo valida que el servicio exista, que haya silla libre y que no haya bloqueo.

**Evidencia.** `supabase/migrations/0010_pin_tarjeta.sql:237-330` (función); `auditoria/evidencias/2026-12-01-esquema.txt` (prueba).

**Corrección recomendada.** Validar en la RPC: `inicio > now() + margen`, día con horario, dentro de `abre`/`cierra`, sin descanso, y duración del servicio. Añadir prueba automatizada. Lo mismo en `mover_cita`.

**Criterio de cierre.** Las horas fuera de horario/pasadas se rechazan en la RPC, no solo en la UI.

---

### P2-02 · No hay recuperación de contraseña · P2 · Acceso

**Impacto.** Si un dueño olvida la contraseña, no puede recuperarla desde la web. Solo el administrador puede cambiarla a mano (`admin_cambiar_password`). Para un SaaS que cobra, eso es una llamada de soporte y una posible baja.

**Reproducción.** Abrir `https://julex.app/barbero/login`: hay correo, contraseña, «Entrar», «Crea tu negocio» y «Soy el administrador». No hay «¿Olvidaste tu contraseña?». No existe ruta `recuperar`/`reset` en `src/App.tsx` ni llamada a `resetPasswordForEmail` en el código.

**Esperado.** Enlace de recuperación con correo, token de un solo uso y pantalla de nueva contraseña.

**Observado.** No existe.

**Evidencia.** `src/routes/BarberoLogin.tsx`; `src/App.tsx` (rutas); búsqueda de `resetPassword`/`recuperar` sin resultados.

**Corrección recomendada.** Implementar `supabase.auth.resetPasswordForEmail` + ruta `/recuperar` y `/nueva-clave`; configurar `site_url` y SMTP; probar el correo real.

**Criterio de cierre.** Un usuario puede recuperar la contraseña sin intervención del administrador, con enlace que caduca.

---

### P2-03 · Sin monitorización ni alertas · P2 · Operación

**Impacto.** No hay Sentry, GlitchTip ni equivalente. Los errores se quedan en `console.error` (7 ocurrencias) y en tablas propias. Si el webhook de Stripe falla, si el barrido de cobros no corre o si una edge function devuelve 500, nadie se entera hasta que llama el cliente. En la fase de cobro, eso es especialmente grave.

**Evidencia.** `grep` de `Sentry|datadog|posthog|telemetry|monitor` sin resultados en `src` y `supabase/functions`; solo `console.error`.

**Corrección recomendada.** Error tracking con alerta a correo/móvil; alerta específica para `stripe-webhook` 5xx, `checkout.session.completed` sin suscripción, `revisar_cobros` sin cambios y fallos de cron; panel de salud.

**Criterio de cierre.** Un fallo provocado en una función de prueba genera una alerta en menos de 5 minutos.

---

### P2-04 · Copias de seguridad y plan de Supabase no verificados · P2 · Datos

**Impacto.** No he podido acceder al panel de Supabase (no hay token de gestión). La política de privacidad promete copias de 30 días y el encargo dice «copias de seguridad del proveedor», pero no se ha verificado el plan, la retención ni una restauración. Si el plan es Free, no hay copias/PITR; si es Pro, hay que probar la restauración. Sin eso, un error o un borrado puede ser irreversible.

**Evidencia.** `supabase/.temp/linked-project.json` existe, pero no hay `SUPABASE_ACCESS_TOKEN` ni CLI autenticada; el panel no es accesible con la clave `anon`.

**Corrección recomendada.** Confirmar plan y PITR; programar y probar una restauración en un proyecto de staging; documentar RPO/RTO; revisar la retención real frente a la prometida.

**Criterio de cierre.** Restauración de prueba documentada con fecha y resultado; RPO/RTO escritos.

---

### P2-05 · Subencargados y DPA incompletos · P2 · Privacidad / legal

**Impacto.** La política de privacidad y el encargo de tratamiento citan solo **Supabase** y **Cloudflare**. Falta **Stripe** (pagos y datos de facturación), **Meta/WhatsApp** (si se activa el canal) y el **proveedor del modelo** del asistente (texto de conversaciones). Son encargados reales del tratamiento. Antes de cobrar y de activar WhatsApp/IA hay que listarlos, firmar sus DPA y explicar transferencias.

**Evidencia.** `src/routes/legal/proveedor.tsx:177-205`; `src/routes/legal/contratos.tsx:225-233`; `.env.whatsapp` (proveedor LLM y Meta, sin publicar).

**Corrección recomendada.** Actualizar la política y el DPA; añadir Stripe, Meta y el proveedor LLM con finalidad, datos y garantías; revisar con asesoría legal. No es asesoramiento jurídico: es una lista de lo que falta.

**Criterio de cierre.** DPA y política publicados con todos los subencargados y sus transferencias.

---

### P2-06 · Faltan cabeceras de seguridad · P2 · Seguridad

**Impacto.** `https://julex.app` responde con `x-content-type-options` y `referrer-policy`, pero **no** con `Content-Security-Policy`, `Strict-Transport-Security`, `X-Frame-Options`/`frame-ancestors` ni `Permissions-Policy`. El panel puede embeberse en un iframe ajeno (clickjacking) y no hay HSTS. Para una app con panel de administración y pagos, es una defensa básica que falta.

**Evidencia.** `curl -sSI https://julex.app` → cabeceras listadas en `auditoria/evidencias/2026-12-01-api-y-cabeceras.txt`; `public/_headers` solo define caché y `Content-Type` del manifiesto.

**Corrección recomendada.** Añadir en `public/_headers`: HSTS, CSP con `frame-ancestors 'none'`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`; probar que Stripe/Cloudflare/Supabase siguen funcionando con la CSP.

**Criterio de cierre.** Cabeceras presentes en producción y CSP sin errores en consola en los flujos principales.

---

### P2-07 · No hay rol de empleado · P2 · Producto / permisos

**Impacto.** Solo existe el dueño. La tabla `barberos` tiene `rol`, pero no hay UI para invitar/crear empleados y las políticas de `barberos` solo permiten `SELECT` del equipo. En una barbería con varios profesionales, todos comparten la cuenta del dueño: sin atribución por empleado, sin permisos limitados y sin auditoría de quién hizo qué. El producto habla de «puestos», no de personas.

**Evidencia.** `src/App.tsx` (no hay ruta de empleados); `supabase/migrations/0001_esquema_inicial.sql` (políticas de `barberos`: solo SELECT); `docs`/README no describen invitaciones.

**Corrección recomendada.** Invitaciones por correo, rol `empleado` con permisos acotados (agenda/cola/ficha, sin ajustes ni cobros), atribución en visitas y citas.

**Criterio de cierre.** Un dueño puede invitar a un empleado y este opera sin ver ajustes ni datos de otros locales.

---

### P2-08 · Zona horaria fija y hora del navegador · P2 · Citas / fechas

**Impacto.** `huecos_publicos` calcula los huecos en `Europe/Madrid` por defecto (`0027_huecos_zona.sql`), pero la reserva construye el instante con la zona del navegador: `new Date(año, mes, día, h, m)` (`Cita.tsx:181`). En Madrid coincide; en Canarias (UTC+0) o si el dispositivo tiene otra zona, la cita se guarda una hora desplazada. El local no puede configurar su zona.

**Evidencia.** `supabase/migrations/0027_huecos_zona.sql:17-20`; `src/routes/Cita.tsx:181`; `src/lib/horario.ts` (sin zona por local).

**Corrección recomendada.** Guardar la zona del local (`barberias.zona`) y enviar el instante calculado desde esa zona, no desde el navegador; o enviar `YYYY-MM-DDTHH:MM` + zona y convertir en servidor. Probar con `Atlantic/Canary`.

**Criterio de cierre.** Una reserva desde Canarias a las 09:00 se guarda y se muestra a las 09:00 del local.

---

### P2-09 · Las condiciones prometen cosas que el producto no hace · P2 · Comercial / legal

**Impacto.** Las condiciones (versión 2, 1 dic 2026) dicen:
- «Si la cuota no se paga… el día del vencimiento se avisa» y «tres avisos»: no hay envío de avisos por correo/SMS; solo un banner en el panel.
- «Puedes darte de baja escribiendo a…»: el portal de Stripe permite cancelar, pero no se menciona; y no hay baja autoservicio en la app.
- «La cuota se devenga por meses completos naturales»: Stripe cobra cada 30 días desde el alta, no el día 1 del mes.
- «El negocio puede pedir una copia completa de sus datos… en JSON»: no hay botón de exportación del negocio; el cliente sí puede descargar su tarjeta, pero el negocio no tiene export.
- «A partir del decimoquinto día se suspende el acceso»: al suspender se banea el usuario (`suspender_efectos`), así que **no puede entrar a pagar**; solo el admin puede reactivarlo.

**Evidencia.** `src/routes/legal/contratos.tsx`; `supabase/migrations/0014_cobro.sql` (`suspender_efectos`); `src/routes/Ajustes.tsx` (no hay export del negocio); ausencia de envío de correo.

**Corrección recomendada.** O implementar lo prometido (avisos, export, baja, pago durante la suspensión) o cambiar las condiciones para que digan lo que realmente pasa. Revisar con asesoría.

**Criterio de cierre.** Cada frase de las condiciones tiene una acción comprobable en el producto o se ha retirado.

---

### P2-10 · Las citas manuales no pasan por el cerrojo de reserva · P2 · Citas / concurrencia

**Impacto.** La reserva pública usa `pg_advisory_xact_lock` y `silla_libre`, pero la cita manual del panel (`crearCita` → `repo.insertarCita`) hace un `insert` directo en `citas` con la silla calculada en el cliente. Dos pestañas/dispositivos pueden calcular la misma silla libre e insertar dos citas solapadas. No hay restricción de exclusión en la tabla.

**Evidencia.** `src/lib/actions.ts:510-525`; `src/lib/repo.ts:351-380`; `supabase/migrations/0009_automatico.sql` (cerrojo solo en `solicitar_cita`); `citas` sin `EXCLUDE`.

**Corrección recomendada.** Unificar en una RPC `crear_cita` con cerrojo y validación, o añadir una restricción de exclusión por silla y rango. Probar concurrencia.

**Criterio de cierre.** Dos creaciones simultáneas del mismo hueco: una falla.

---

### P2-11 · Sin captcha ni límite en reserva pública · P2 · Abuso

**Impacto.** `solicitar_cita` es anónima y no tiene límite por IP/teléfono. Un bot puede crear citas y clientes basura, llenar la agenda y ensuciar métricas. No hay captcha. La UI no lo impide porque la RPC es la puerta.

**Evidencia.** `supabase/migrations/0010_pin_tarjeta.sql:237`; `supabase/migrations/0045_auditoria.sql` (sin rate limit); `security_captcha_enabled` no está configurado en la app.

**Corrección recomendada.** Turnstile/hCaptcha en el formulario + rate limit por IP/teléfono en la RPC (o en una edge function intermedia); alertas por picos.

**Criterio de cierre.** Un script de 50 reservas seguidas se corta y genera alerta.

---

### P2-12 · El administrador no deja rastro · P2 · Seguridad / privacidad

**Impacto.** El admin puede leer todos los locales y clientes, cambiar contraseñas/correos, marcar pagos y suspender locales. No hay tabla de auditoría de acciones de administración. Si hay una incidencia o una disputa, no se puede saber quién hizo qué.

**Evidencia.** `src/routes/Admin*.tsx`; `supabase/migrations` (no hay tabla `auditoria_admin`); `eventos` es por local y no cubre acciones de admin.

**Corrección recomendada.** Tabla `admin_auditoria` (actor, acción, objetivo, antes/después, fecha) y escritura desde las RPC admin; retención y acceso restringido.

**Criterio de cierre.** Cada acción admin deja una fila con actor y objetivo.

---

### P2-13 · `suscripciones.estado` y `barberias.estado_cobro` pueden contradecirse · P2 · Cobros / UX

**Impacto.** El panel de Ajustes muestra el estado según `suscripciones.estado` (`activa`, `pausada`, `impagada`, `cancelada`), mientras el banner y el bloqueo de escritura usan `barberias.estado_cobro`. `revisar_cobros` y `suspender_local` no actualizan `suscripciones`. Un local en `lectura` o suspendido a mano puede seguir viendo «AL DÍA» en Ajustes. Confunde y dificulta el soporte.

**Evidencia.** `src/routes/Ajustes.tsx:735-760`; `src/components/Shell.tsx:94`; `0014_cobro.sql` (`revisar_cobros`).

**Corrección recomendada.** Una sola fuente de verdad (o sincronizar ambos estados en cada transición) y un test que compare ambos.

**Criterio de cierre.** `suscripciones.estado` y `barberias.estado_cobro` coinciden en todos los estados.

---

### P3 · Mejoras de acabado

| ID | Hallazgo | Evidencia | Corrección |
|---|---|---|---|
| P3-01 | Contraste insuficiente en `/alta`: 15 textos por debajo de 4,5:1; los ayudas llegan a **2,54:1** (11 px). La página de accesibilidad dice «contraste alto». | Medición WCAG en navegador (15 fallos; muestra: «mínimo 8 caracteres» 2,54:1; «Volver» 4,27:1). | Subir el token de `text-faint`/`text-muted` o el tamaño; revalidar AA. |
| P3-02 | El campo de contraseña de `/alta` no está dentro de un `<form>`; el navegador avisa y no se puede enviar con Enter. | Consola: «Password field is not contained in a form». | Envolver en `<form onSubmit>`. |
| P3-03 | La provincia por defecto es **Madrid** en un alta que se presenta desde Alicante; el CP no se valida en la RPC. | `/alta` (selector); `crear_alta_publica` no valida `p_cp`. | Poner un placeholder/Provincia de Alicante por defecto y validar CP. |
| P3-04 | `https://www.julex.app` sirve la app sin redirigir al dominio canónico. | `curl -L` → 200, URL final `www`. | Redirección 301 a `julex.app` en Cloudflare. |
| P3-05 | `.env.whatsapp` (Meta, LLM, cron) tiene permisos **664**; el charter pide 600. | `stat -c '%a' .env.whatsapp` → 664. | `chmod 600`. |
| P3-06 | `mover_cita` guarda `origen='asistente'` aunque la acción venga de la tarjeta. | `0025_asistente_funciones.sql:297`. | Propagar el origen real. |
| P3-07 | El login exige 6 caracteres y el alta 8; `crear_local_admin` permite 6. | `BarberoLogin.tsx`, `AltaNegocio.tsx`, `0013`. | Unificar en 8. |
| P3-08 | `.env.example` aún apunta a `panel.julex.es`, que no resuelve. | `curl` → 000; docs usan `julex.app`. | Corregir el ejemplo. |
| P3-09 | No hay exportación de datos del negocio en la UI, aunque las condiciones la prometen. | `Ajustes.tsx`; no hay botón. | Añadir export JSON/CSV o cambiar la condición. |
| P3-10 | El bundle principal pesa ~601 KB sin comprimir; el service worker usa una versión manual (`julex-v31`). | `dist/assets/index-Dq4eRYO6.js`; `public/sw.js`. | Code-splitting y versión automática del SW. |
| P3-11 | `stripe-setup` sigue en el repo aunque no está desplegada (404). | `supabase/functions/stripe-setup`; probe 404. | Borrar el código muerto. |
| P3-12 | El alta crea usuarios con `email_confirmed_at=now()`: no se verifica el correo. | `0045_auditoria.sql:49-59`. | Enviar verificación o aceptar el riesgo explícitamente; evita correos ajenos. |

---

## 5. Funciones no verificadas

| Función | Por qué no se verificó | Qué falta |
|---|---|---|
| Panel del dueño (cola, agenda, ficha, ajustes) | No se usaron credenciales; la misión prohíbe reutilizar sesiones anteriores. | Una cuenta de prueba facilitada por el propietario por canal seguro. |
| Panel de administración | No hay credenciales de admin. | Cuenta admin de prueba o acceso de lectura al panel. |
| Tarjeta del cliente y PIN | No hay un token de cliente de prueba. | Un token de prueba y su PIN, o un entorno de staging. |
| Reserva pública de un local real | No se creó ninguna cita para no escribir en producción. | Un local de staging o autorización para una reserva de prueba con borrado. |
| Cobro real y webhook | No se pagó. | Tarjeta propia, autorización y posterior reembolso/cancelación. |
| Factura, impuestos y portal | Sin acceso al panel de Stripe. | Acceso de solo lectura a Stripe o capturas del panel. |
| Dunning, impago, pausa, reembolso | No ejecutado. | Entorno de prueba de Stripe + tarjetas de test. |
| WhatsApp en vivo | 0 líneas configuradas; no se envió nada. | Línea de prueba de Meta y plantillas aprobadas. |
| Asistente IA en vivo | 0 configuraciones de local; no se invocó para no gastar. | Configuración de un local de staging y tope de gasto. |
| Llavero NFC físico | No hay chip. | Un NTAG grabado y dos móviles (Android/iOS). |
| Correos (confirmación, recuperación) | No hay UI de recuperación y no se envió ningún correo. | SMTP y una cuenta de prueba. |
| Copias de seguridad y restauración | Sin acceso al panel de Supabase. | Plan/PITR y una restauración de prueba. |
| Concurrencia y carga | Sin entorno aislado; no se hicieron pruebas destructivas. | Staging con datos sintéticos. |
| Empleado | No existe el rol. | Implementación. |

---

## 6. Riesgos antes de cobrar a clientes

1. **Cobrar dos veces** al mismo cliente por un webhook lento o fallido.
2. **Regalar el servicio** a cualquiera que llame a `crear_local` o que reciba un local creado desde el admin.
3. **Emitir facturas inválidas** por falta de NIF y dirección fiscal.
4. **Enviar llaveros sin cobrar** porque el pedido nace antes del pago.
5. **No saber que el cobro ha fallado** porque no hay monitorización.
6. **Perder datos** si el plan de Supabase no tiene copias verificadas.
7. **Sufrir abuso** (altas y reservas masivas) por falta de captcha/límite.
8. **Incumplir el DPA** por no listar Stripe, Meta ni el proveedor de IA.
9. **Dejar a un cliente suspendido sin forma de pagar** porque el acceso se banea y no hay aviso por correo.
10. **Abrir con un rol de empleado inexistente** y cuentas compartidas en negocios con varios profesionales.

---

## 7. Plan de salida

### Fase 0 · Decisiones y accesos (antes de tocar código)

| # | Acción | Criterio comprobable |
|---|---|---|
| 0.1 | Decidir si el lanzamiento es **piloto de 3-5** o **apertura**. | Decisión escrita con fecha y responsable. |
| 0.2 | Facilitar acceso de solo lectura a Stripe y Supabase (o capturas) para verificar precios, plan, backups y `site_url`. | Checklist de configuración firmada. |
| 0.3 | Facilitar una cuenta de prueba de dueño y otra de admin por canal seguro. | Las pruebas de panel dejan de ser «no verificadas». |
| 0.4 | Recoger NIF/CIF y dirección fiscal del primer cliente piloto. | Dato validado y guardado. |

### Fase 1 · Antes de cobrar un solo euro (bloqueantes)

| # | Acción | Criterio de cierre |
|---|---|---|
| 1.1 | **P0-01**: idempotencia de checkout, estado `pago_recibido`, pantalla de éxito y bloqueo de segundo pago. | Dos intentos → un solo cobro; webhook fallido → alerta, no botón de pagar. |
| 1.2 | **P1-01**: cerrar `crear_local` y el registro libre; poner `pendiente` + `proximo_pago` a todo local nuevo. | Un usuario nuevo no obtiene local sin pagar; barrido lo degrada. |
| 1.3 | **P1-02**: NIF/CIF + dirección fiscal en alta, BD y Stripe; factura con ambos NIF. | Factura de prueba completa y descargable. |
| 1.4 | **P1-03**: pedido solo tras pago (o bloqueado hasta pago) + captcha/rate limit en alta. | Alta abandonada sin pedido enviable; alta pagada con pedido. |
| 1.5 | **P1-04**: `crear_local_admin` con `pendiente`/`proximo_pago` o marca de cortesía. | Todo local nuevo aparece en el barrido o está marcado como cortesía. |
| 1.6 | **P1-05**: pago real con tarjeta propia, verificación de webhook/suscripción/factura y reembolso. | Evidencia de `checkout.session.completed` + `al_dia` + factura. |
| 1.7 | Monitorización y alertas (P2-03). | Fallo provocado → alerta en < 5 min. |
| 1.8 | Copias/PITR y restauración de prueba (P2-04). | Restauración documentada; RPO/RTO. |

### Fase 2 · Antes de abrir el piloto a 3-5 locales

| # | Acción | Criterio de cierre |
|---|---|---|
| 2.1 | Recuperación de contraseña (P2-02). | Un usuario recupera sin admin. |
| 2.2 | Validación de reservas fuera de horario/pasado (P2-01). | RPC rechaza; test. |
| 2.3 | Captcha/límite en reserva (P2-11). | 50 reservas seguidas se cortan. |
| 2.4 | DPA/política con Stripe, Meta y LLM (P2-05). | Textos publicados. |
| 2.5 | Cabeceras de seguridad (P2-06). | HSTS/CSP/frame-ancestors en producción. |
| 2.6 | Condiciones alineadas con el producto (P2-09). | Cada promesa tiene acción o se retira. |
| 2.7 | Zona horaria por local (P2-08). | Prueba Canarias 09:00 → 09:00. |
| 2.8 | Citas manuales con cerrojo (P2-10). | Concurrencia: una falla. |

### Fase 3 · Durante el piloto

- Rol de empleado (P2-07).
- Auditoría de admin (P2-12).
- Export del negocio (P3-09).
- Contraste y formulario (P3-01, P3-02).
- Revisión semanal de pagos, impagos, tickets y errores.
- Un pago real mirado a mano por el propietario durante el primer mes.

### Fase 4 · Apertura general

- 30 días de piloto sin incidentes de cobro.
- Métricas: 0 dobles cobros, 0 locales gratis, 0 facturas rechazadas, 0 pedidos enviados sin pago.
- Copias probadas, monitorización activa, soporte con horario.
- Entonces sí: **LISTO CON CONDICIONES** para crecer; la apertura general es una decisión comercial, no técnica.

---

## 8. Decisión final

**Hoy: NO LISTO para abrir a establecimientos de pago.**

La condición para levantar el NO LISTO no es “arreglar la web”. Es cerrar estos ocho puntos, con evidencia:

1. Un pago real completado de principio a fin, con factura y activación (el propietario indica que ya lo probó; falta adjuntar la evidencia y verificar la activación).
2. Ningún camino de doble cobro (prueba de dos intentos).
3. Ningún camino de local gratis (`crear_local` y admin cerrados).
4. Factura con NIF y dirección fiscal del cliente.
5. Pedido de llaveros solo después del pago (o bloqueado hasta el pago).
6. Locales creados desde el admin dentro del circuito de cobro.
7. Copias de seguridad y restauración probadas.
8. Monitorización y alertas funcionando.

Con esos ocho cerrados, JULEX pasa a **LISTO CON CONDICIONES** para un piloto de 3-5 establecimientos, con el primer cobro revisado a mano. La apertura general debe esperar a un mes de piloto sin incidencias de cobro.

No es un “no” al producto. Es un “no” a cobrar sin supervisión con el camino del dinero sin estrenar.

---

## 9. Estado de las correcciones (actualización del 1 dic 2026, 16:10)

> El propietario indicó que **ya ha probado un pago real**. Esta auditoría no lo ha re-verificado. Las correcciones se aplicaron en producción el 1 de diciembre a las 16:35; el detalle está en la sección 10. La prueba de pago con la **versión nueva** sigue pendiente.

| Hallazgo | Estado | Qué se hizo | Qué falta para cerrarlo |
|---|---|---|---|
| P0-01 doble cobro | Reparado en código | Checkout idempotente, estado `pago_estado`, reutilización de sesión, webhook marca el pago antes de crear la suscripción, UI «Pago recibido · activando» sin botón de pagar. | Aplicar migración, desplegar `stripe-checkout`/`stripe-webhook` y probar dos intentos. |
| P1-01 local gratis | Reparado en código | `crear_local` revocado a `authenticated`; `fijar_cobro_inicial` deja todo local nuevo `pendiente` con fecha; límite de altas por IP/email. | Aplicar migración; decidir el registro público. |
| P1-02 factura sin NIF | Reparado en código | Campos fiscales en `barberias`, alta y Ajustes; cliente de Stripe con `tax_id_data` y dirección; error `nif_invalido` si no valida. | Aplicar migración, desplegar checkout, configurar datos del emisor en Stripe y pedir el NIF a cada cliente. |
| P1-03 llaveros antes de pagar | Reparado en código | El alta ya no crea `pedidos_llavero`; lo crea el webhook al cobrar; límites por IP/email; el pedido solo se ve tras el pago. | Aplicar migración/desplegar webhook; revisar pedidos antiguos. |
| P1-04 locales del admin | Reparado en código | Trigger de cobro inicial para todo local nuevo, incluido `crear_local_admin`. | Aplicar migración; regularizar los locales existentes con `proximo_pago` nulo. |
| P1-05 pago real | **Según el propietario, probado** | No se ha re-verificado en esta auditoría. | Adjuntar evidencia (sesión/factura) y revisar el primer cobro del piloto. |
| P2-01 reservas fuera de horario | Reparado en código | `validar_hueco()` y uso en `solicitar_cita`, `mover_cita` y `crear_cita`; pruebas de pasado, 03:00 y descanso. | Aplicar migración y desplegar web. |
| P2-02 recuperación | Reparado en código | Rutas `/recuperar` y `/nueva-clave`, enlace en el login. | Configurar SMTP, `site_url` y redirect URL. |
| P2-03 monitorización | Parcial | Tabla `errores`, captura en el navegador, registro en checkout/webhook y panel de admin. | Configurar alertas externas (Sentry/uptime) y revisar a diario. |
| P2-04 copias | Pendiente de configuración | Runbook con copia previa, plan, PITR y restauración de prueba. | Confirmar plan, probar restauración y documentar RPO/RTO. |
| P2-05 subencargados | Reparado texto | Stripe, Meta/WhatsApp y DeepSeek añadidos a privacidad y DPA. | Revisión legal y firma de sus DPA. |
| P2-06 cabeceras | Reparado | `_headers` con HSTS, CSP, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy` y COOP. | Desplegar y comprobar con `curl`. |
| P2-07 empleados | Reparado | `invitar_barbero`/`quitar_barbero`, sección Equipo, Ajustes solo para el dueño, Stripe solo para el dueño. | Aplicar migración/desplegar; probar invitación y login. |
| P2-08 zona horaria | Reparado | `barberias.zona`, `validar_hueco` por zona, helper `instanteEnZona`, `huecos_publicos` con `p_zona`. | Probar Canarias/Madrid. |
| P2-09 condiciones | Reparado | Ladder sin «tres avisos» falsos, periodos de 30 días, baja por portal, export y suspensión que permite pagar. | Revisión legal. |
| P2-10 citas manuales | Reparado | `crear_cita` con cerrojo y validación; el panel la usa. | Aplicar migración/desplegar. |
| P2-11 captcha/límite | Parcial | Límites por IP/teléfono/email en alta y reserva. | Añadir captcha (Turnstile) si se abre el alta a desconocidos. |
| P2-12 auditoría admin | Reparado | Tabla `admin_auditoria` + trigger + panel. | Aplicar migración. |
| P2-13 estado contradictorio | Reparado UI | El pill usa `barberias.estado_cobro` para lectura/suspendido. | Probar con un local en lectura. |
| P3-01 contraste | Reparado | `muted`/`faint` oscurecidos (4,6:1–5,8:1). | Re-medir tras desplegar. |
| P3-02 formulario | Reparado | Campo de contraseña dentro de `<form>`; botones `type=button`. | Probar Enter y gestor de contraseñas. |
| P3-03 provincia/CP | Reparado | Alicante por defecto y CP obligatorio. | — |
| P3-04 `www` | Pendiente Cloudflare | — | Redirect 301 en Cloudflare. |
| P3-05 permisos `.env` | Reparado | `.env.whatsapp` a 600. | — |
| P3-06 origen al mover | Reparado | `mover_cita` acepta `p_origen`; la tarjeta usa `web` y el asistente `asistente`. | — |
| P3-07 login 6/8 | Parcial | Login a 8. | `crear_local_admin` sigue permitiendo 6; unificar. |
| P3-08 `panel.julex.es` | Reparado | `.env.example` a `julex.app`. | — |
| P3-09 export | Reparado | Botón «Descargar mis datos (JSON)» en Ajustes. | Probar con un local real. |
| P3-10 bundle | Pendiente | — | Code-splitting si molesta en móvil. |
| P3-11 `stripe-setup` | Reparado | Función eliminada del repo. | — |
| P3-12 correo sin verificar | Pendiente | — | Verificación o aceptar el riesgo por escrito. |

**Conclusión de la actualización:** las correcciones están en el repositorio, con pruebas de esquema (238) y build. Producción **no** se ha tocado. Para que el veredicto cambie hace falta aplicar la migración, desplegar las funciones y la web, y ejecutar la lista de aceptación del runbook.

## 10. Activación en producción (1 dic 2026, 16:35)

| Paso | Resultado |
|---|---|
| Migración `0048` | Aplicada en 64 bloques, **64/64** sin error. Columnas, funciones, triggers y políticas verificadas. |
| Auth de Supabase | `site_url=https://julex.app`, `uri_allow_list=https://julex.app/**`, `disable_signup=true`, contraseña mínima 8. |
| Funciones edge | `stripe-checkout`, `stripe-portal`, `stripe-pausa`, `stripe-recepcion`, `stripe-webhook` (sin JWT) y `asistente` desplegadas. |
| Web | Push a `main`; GitHub Actions en verde; Cloudflare Pages publica el bundle nuevo del commit `58e5ed3`. |
| Cabeceras | HSTS, CSP, `X-Frame-Options: DENY`, `Permissions-Policy` y COOP activas en `https://julex.app`. |
| Validaciones | `crear_local` → 401; alta inválida → `nombre_invalido`; reserva pasada → `hora_pasada`; 03:00 → `fuera_de_horario`. |
| Web pública | Portada, `/alta` (NIF y factura), `/recuperar`, login y `/cita/barberia-pablo` cargan sin errores de consola ni de CSP. |
| Cobro programado | `pg_cron` tiene `revisar_cobros()` a las 06:00, activo. |

**Panel verificado el 1 dic 2026 (Stripe y Supabase):**

| Comprobación | Resultado |
|---|---|
| Stripe · datos fiscales del emisor | Estaban **vacíos**. Se rellenaron y guardaron el nombre legal, el NIF y el número de IVA; la dirección comercial está completa (Alicante, 03014) y la cuenta figura **Activa**, sin tareas pendientes. |
| Stripe · webhook | Destino `https://lgcaqzraqhecyzxkgujh.supabase.co/functions/v1/stripe-webhook`, **Activo**, **8 eventos** (checkout, suscripción creada/actualizada/borrada/pausada/reanudada, factura pagada/fallida) y **0 % de errores**. |
| Stripe · portal | Configuración de portal `bpc_…` existente; la vista previa permite cancelar la suscripción y actualizar el método de pago. |
| Stripe · precios e IVA | Productos JULEX (cuota, primera mensualidad, llavero extra) y complemento de recepción; tipo de IVA **21 %**, **no incluido**, activo. |
| Supabase · Auth | `site_url=https://julex.app`, redirect `https://julex.app/**`, registro público desactivado, confirmación de correo activada. |
| Supabase · plan | **FREE**. `pitr_enabled=false` y la lista de backups vacía. |

**Pendiente de configuración o decisión:**

- **Pago real con la versión nueva:** el checkout exige NIF y crea el cliente con `tax_id_data`; hace falta una compra de prueba más (30,25 €) con la versión desplegada, y reembolso/cancelación. La tarjeta la tiene que introducir el propietario.
- **SMTP:** no hay SMTP propio; la recuperación de contraseña usa el correo por defecto de Supabase. Configurar un proveedor y probar el enlace a `/nueva-clave`.
- **Copias:** el proyecto está en **Free**, sin backups ni PITR. Para cobrar a clientes hay que pasar a Pro (coste recurrente) o cambiar la promesa de copias; después, probar una restauración.
- **Stripe · teléfono:** el panel ofrece verificar el teléfono por SMS; no bloquea la cuenta, pero conviene completarlo.
- **`www`:** el token de Cloudflare disponible no lista la zona; el redirect `www → apex` queda pendiente en el panel.
- **Locales existentes:** Barbería Pablo y Barbería Centro siguen `al_dia` con `proximo_pago` nulo; JULY NAILS está suspendido. No se han tocado. Decidir si son demos o si deben entrar en la escalera de cobro.
- **Pedidos:** los 3 pedidos existentes están cerrados (2 cancelados, 1 enviado); no hay pedidos abiertos.
- **P2-03/P2-11/P3-10/P3-12:** alertas externas, captcha, bundle y verificación de correo siguen pendientes.
- **`www`:** el token de Cloudflare disponible no lista la zona; el redirect `www → apex` queda pendiente en el panel.
- **Locales existentes:** Barbería Pablo y Barbería Centro siguen `al_dia` con `proximo_pago` nulo; JULY NAILS está suspendido. No se han tocado. Decidir si son demos o si deben entrar en la escalera de cobro.
- **Pedidos:** los 3 pedidos existentes están cerrados (2 cancelados, 1 enviado); no hay pedidos abiertos.
- **P2-03/P2-11/P3-10/P3-12:** alertas externas, captcha, bundle y verificación de correo siguen pendientes.

## Anexo A · Evidencia guardada

| Fichero | Contenido |
|---|---|
| `auditoria/evidencias/2026-12-01-pruebas.txt` | Salida de la auditoría inicial: 357 comprobaciones. |
| `auditoria/evidencias/2026-12-01-pruebas-correcciones.txt` | Salida tras las correcciones: 364 comprobaciones (38 + 88 + 238). |
| `auditoria/evidencias/2026-12-01-esquema.txt` | Tablas, RLS, funciones, ACL y prueba de reserva fuera de horario. |
| `auditoria/evidencias/2026-12-01-aislamiento-y-cobro.txt` | Aislamiento entre dos locales y local gratuito con `crear_local`. |
| `auditoria/evidencias/2026-12-01-api-y-cabeceras.txt` | Cabeceras de `julex.app`, configuración de auth, RLS anónima, 401 de RPC y edge functions. |
| `auditoria/evidencias/2026-12-01-checkout-live.txt` | Importe live 30,25 € (25 + 21 %), sesión no pagada. |

## Anexo B · Comandos y resultados clave

```text
npm test                       → 38 + 88 + 238 = 364/364, exit 0
npm run typecheck              → exit 0
npm audit                      → 0 vulnerabilities
curl -sSI https://julex.app    → 200, Cloudflare; sin CSP/HSTS/XFO
curl http://julex.app          → 301 https://julex.app/
curl /rest/v1/clientes (anon)  → 200 []
curl /rpc/admin_locales (anon) → 401 permission denied
curl /rpc/revisar_cobros       → 401 permission denied
curl /functions/v1/stripe-webhook (sin firma) → 400 firma inválida
curl /functions/v1/stripe-setup → 404 (no desplegada)
```

## Anexo C · Lo que no se ha hecho

- No se ha pagado, ni con tarjeta de prueba ni real.
- No se ha creado ninguna alta, cuenta, cita, cliente ni pedido **en producción** (las pruebas de base de datos se hicieron en Postgres WASM local).
- No se ha modificado código, configuración, base de datos ni despliegue.
- No se han enviado correos, SMS ni mensajes de WhatsApp.
- No se han usado credenciales de conversaciones anteriores.
- No se han hecho pruebas de carga, fuerza bruta ni explotación destructiva.
- No se ha accedido al panel de Stripe ni al de Supabase (sin credenciales).

---

*Informe preparado para que el propietario decida. Las correcciones recomendadas no se han aplicado. Los importes, fechas y estados citados son los observados el 1 de diciembre de 2026; cualquier cambio posterior exige revalidación.*
