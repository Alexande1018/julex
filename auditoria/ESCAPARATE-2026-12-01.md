# JULEX · Escaparate

**Rama:** `escaparate` · **Fecha:** 1 de diciembre de 2026 · **Estado:** implementado y probado en local/demo; **no desplegado en producción**.

---

## 1. Qué se ha construido

Una única funcionalidad, un único complemento y una única configuración:

- **Miniweb pública** por establecimiento en `/local/<slug>`, generada con los datos que ya existen en JULEX.
- **Galería de trabajos** con enlace opcional a servicio, profesional y precio; el botón cambia de texto según el oficio («Quiero este corte», «Quiero este diseño», «Quiero algo parecido»).
- **Promociones y novedades** con caducidad automática; nunca se muestra una promoción vencida.
- **Disponibilidad real** tomada de `huecos_publicos()` y reserva para clientes nuevos sin cuenta ni llavero.
- **Red de proximidad** integrada: una sola recomendación discreta al final del panel del cliente, con etiqueta «Publicidad · Comercios cercanos».
- **Panel “Mi Escaparate”** dentro del panel del propietario: publicación, apariencia, descripción, fotos, promociones, recomendaciones, radio, categorías, bloqueos, enlace, QR y resultados.
- **Estadísticas** de visitas, impresiones, clics, reservas confirmadas/atendidas/canceladas, reservas desde publicidad y clientes nuevos, con medición sin datos personales.
- **SEO local** con título, descripción, Open Graph, canónica y JSON-LD `LocalBusiness` generados en cliente.
- **Comercial:** bloque en la portada con el mensaje acordado y el precio **5 €/mes + IVA**.

No se ha creado un marketplace, un directorio general, un constructor de páginas ni una red social.

---

## 2. Revisión previa y reutilización

Revisado el repositorio, la app, la base de datos y los flujos existentes. No había una funcionalidad equivalente:

- `recomendaciones` es fidelización del cliente (qué servicio le viene bien), no publicidad entre comercios.
- `resenas` son reseñas del local; no sustituyen la galería ni la publicidad.
- `local_publico`, `huecos_publicos`, `crear_cita`/`solicitar_cita`, `clientes.token_publico`, `barberos`, `servicios`, `horarios`, `wa_linea`, `CodigoQr`, `vocabulario`, el bucket `logos`, el patrón de complemento de `stripe-recepcion` y las páginas legales ya existían.

Se reutilizan esas piezas; no se duplican datos de negocio ni se crea una app por establecimiento.

---

## 3. Modelo de datos

Migración `supabase/migrations/0049_escaparate.sql` (920 líneas), aditiva:

- `barberias.escaparate_activo` (solo la sincroniza el webhook/servicio; un trigger impide que el dueño se la active por la puerta de atrás).
- `citas.barbero_id` (preferencia de profesional; opcional).
- `escaparates`: publicación, descripción, portada, color, redes, publicidad, radio, categorías, competencia, bloqueos y coordenadas del **local**.
- `escaparate_fotos`: hasta 12 activas, con servicio/profesional/precio.
- `escaparate_promos`: vigencia con `desde`/`hasta`.
- `escaparate_eventos`: visita, impresión, clic y reserva; sin IP ni datos personales; retención 180 días.

Funciones nuevas: `escaparate_publico`, `escaparate_anuncio`, `registrar_evento_escaparate`, `escaparate_estadisticas`, `escaparate_bloquear`, `escaparate_bloqueados`, `wa_escaparate_pagado`, `limpiar_escaparate`, `crear_escaparate_inicial`, `limitar_fotos_escaparate`, `proteger_escaparate_activo`.

Las funciones de reserva `solicitar_cita` (9 argumentos), `mover_cita` y `crear_cita` (7 argumentos) aceptan el profesional opcional y lo guardan; `mover_cita` lo conserva al mover la cita.

**Reversión:** `supabase/revertir/0049_escaparate.sql` (borra las tablas/columnas nuevas; advierte de la pérdida de `barbero_id` y de que hay que restaurar las funciones de reserva de `0048`).

---

## 4. Suscripción y Stripe

