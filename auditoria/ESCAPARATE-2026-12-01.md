# JULEX · Escaparate

**Rama:** `escaparate` (fusionada a `main`) · **Fecha:** 1 de diciembre de 2026 · **Estado:** **desplegado en producción**; complemento listo y **Barbería Pablo con acceso de prueba publicado**, sin cobro.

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
- **Precio creado en Stripe live** el 1 dic 2026: producto **JULEX Escaparate**, precio **5,00 EUR/mes recurrente, impuesto no incluido**, y secreto `STRIPE_PRICE_ESCAPARATE` configurado. Tiene 0 suscripciones. El ítem se añade con la tarifa manual de IVA del 21 % que ya usa la cuota principal.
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

**No probado todavía:** el alta real del complemento con una suscripción de Stripe activa (no hay ninguna suscripción activa en la cuenta), el flujo de pago del complemento, la subida real de imágenes al bucket y el renderizado SEO por rastreadores sociales. La migración, las funciones, el precio y la web sí están desplegados y verificados.

### Despliegue ejecutado y verificación en producción (1 dic 2026, 17:30–17:45)

| Paso | Resultado |
|---|---|
| Stripe | Producto `JULEX Escaparate` y precio **5,00 EUR/mes**, impuesto **no incluido**; 0 suscripciones. Secreto `STRIPE_PRICE_ESCAPARATE` guardado. |
| Migración `0049` | Aplicada en una sola transacción. 3 filas en `escaparates`; columna `citas.barbero_id`; firmas nuevas de reserva; trabajo `pg_cron` `limpiar-escaparate`. |
| Funciones edge | `stripe-escaparate` y `stripe-webhook` desplegadas. Sin sesión: 401; webhook sin firma: 400. |
| Web | CI en verde (`61fa2c2`, `93f2d5e`, `50d4f93`, `5751765`). `/local/:slug` y `/barbero/escaparate` publicados. |
| Escaparate público | Probado con **Barbería Pablo** activada/publicada temporalmente: carga con datos reales de servicios, equipo, horarios y huecos. **Retirada** después (`escaparate_activo=false`, `publicado=false`). |
| Panel del propietario | Verificado en producción con la sesión del dueño. Para un local sin suscripción Stripe (Barbería Pablo), el botón de alta queda desactivado y explica que hace falta tarjeta. |
| Datos de prueba | La prueba temporal de Barbería Pablo se retiró y después se le dio **acceso de prueba** (ver abajo). Los otros dos locales siguen con `escaparate_activo=false` y `publicado=false`. |

### Acceso de prueba de Barbería Pablo

Barbería Pablo es un local de demostración y **no debe pagar** el complemento. Se le ha concedido acceso desde el servidor:

- `barberias.escaparate_activo = true` y `publicado = true`.
- No se ha creado ningún ítem ni suscripción en Stripe: **0 suscripciones**, ningún cobro.
- `stripe-escaparate` detecta que hay acceso activo sin suscripción y devuelve `cortesia=true`; el panel muestra **«Acceso de prueba»**, el aviso de que no se cobra y **oculta «Dar de baja»**.
- El propietario puede publicar, editar, subir fotos, promociones y configurar recomendaciones; no puede activarse el complemento por su cuenta (el trigger de `escaparate_activo` lo impide).
- Se han cargado contenido de demostración: descripción, portada, dos trabajos y una promoción. Se pueden editar o retirar desde el panel.
- URL pública: `https://julex.app/local/barberia-pablo`.
- Si algún día se conecta una suscripción de Stripe a este local y no incluye el ítem de Escaparate, el webhook podría desactivar el acceso; para una cortesía permanente habría que añadir una marca específica. Hoy no hay suscripción y no hay eventos que lo apaguen.

**Incidencia encontrada y corregida:** el service worker cacheaba el `index.html` de la SPA como si fuera un `.js` cuando un chunk aún no estaba desplegado, y la ruta quedaba en blanco. Se corrigió en `public/sw.js` (no cachear HTML para assets, `CACHE v32`, navegación con `cache: 'no-store'`) y `src/main.tsx` (recarga al cambiar el controlador). Commit `50d4f93`.

---

## 9. Costes

- **Stripe:** sin coste fijo nuevo; comisión por transacción de la cuota (la misma que ya se paga). El precio del complemento lo paga el cliente.
- **Supabase:** las imágenes van al bucket `logos` (WebP, 512 KB, máximo 12 trabajos + portada). Un local típico ocupa pocos MB; el plan actual es Free y ya está pendiente el paso a Pro por las copias de seguridad del producto principal. No se añade un servicio de pago nuevo.
- **Geolocalización:** se usa la del navegador del dueño; no hay API de mapas ni geocodificación de pago.
- **Sin publicidad de terceros, sin comisiones por reserva, sin pago por clic.**

---

## 10. Riesgos y límites

1. **Sin suscripción activa:** el complemento está listo, pero no hay ninguna suscripción de Stripe en la cuenta. El alta real de Escaparate no se puede probar hasta que un local active la cuota principal con tarjeta. Los locales que pagan por transferencia ven el botón desactivado y el motivo.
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

## 11. Activación: hecha y pendiente

**Hecho:** precio de Stripe, secreto, migración, funciones y web desplegados; página pública y panel verificados en producción; datos de prueba retirados.

**Pendiente para cerrar el piloto:**

1. Que un local con **suscripción de Stripe activa** pulse «Activar por 5 €/mes + IVA». Probar la factura (5,00 € + 21 %), la publicación, la galería, una reserva desde una foto, la publicidad en una tarjeta y la baja. Sin esa suscripción no se puede probar el cobro real del complemento.
2. Tener **dos locales publicados** con coordenadas para ver la recomendación real entre ellos; los tests de esquema ya cubren selección, distancia, categorías, bloqueos y competencia.
3. Revisar las cláusulas legales añadidas.
4. Mantener los bloqueos de la auditoría principal: copias/Pro y SMTP antes de abrir a clientes reales.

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

### Verificación en producción
Barbería Pablo, ya publicada con **acceso de prueba** (sin cobro):

![Escaparate de Barbería Pablo](evidencias/2026-12-01-escaparate/escaparate-pablo-gratis.png)

Panel del propietario en producción, con **Acceso de prueba** y sin «Dar de baja»:

![Panel en producción](evidencias/2026-12-01-escaparate/mi-escaparate-produccion.png)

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

**Implementación:** completa, fusionada a `main` y desplegada.

**Producción:** migración `0049` aplicada; `stripe-escaparate` y `stripe-webhook` desplegadas; precio live de 5 €/mes + IVA creado; web publicada. Escaparate público y panel del propietario verificados. **Barbería Pablo queda publicada con acceso de prueba, sin cobro**; los otros dos locales siguen sin publicar y sin complemento activo.

**Para considerarlo cerrado:** una suscripción real que contrate el complemento, la prueba de cobro/factura/baja, un segundo local publicado con coordenadas para ver la red y la revisión legal. Barbería Pablo ya está publicada en acceso de prueba. Los bloqueos de copias/SMTP de la auditoría principal siguen vigentes.