- El complemento es **5,00 €/mes + IVA**, como **un ítem de la suscripción principal**; no hay una segunda suscripción.
- `stripe-escaparate` (nueva edge function) replica el patrón de `stripe-recepcion`: `estado`, `activar`, `cancelar`; solo dueño; usa `STRIPE_PRICE_ESCAPARATE` o `config_secreta.stripe_price_escaparate`.
- El webhook `stripe-webhook` sincroniza `barberias.escaparate_activo` con la presencia del ítem, igual que recepción. Si se quita desde Stripe, la página y los anuncios se apagan solos.
- La publicación pública exige **las tres cosas**: local activo, `estado_cobro='al_dia'`, complemento pagado y `publicado=true`. No es un control visual: la función `security definer` lo comprueba.
- Al dar de baja: deja de publicarse y de aparecer; la configuración se conserva; llaveros, citas y resto del servicio siguen igual.
- **No se ha creado ningún precio ni producto en Stripe en producción**: es un cambio financiero y requiere autorización expresa. Sin `STRIPE_PRICE_ESCAPARATE`, el panel muestra «Falta el precio de Escaparate en Stripe» y no permite contratar.
- Los locales que pagan por transferencia no tienen suscripción de Stripe y no pueden contratar el complemento; el panel lo explica. Es una limitación consciente del modelo actual.

---

## 5. Página pública

Ruta: `/local/<slug>` (por ejemplo, `/local/barberia-pablo`). Es una plantilla dinámica, no una app por local.

Incluye: nombre, logo, portada, descripción, servicios con precio y duración, equipo, horarios, próximos huecos reales, galería, promociones vigentes, dirección/cómo llegar, WhatsApp, agente solo si está activo y en modo real, redes, enlace para compartir, QR en el panel del dueño y una referencia discreta a JULEX al final.

Diseño editorial, móvil primero, con la foto y el color del local; sin degradados, sin exceso de tarjetas, sin iconos decorativos ni animaciones gratuitas. El propietario elige entre cinco colores y sube portada y fotos; no hay editor web.

SEO: título, meta description, Open Graph, canónica y JSON-LD en cliente. Limitación conocida: al ser una SPA, los rastreadores que no ejecutan JavaScript (algunos previsualizadores sociales) pueden no ver los metadatos; para SEO local real haría falta renderizado en servidor o una función de Pages.

---

## 6. Publicidad de proximidad

- Una sola tarjeta, al final del panel del cliente (`/c/<token>`), con la etiqueta **«Publicidad · Comercios cercanos»**; sin ventanas, sonidos ni animaciones invasivas.
- El anuncio se elige por **local del cliente**: categoría, servicios y distancia entre establecimientos. **Nunca se pide la ubicación del cliente.**
- Radio por defecto **1.000 m**, configurable entre 100 y 5.000 m.
- La competencia directa se excluye por defecto: mismo oficio y servicios con el mismo nombre. El dueño puede permitirla expresamente.
- Categorías permitidas por el dueño; establecimientos concretos bloqueables por enlace/slug.
- Solo aparecen locales con el complemento pagado, publicados y con la suscripción principal al día. Si no hay ninguno compatible, no se pinta nada.
- Rotación aleatoria entre los compatibles (suficiente para la densidad inicial; se puede cambiar a rotación por día si crece).
- Al pulsar: escaparate del anunciante, con `ref` del local de origen y `desde` del token del cliente. La reserva crea un cliente nuevo en el anunciante; **no se mueve el llavero ni se comparten fichas, historial ni datos**. El enlace «Volver a mi tarjeta» conserva el panel original.
- Los clics y las impresiones se miden con un identificador de sesión aleatorio en `sessionStorage`; no hay cookies de publicidad ni segmentación con datos del cliente.

---

## 7. Panel “Mi Escaparate”

Ruta `/barbero/escaparate`, enlazada desde **Ajustes**. Incluye:

- Estado del complemento y alta/baja (5 €/mes + IVA) con confirmación.
- Publicar/despublicar.
- Descripción, color, portada y redes.
- Galería: alta con foto (WebP, máximo 12), título, descripción, servicio, profesional y precio; retirada.
- Promociones con desde/hasta; caducan solas.
- Recomendaciones: interruptor, radio, ubicación del local (geolocalización del dueño, no del cliente), categorías, competencia y bloqueos.
- Resultados de 30 días: visitas, veces anunciado, clics, reservas, confirmadas, atendidas, canceladas, desde publicidad y clientes nuevos. Sin atribuir ingresos.
- Enlace público, compartir y QR descargable/imprimible.
- Nota legal de conservación y de que llaveros/citas siguen funcionando si se da de baja.

---

## 8. Pruebas realizadas

| Prueba | Resultado |
|---|---|
| `npm test` (asistente + WhatsApp + esquema) | **OK** |
| `npm run test:esquema` | **262/262** comprobaciones |
| `npm run typecheck` | OK |
| `npm run build` | OK |
| `npm run build:demo` | OK |
| Escaparate público escritorio/móvil | Revisado visualmente; capturas abajo |
| Panel Mi Escaparate | Revisado visualmente |
| Tarjeta con publicidad | Revisado visualmente |
| Clic de publicidad → escaparate del anunciante → volver | Revisado en demo |
| Móvil 390 px | Revisado; CTA fijo y botones de servicio visibles |

Pruebas de base de datos incluidas en `tests/esquema.mjs`:

- alta automática de la configuración;
- publicación bloqueada sin complemento o sin `publicado`;
- servicios, equipo, galería y promociones vigentes en el JSON público;
- promoción caducada fuera;
- anuncio compatible, distancia calculada (~334 m en la prueba), competencia excluida, categoría permitida, radio, bloqueo/desbloqueo y permiso expreso de competencia;
- eventos y estadísticas (visitas, impresiones, clics, reservas, atendidas, publicidad, cliente nuevo);
- reserva con `p_barbero` guardada y conservada al mover;
- lectura anónima de la tabla bloqueada y lectura pública del escaparate permitida.

**No probado todavía:** migración aplicada en producción, despliegue de las edge functions, alta real del precio de 5 € en Stripe, subida real de imágenes al bucket, flujo de pago del complemento y renderizado SEO por rastreadores sociales. Todo eso requiere la autorización de despliegue.

---

## 9. Costes

- **Stripe:** sin coste fijo nuevo; comisión por transacción de la cuota (la misma que ya se paga). El precio del complemento lo paga el cliente.
- **Supabase:** las imágenes van al bucket `logos` (WebP, 512 KB, máximo 12 trabajos + portada). Un local típico ocupa pocos MB; el plan actual es Free y ya está pendiente el paso a Pro por las copias de seguridad del producto principal. No se añade un servicio de pago nuevo.
- **Geolocalización:** se usa la del navegador del dueño; no hay API de mapas ni geocodificación de pago.
- **Sin publicidad de terceros, sin comisiones por reserva, sin pago por clic.**

---

## 10. Riesgos y límites

1. **Despliegue pendiente:** la migración, las funciones y el precio de Stripe no están en producción. Hasta hacerlo, la landing no debe publicarse y el panel no puede contratar.
2. **SEO en SPA:** los metadatos se generan en cliente; los rastreadores que no ejecutan JS pueden no verlos. Aceptable para el piloto; para SEO fuerte, renderizado en servidor.
3. **Heurística de competencia:** se compara el tipo de negocio y el nombre exacto de los servicios. Dos oficios distintos con servicios parecidos pueden colarse si el dueño no los bloquea; el interruptor de competencia y la lista de bloqueos son la válvula.
4. **Ubicación:** sin coordenadas del local no hay anuncios; es deliberado para no inventar distancias. El dueño debe pulsar «Usar mi ubicación actual» estando en el local.
5. **Fotos:** el dueño declara que puede publicarlas; la app reduce a WebP y limita cantidad/tamaño, pero no verifica derechos de autor.
6. **Estadísticas indicativas:** visitas/impresiones/clics se pueden inflar con peticiones manuales; hay límite de 120/min por IP, pero no son una medida antifraude. No se usan para cobrar.
7. **Clientes nuevos:** se calcula como primera visita atendida con historial en JULEX; si el local no registra visitas, no se atribuye.
8. **Transferencia:** los locales que pagan por transferencia no pueden contratar el complemento (no tienen suscripción Stripe).
9. **Legal:** se han añadido cláusulas de Escaparate a condiciones, privacidad y almacenamiento. Deben revisarse por el titular antes de publicar; no es asesoramiento jurídico.
10. **Backups/SMTP** del producto principal siguen pendientes de la auditoría anterior; Escaparate no los resuelve.

---

## 11. Activación (solo con autorización)

1. Revisar esta rama y las capturas.
2. Crear en Stripe el producto **JULEX Escaparate**, precio **5,00 EUR/mes recurrente, impuestos no incluidos**; copiar el `price_id`.
3. Guardar `STRIPE_PRICE_ESCAPARATE` en los secretos de Supabase (o `config_secreta.stripe_price_escaparate`).
4. Copia de seguridad de la base de datos y aplicar `0049_escaparate.sql` de forma controlada.
5. Desplegar `stripe-escaparate` y volver a desplegar `stripe-webhook` (para que sincronice el nuevo ítem).
6. Fusionar `escaparate` y desplegar el web.
7. Probar con un local de pruebas: contratar, publicar, abrir `/local/<slug>`, ver la publicidad en una tarjeta, reservar desde una foto, comprobar la factura de Stripe, dar de baja y verificar que la página y el anuncio desaparecen y la configuración se conserva.
8. Revisar las cláusulas legales y la política de copias antes de abrir a clientes reales.

**Rollback:** `supabase/revertir/0049_escaparate.sql` + restaurar las funciones de reserva de `0048` + quitar el ítem de Stripe y redesplegar el webhook anterior.

---

## 12. Previsualización

Capturas de la demo (datos ficticios, sin datos de clientes reales):

### Escaparate público · escritorio
![Escaparate público](evidencias/2026-12-01-escaparate/escaparate-desktop.png)

### Escaparate público · móvil
![Escaparate móvil](evidencias/2026-12-01-escaparate/escaparate-movil.png)

### Panel “Mi Escaparate”
![Panel del propietario](evidencias/2026-12-01-escaparate/mi-escaparate.png)

### Publicidad en la tarjeta del cliente
![Publicidad de proximidad](evidencias/2026-12-01-escaparate/tarjeta-publicidad.png)

### Clic de publicidad → escaparate del anunciante
![Escaparate del anunciante](evidencias/2026-12-01-escaparate/escaparate-anunciante.png)

### Portada comercial
![Portada con Escaparate](evidencias/2026-12-01-escaparate/landing.png)

---

## 13. Archivos principales

- `supabase/migrations/0049_escaparate.sql`
- `supabase/revertir/0049_escaparate.sql`
- `supabase/functions/stripe-escaparate/index.ts`
- `supabase/functions/stripe-webhook/index.ts` (sincronización)
- `src/lib/escaparate.ts`
- `src/routes/Escaparate.tsx`
- `src/routes/MiEscaparate.tsx`
- `src/components/AnuncioProximidad.tsx`
- `src/components/CodigoQr.tsx` (etiquetas configurables)
- `src/routes/Cita.tsx` (servicio/profesional y atribución)
- `src/routes/Tarjeta.tsx` (publicidad)
- `src/routes/Ajustes.tsx` (acceso a Mi Escaparate)
- `src/routes/Landing.tsx` (bloque comercial)
- `src/routes/legal/contratos.tsx`, `src/routes/legal/proveedor.tsx` (cláusulas)
- `tests/esquema.mjs` (262 comprobaciones)

---

## 14. Estado final

**Implementación:** completa en la rama `escaparate`, con pruebas y previsualización.

**Producción:** sin tocar. No se ha aplicado la migración, no se han desplegado funciones, no se ha creado el precio en Stripe y no se ha fusionado a `main`.

**Para considerarlo listo:** autorización de despliegue, precio de Stripe, migración, funciones, prueba de extremo a extremo con un local real y revisión legal.
