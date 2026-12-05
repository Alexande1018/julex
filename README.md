# JULEX

Herramienta para negocios con llavero NFC: la cola o la agenda del día, la ficha de cada cliente y su
tarjeta de socio. Sirve igual para una barbería, un salón de uñas, un centro de estética o un lavadero
de coches, y cambia su vocabulario según el oficio del local.
**Estado: web en producción; servicio en piloto controlado.** Supabase real en Frankfurt, cobro con
Stripe, asistente conversacional y publicación en Cloudflare Pages. Cada `git push` a `main` construye
y publica desde GitHub Actions; `scripts/desplegar.sh` queda como respaldo manual. El detalle del
estado comercial y lo que falta antes de abrir a clientes de pago está en
[`auditoria/ESTADO-PRODUCCION-2026-12-01.md`](auditoria/ESTADO-PRODUCCION-2026-12-01.md).

- Alta: **0 €**. Pagas la **primera mensualidad de 25 €** con **10 llaveros** incluidos.
- Cuota: **25 €/mes**, plana. Cada llavero de más, **2 € una sola vez** (mínimo 5 por pedido).
- Sin planes, sin módulos, sin letra pequeña.

---

## Producción

```
App        https://julex.app                (Cloudflare Pages)
Panel      https://julex.app/admin
Supabase   proyecto lgcaqzraqhecyzxkgujh (Frankfurt)
Netlify    https://julex-379.netlify.app          (versión anterior, sin créditos)
```

El sitio está en **Cloudflare Pages** desde el 11 de noviembre de 2026, que no cobra por despliegue.
Netlify sigue sirviendo la versión anterior y ya **no acepta despliegues**: cada uno cuesta 15
créditos y el plan gratis da 300 al mes, gastados; la API responde `403 Account credit usage
exceeded`. Es facturación, no código.

Las variables viven en `.env.local` (ignorado por git); sin ellas la app arranca en modo local con
datos de ejemplo.

**Estado comercial.** La web está publicada y estable. No hay ninguna suscripción activa y el primer
pago real todavía no se ha completado: el flujo alta → Stripe → webhook está desplegado, pero no
verificado con una tarjeta. Antes de abrir a clientes de pago: esa prueba, el cobro de los locales
creados desde el admin, captcha/límite en el alta y monitorización. Para un piloto de 3-5 locales, con
el primer pago mirado a mano, sí.

## Conectar Supabase (modo real)

Sin variables de entorno la app funciona en **modo local** (datos en el navegador): es lo que se usa
para desarrollar y para las capturas. Con un proyecto configurado, la app arranca en **modo real**:
cuentas de verdad, Postgres y almacenamiento.

1. Crea un proyecto en [supabase.com](https://supabase.com) (región `eu-west-3` o `eu-central-1`).
2. Copia `.env.example` a `.env.local` y rellena `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY`
   (Project Settings → API).
3. Aplica el esquema. Dos caminos:

**Sin compartir contraseñas (recomendado).** Abre el **SQL Editor** del proyecto, pega el contenido
de `supabase/aplicar_todo.sql` y ejecútalo. Crea tipos, las 14 tablas, la RLS, el bucket de logos y
las 12 funciones de una vez.

**Con la CLI.** Si prefieres versionar las migraciones:

```bash
npx supabase link --project-ref <ref-del-proyecto>
npx supabase db push          # pide la contraseña de la base de datos
```

> `aplicar_todo.sql` se genera juntando `supabase/migrations/*.sql`. Está verificado: aplicado en un
> PostgreSQL limpio deja 14 tablas y 12 funciones.

4. Comprueba que todo ha entrado bien:

```bash
npm run preflight      # proyecto, tablas, funciones y bucket de logos
```

5. `npm run dev` y entra en `/barbero/login`. La primera vez eliges **crear mi local**: se crea la
   cuenta, el local, sus servicios base y su horario.

### Qué hace el esquema

- `0001_esquema_inicial.sql`: 14 tablas, enums, índices, restricciones de coherencia y **RLS por
  local** en todas. El público anónimo no puede leer ninguna tabla: la tarjeta del cliente y la
  reserva pasan por funciones `security definer` que devuelven solo los campos necesarios.
- `0002_alta_local.sql`: `crear_local()`, la única puerta para insertar un local (crea también el
  barbero dueño, los servicios base y el horario).
- `0003_mostrador.sql`: `atender_cola()` cierra una visita en **una transacción** (cola, visita,
  movimiento de fidelización, recompensa si toca, cita atendida y evento) y `aplicar_recompensa()`.
- `0005_disponibilidad.sql`: `huecos_publicos()` calcula los huecos en el servidor (horario real,
  descansos, citas cogidas y bloqueos de agenda) y `solicitar_cita()` **rechaza el solapamiento** con
  un cerrojo por local: si dos clientes pulsan a la vez, el segundo recibe `horario_ocupado` en vez de
  una cita duplicada.
- `0004_cara_publica.sql`: lo que puede hacer un cliente sin cuenta con el token de su tarjeta:
  ver su ficha (`ficha_publica`), **cancelar su cita** con dos horas de margen y sin poder tocar
  citas ajenas (`cancelar_cita`), **editar teléfono, preferencias y consentimientos opcionales**
  (`actualizar_mis_datos`, que nunca toca el consentimiento de datos) y **pedir la baja**
  (`solicitar_baja`, que deja constancia al local).
- `0050_editar_cita.sql`: `editar_cita()` cambia hora, servicio, puesto y profesional de una cita
  abierta desde la agenda. No valida el horario de apertura a propósito (el dueño puede apretar una
  cita en el descanso), pero rechaza pisar otra cita del mismo puesto y los bloqueos de agenda.
- `0051_espera_publica.sql`: `pedir_espera()` es la puerta pública de la lista de espera que ya
  existía. Apunta nombre, teléfono, servicio, ventana de fechas y franja; no crea clientes.
- `0052_series.sql`: `crear_serie()` crea la cita y sus repeticiones cada 1–4 semanas en el mismo
  puesto y con el mismo profesional. Si una fecha está ocupada, la salta y la devuelve en `saltadas`.
- `0053_entre_colegas.sql`: programa **Entre colegas**. Añade el código permanente de cada local,
  las recomendaciones, sus estados, el historial de movimientos y la configuración del programa.
  La atribución se hace dentro de `crear_alta_publica()`; el pago lo confirma el webhook de Stripe;
  la validación se cierra con un barrido diario. Los pedidos reservan bloques de llaveros y los
  liberan o canjean de forma transaccional.
- `0054_companero.sql`: el **Compañero** dentro de la app. Añade conversaciones y mensajes por
  usuario, propuestas de escritura que solo se ejecutan al confirmar, un registro de acciones y
  funciones de consulta agregada (`companero_resumen`, `companero_clientes`, `companero_agenda`,
  `companero_huecos`, `companero_equipo`, `companero_llaveros`, `companero_cola`,
  `companero_suscripcion`, `companero_escaparate`, `companero_recepcion`). Nada de eso salta la
  RLS: cada función comprueba que el local es el del usuario (o que es administrador).

### Privacidad del enlace del cliente

La tarjeta **no** usa el código interno (`P-0004`, secuencial y enumerable) sino `token_publico`, un
valor aleatorio por cliente. La ruta pública es `/c/<token>` y la reserva `/c/<token>/cita`. El código
numérico se queda como referencia interna de la barbería. Probado: `/c/P-0004` responde «esta tarjeta
no existe». Los enlaces se generan desde `cliente.tokenPublico`.

### El PIN de la tarjeta

El enlace de la tarjeta la abre sin pedir nada: quien lo tenga ve el nombre, el teléfono, las visitas
y la próxima cita. Si el cliente no quiere eso, desde **Mis datos → Poner un PIN** la protege con 4 a
6 cifras. A partir de ahí el enlace solo dice «tarjeta protegida»; ni el nombre, ni el teléfono, ni el
historial salen del servidor hasta que el PIN es correcto.

- **Cómo se guarda.** Nunca en claro: `clientes_pin.hash` es un bcrypt de `pgcrypto`. La tabla tiene
  RLS encendida y **sin políticas**, así que ni el barbero la lee; solo la tocan las funciones
  `security definer`. En el modo demo, que no tiene servidor, el PIN vive en el navegador y sirve
  para probar el flujo, no para proteger nada.
- **Intentos.** Cinco fallos seguidos bloquean la tarjeta quince minutos, y el bloqueo aguanta aunque
  después se acierte. Sin ese límite un PIN de cuatro cifras se rompe por fuerza bruta desde la
  consola del navegador: el bloqueo no es un extra, es lo que hace que el PIN sirva.
- **Acciones.** No solo la ficha: cancelar la cita, cambiar teléfono y preferencias, pedir la baja y
  reservar desde el enlace piden el mismo PIN.
- **Olvido.** El cliente no puede recuperarlo, y el barbero tampoco puede leerlo: desde la ficha del
  cliente se lo quita y vuelve a entrar con el enlace.
- **Alcance.** Es opcional por tarjeta y protege el enlace, no el móvil del barbero: con sesión
  abierta en el local, el llavero sigue abriendo la ficha sin PIN. El PIN se recuerda solo en la
  pestaña donde se escribió (`sessionStorage`).
- **Para que exista en el proyecto real** hay que aplicar `supabase/migrations/0010_pin_tarjeta.sql`
  (SQL Editor o `npx supabase db push`). Se puede aplicar antes de desplegar la app: las funciones
  nuevas llevan el PIN con valor por defecto, así que la versión anterior sigue funcionando mientras
  tanto.

---

## Pruebas

Suite de humo con navegador real contra el build de producción:

```bash
npm run build:demo     # modo local, sin Supabase: es contra lo que prueban los tests
npm run preview:demo   # en otra terminal (http://127.0.0.1:4173)
npm run test:e2e
npm run test:companero
npm run test:companero:e2e   # con preview:demo corriendo
```

Si tienes `.env.local`, `npm run build` compila en **modo real** y la suite, que da por hechos los
datos de demostración, no sirve: usa `build:demo`/`preview:demo` para probar.

Ochenta y tres comprobaciones sobre los flujos que importan: portada, ruta protegida, acceso, cierre de un
servicio (con el contador de visitas), alta de cliente, tarjeta por token, el código enumerable
rechazado, reserva, editar una cita, series recurrentes, lista de espera pública, el PIN de la tarjeta
(ponerlo, cerrarla, negarlo, abrirla y quitarlo), salida con
y sin sesión, service worker, manifest y consola limpia. Cada
ejecución abre un navegador nuevo (sin sesión y sin datos), así que no toca tu navegador de trabajo.

Usa el Chrome del sistema (`channel: 'chrome'`): no descarga navegadores. Si prefieres los de
Playwright, `npx playwright install chromium` y cambia el `channel` en `tests/flujos.mjs`.

### El esquema, contra Postgres de verdad

```bash
npm run test:esquema
```

Levanta un **PostgreSQL 18 real en WASM** (PGlite), crea los roles y los esquemas `auth`/`storage`
que Supabase ya trae, aplica las migraciones tal cual y comprueba las reglas del negocio:
327 comprobaciones sobre el alta del local, las sillas, la coherencia de los llaveros, `atender_cola()` en
transacción, la recompensa que salta exactamente en la meta, el canje que no borra historial, la
ficha pública, la disponibilidad real (horario, descansos y bloqueos), la reserva sin dobles, la
cancelación con sus reglas, la baja del cliente, el PIN de la tarjeta (hash, intentos y bloqueo), el
asistente (propuestas, mover cita, topes y coste), editar una cita, las series recurrentes, la lista
de espera pública, la idempotencia de los avisos de Stripe y el Compañero (consultas, propuestas,
confirmación única y aislamiento entre locales).

Es la forma de saber que el SQL es válido **antes** de tocar el proyecto real. Única adaptación: el
test quita la línea de `pgcrypto` porque en PG 18 `gen_random_uuid()` es nativo; en Supabase la
extensión se queda.

---

## Publicar

```bash
npm run build     # dist/
```

Cualquier hosting estático sirve: la app es un `index.html`, un par de ficheros y unos assets con
hash. No hay servidor propio.

### Cloudflare Pages (la casa)

Netlify dejó de publicar por créditos agotados: **cada despliegue de producción cuesta 15** y el plan
gratis da 300 al mes. Cloudflare Pages no cobra por despliegue ni por tráfico estático, así que es a
donde va el proyecto.

**Por la interfaz.** En el panel de Cloudflare → Workers & Pages → Create → Pages → Connect to Git,
elige `Alexande1018/julex` y rellena:

| Ajuste | Valor |
|---|---|
| Framework preset | `Vite` (o None) |
| Build command | `npm run build` |
| Build output directory | `dist` |
| Variable `VITE_SUPABASE_URL` | la del `.env.local` |
| Variable `VITE_SUPABASE_ANON_KEY` | la clave publicable del `.env.local` |
| Variable `NODE_VERSION` | `22` |

Las variables van en **Build → Variables and secrets** y son de compilación: sin ellas el sitio se
publica en modo local, con datos de ejemplo y sin Supabase.

**El despliegue lo hace GitHub Actions** (`.github/workflows/deploy.yml`): cada push a `main`
instala, construye y sube `dist` a Cloudflare Pages con un token de API guardado como secreto. El
proyecto de Cloudflare sigue siendo de subida directa —no se puede convertir—, pero ya no depende de
ninguna máquina.

Si hace falta publicar a mano:

```bash
./scripts/desplegar.sh          # construye origin/main en limpio y lo sube
```

**Sin conectar nada**, la vía más rápida: `npm run build` en esta máquina (las variables ya están en
`.env.local`, así que `dist/` sale en modo real) y en el panel, Workers & Pages → Upload assets,
arrastras la carpeta `dist`. Queda publicado al momento; la pega es que cada actualización hay que
volver a arrastrarla. Así se publicó la primera versión, el 11 de noviembre de 2026.

**Por línea de comandos**, si prefieres subir `dist/` ya compilado:

```bash
npx wrangler pages deploy dist --project-name julex
# necesita CLOUDFLARE_API_TOKEN y CLOUDFLARE_ACCOUNT_ID en el entorno
```

Lo que hace que funcione tal cual, sin tocar código:

- `public/_redirects` (`/* /index.html 200`) deja que las rutas profundas (`/c/<token>`,
  `/barbero/cola`, `/admin`) carguen la app en vez de dar 404.
- `public/_headers` pone el manifest con su tipo MIME, deja `sw.js` sin caché (para que entre una
  versión nueva del service worker) y marca `assets/*` como inmutable.

### Funciones de Supabase

Las seis funciones (`asistente`, `companero` y las cuatro de cobro) **no** se publican con el `push`: se despliegan
a mano. Necesitan un token personal (`sbp_…`, en `~/.dsh/supabase.token` en esta máquina):

```bash
export SUPABASE_ACCESS_TOKEN=$(cat ~/.dsh/supabase.token)
npx supabase functions deploy asistente companero stripe-checkout stripe-portal stripe-pausa --yes
```

El webhook va **siempre** aparte y con `--no-verify-jwt`: Stripe no manda el token de Supabase y, sin
esa bandera, el despliegue lo deja pidiendo sesión y los avisos de cobro empiezan a dar 401 sin que
nadie lo note.

```bash
npx supabase functions deploy stripe-webhook --no-verify-jwt --yes
```

Las dependencias se piden con `npm:` (`npm:@supabase/supabase-js@2.45.4`, `npm:stripe@16.12.0`) y se
resuelven al publicar. Antes venían de `esm.sh` en cada arranque en frío; ya no hay dependencia de ese
servicio. Si alguna vez hay que cambiar una versión, se sube el número y se despliega esa función.

### Otros

- **Netlify**: la configuración sigue en `public/_redirects` y `.netlify/`; el mismo `dist/` vale.
  Con créditos, `npx netlify-cli deploy --prod --dir=dist`.
- **Vercel**: `vercel.json` con el mismo rewrite y las dos cabeceras que importan.

En cualquier hosting hay que declarar las mismas variables que en `.env.local`
(`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`). Sin ellas la app arranca en modo local.

Al publicar una versión nueva, sube `CACHE` en `public/sw.js` (`julex-v1` → `julex-v2`): es lo que
tira la caché vieja del móvil.

**Dominio.** El chip NFC se graba con la URL definitiva y no se cambia después: elige el dominio antes
de la primera etiqueta. El nombre del proyecto en Cloudflare decide `https://<proyecto>.pages.dev`, y
**ese es el que queda grabado**; si vas a vender, compra el dominio antes de escribir el primer llavero
y añádelo como dominio personalizado.

---

## Dirección de arte

La identidad no son tarjetas: es **fotografía tratada + tipografía editorial**.

- **Duotono horneado.** Las imágenes vienen ya reveladas desde `public/img` en dos tonos (carbón
  `#1A1B17` → papel `#EFE9DB`), con grano. Así una foto de archivo de 1938 y una foto actual
  pertenecen a la misma casa.
- **Papel, no pantalla.** Fondo marfil, filetes de un píxel, sombras casi inexistentes, grano sutil
  sobre todo el documento.
- **Tipografía con eje óptico.** Fraunces se carga completa (`full.css`), no solo el peso: los
  titulares usan `opsz 144` con peso 355, que es lo que hace que la serif parezca dibujada para ese
  tamaño en vez de escalada. Manrope para la interfaz. Etiquetas en mayúsculas con tracking amplio.
- **Ritmo, no acumulación.** Portada en tres tiempos: marfil, banda de tinta y fotografía a sangre.
  Las cifras grandes (precio, meses) van en serif óptico; el texto pequeño, en sans.
- **La foto aparece donde hay emoción, no donde hay trabajo.** Portada, acceso del barbero, cabecera
  de la tarjeta del cliente y estado vacío de la cola. La cola del día, la ficha y el panel se quedan
  en texto: ahí la velocidad manda.

Créditos de las dos fotografías en [`public/img/creditos.md`](public/img/creditos.md) y en `/legal`.
Antes de vender el producto se sustituirán por fotografía propia o con licencia de banco.

---

## Arrancar

```bash
cd julex
npm install
npm run dev          # http://localhost:5173  (y http://TU-IP:5173 en el móvil)
npm run build        # build de producción en dist/
npm run typecheck    # TypeScript sin emitir
```

Requiere Node 20+ (probado con Node 24.22.1).

Para probar desde el móvil en la misma wifi, `npm run dev` ya escucha en toda la red: abre `http://192.168.x.x:5173`.

---

## Las superficies

| Ruta | Quién | Qué hace |
|---|---|---|
| `/barbero/*` | Barbero | Cola, ficha, clientes, agenda, panel, ajustes. Protegido: sin sesión redirige a `/barbero/login`. |
| `/nfc/:token` | El llavero | Si está en blanco, pide a quién se lo das. Si ya es de alguien, abre su ficha. Si está retirado, página neutra. |
| `/c/:codigo` · `/c/:codigo/cita` · `/cita/:slug` | Cliente | Su tarjeta, su fidelización, pedir cita. Sin cuenta. |
| `/admin` | El administrador | Lista de locales, alta de local con su barbero, cuotas. Solo cuentas de la tabla `admins`; a un barbero lo devuelve a su cola. Sin sesión, lleva a la puerta del administrador (`/barbero/login?rol=admin&next=/admin`) y vuelve aquí al entrar. |
| `/admin/local/:id` | El administrador | Ficha de un local: su cuenta (correo, contraseña, bloquear), sus llaveros y sus lotes. |

Además: `/` (portada con el simulador de llavero) y `/legal` (textos de consentimiento).

---

## El asistente del llavero

Cuando el cliente toca su llavero, su tarjeta (y el panel de pedir cita) abre un chat que le saluda
por su nombre y le deja reservar, cancelar o mover la cita, contar cómo quiere el corte —queda como
propuesta que el barbero acepta— o pedir ayuda. El formulario sigue debajo, por si prefiere pulsar.

- **Datos:** migraciones `0024` a `0029` (configuración, conversaciones, mensajes, propuestas,
  topes, eventos de Stripe).
- **Servidor:** Edge Function `asistente` con proveedor compatible con OpenAI. Nunca inventa precios
  ni horas: usa `huecos_asistente`, `solicitar_cita`, `mover_cita` y `proponer_ficha`.
- **Topes:** 300 conversaciones y 1.500 mensajes al mes por local, 60 mensajes por tarjeta y 24 h,
  3.000 al día en total, 30 por conversación. Configurables por variables.
- **Coste:** cada turno suma tokens y coste en `asistente_conversacion`; el mes se corta en hora de
  Madrid.
- **Secretos** en Supabase: `ASISTENTE_LLM_URL`, `ASISTENTE_LLM_KEY`, `ASISTENTE_LLM_MODEL`
  (por defecto `deepseek-flash`). Sin ellos la función responde «modo prueba» y no gasta nada.

Pruebas: `npm run test:asistente` (38 comprobaciones del motor, sin Deno ni clave).

## El Compañero

La app entera se puede usar conversando. El **Compañero** es una burbuja que aparece en cualquier
pantalla del local (y en la consola de administración). No es un chatbot con respuestas escritas: es
una capa sobre las mismas funciones y los mismos permisos de JULEX. Su cara cambia con el oficio:
maquinilla, tijeras, esmalte, máquina de tatuaje, crema, cera, perro, loto, coche, engranaje o
destello, siempre con ojos y en la paleta de la app.

- **Qué sabe.** Un catálogo central (`supabase/functions/companero/catalogo.ts`) con cada función
  real: para qué sirve, cómo se usa, dónde está, requisitos, ventajas, problemas habituales y si va
  incluida en la cuota. El prompt solo lleva el índice y las fichas relevantes; el resto se consulta
  con `buscar_funcion`. No puede inventar una pantalla que no exista.
- **Qué datos consulta.** Resumen del negocio, clientes (activos, inactivos, a punto de volver),
  agenda, huecos reales, servicios, equipo, cola, llaveros, lista de espera, reseñas, escaparate,
  recepción y cuota. Las consultas son agregadas y por local: no se manda la base de datos al modelo.
- **Qué acciones puede preparar.** Crear, mover o cancelar citas; marcar una cita; crear fichas;
  añadir a la cola; aplicar un premio; vincular un llavero; preparar un mensaje de WhatsApp. Las
  acciones de escritura **no se ejecutan**: se guardan como propuesta y el usuario pulsa
  «Confirmar». La propuesta caduca a los 15 minutos y el mismo clic dos veces no duplica nada.
- **A dónde lleva.** A la agenda de un día, al filtro de clientes inactivos, a la ficha de un
  cliente, a una sección concreta de Ajustes (`#servicios`, `#horario`, `#equipo`…), al panel, a
  Recepción, a Escaparate, a Entre Colegas o al panel de administración. Los destinos se validan
  contra un registro y contra el perfil: un empleado no recibe un botón de ajustes.
- **Cómo respeta los permisos.** El servidor resuelve al usuario por su JWT y su fila en `barberos`;
  el dueño y el empleado tienen catálogos y herramientas distintas. Un local en solo lectura no
  recibe herramientas de escritura. El navegador no decide permisos: solo pinta lo que el servidor
  devuelve.
- **Cómo se prueba.** `npm run test:companero` (catálogo, permisos, cálculos, validación de
  argumentos y propuestas) y `node tests/companero-e2e.mjs` sobre el build demo (cifras, filtros,
  navegación, cita con confirmación y perfil de empleado). El esquema se prueba en PGlite con las
  funciones reales.

**Despliegue.** Aplica `0054_companero.sql` y despliega la función:

```bash
npx supabase functions deploy companero --yes
```

Usa los mismos secretos que el asistente (`ASISTENTE_LLM_URL`, `ASISTENTE_LLM_KEY`,
`ASISTENTE_LLM_MODEL`) o sus equivalentes `COMPANERO_LLM_*`. Sin secreto, responde en modo prueba
con el catálogo y no gasta IA. El coste por turno se registra en `companero_conversacion`; los topes
de gasto del asistente no se comparten automáticamente, así que conviene poner un límite de uso en
el proveedor.

## Recepción por WhatsApp

El mismo motor del llavero, atendiendo por WhatsApp. El local tiene su propio
recepcionista con nombre, avatar y personalidad: reserva, mueve, cancela,
apunta en la lista de espera, dice los sellos y sugiere. **Complemento de
10 €/mes**, opcional, sobre la cuota de JULEX.

No hace falta un número mínimo de llaveros para conectar WhatsApp; basta con
tener la cuenta activa y el complemento de recepción al día.

- **Activación en tres pasos**: cara y nombre, conectar WhatsApp con Embedded
  Signup y probar. La línea nace en **modo prueba** (solo contesta al dueño) y
  no hay clientes reales hasta que el dueño la pasa a modo real.
- **La ficha sigue mandando**: el número de WhatsApp se enlaza con la ficha
  del cliente (automático si el número ya está, con código de 6 cifras si no).
  Cada cita acaba en la misma agenda y en la misma ficha.
- **Número propio de recepción**, no el personal del dueño: no hay que migrar
  nada ni se pierde ningún historial.
- **Interruptores por función** en `asistente_config.funciones`: si algo está
  apagado, la herramienta no se le ofrece al modelo.
- **Modo estreno**: la cita bloquea su hueco desde el primer momento y el dueño
  confirma con un toque desde WhatsApp (dos botones). Aprobada, el cliente
  recibe el aviso. Nunca hay dobles reservas.
- **Lista de espera**: al cancelarse una cita, el hueco se ofrece solo a quien
  espera ese servicio y en su ventana horaria. El cliente contesta en la misma
  conversación.
- **Recordatorios**: plantilla de utilidad 18–26 h antes, una sola vez por cita,
  solo a quien tiene `cons_avisos`.
- **Datos**: los mensajes se borran a los 90 días; los códigos, a la hora.

Ficheros: `supabase/migrations/0031` a `0036`, `supabase/functions/wa-webhook`,
`wa-cron`, `wa-onboarding`, `wa-simular`, `supabase/functions/_shared/wa.ts`,
`src/routes/Recepcion.tsx`, `src/lib/recepcion.ts`, `src/lib/avatares.ts`.

Manual de puesta en marcha: [`docs/whatsapp/activacion.md`](docs/whatsapp/activacion.md).
Los pasos exactos en el panel de Meta: [`docs/whatsapp/meta-pasos.md`](docs/whatsapp/meta-pasos.md).

Pruebas: `npm run test:whatsapp` (canal), `npm run test:esquema` (SQL real),
`npm run test` (las tres).

## Entre colegas

El programa de recomendación con recompensa física. No es afiliación económica: no hay comisiones
ni niveles, solo llaveros para el negocio que recomienda.

- **Código permanente** por local (`barberias.codigo_recomendacion`), con enlace
  `https://julex.app/?ref=CODIGO`. El código viaja por `localStorage` hasta el alta y también se
  puede escribir a mano en el formulario.
- **Atribución única**: `crear_alta_publica()` registra la recomendación dentro de la misma
  transacción. Un negocio invitado no puede tener dos recomendadores. Un código inválido no bloquea
  el alta; simplemente no atribuye. Se rechazan el autorrecomendación por teléfono/correo y los
  códigos manipulados.
- **Premio condicionado**: el bloque de llaveros se congela al crear la recomendación (5 por
  defecto). El webhook de Stripe confirma el primer pago; la recompensa pasa a validación y solo se
  hace disponible cuando vence el plazo y la suscripción del invitado sigue activa.
- **Canje sin doble gasto**: cada recompensa es un bloque. Al pedir llaveros se reserva con
  `FOR UPDATE`; cancelar el pedido lo libera; enviarlo lo canjea. El pedido puede combinar bloques
  gratis con llaveros de pago (2 € cada uno).
- **Panel del propietario** en `/barbero/entre-colegas`: enlace, código, WhatsApp, compartir nativo,
  estados explicados sin datos privados y solicitud de llaveros.
- **Administración**: activar o pausar el programa, llaveros por recomendación, días de validación,
  coste estimado, invalidar con motivo, ajustes manuales auditados, pedidos y movimientos.
- **Métricas**: conversión, llaveros generados/entregados, coste estimado, MRR estimado de los
  locales recomendados, retención y porcentaje de locales que recomiendan.

Los precios, el alta, la cuota y el Escaparate no cambian. La migración `0053` y el webhook
`stripe-webhook` (versión con los eventos de recomendación) son las piezas nuevas de servidor.

## Tipo de negocio

La entidad `barberias` es el **local**, sea del sector que sea. Cada local guarda su `tipo`, y la app
usa ese dato para llamar a las cosas por su nombre. **El administrador lo elige al crear el local**;
después puede cambiarlo él desde la ficha del local, o el propio local desde Ajustes.

| Tipo | Pantalla | Puesto | Ficha del cliente |
|---|---|---|---|
| `barberia` | La cola | Sillón | Cómo corta |
| `peluqueria` | La agenda | Puesto | Preferencias de estilo |
| `unas` | Citas | Mesa | Diseño y preferencias |
| `tatuaje` | Citas | Estación | Diseño y notas del proyecto |
| `estetica` | Citas | Cabina | Tipo de piel y preferencias |
| `depilacion` | Citas | Cabina | Zonas y tolerancia |
| `canina` | Citas | Mesa | Ficha del perro |
| `spa` | Citas | Camilla | Preferencias y alergias |
| `auto` | La cola | Bahía | Ficha del vehículo |
| `taller` | Citas | Box | Ficha del vehículo |
| `otro` | Citas | Puesto | Notas del cliente |

El tipo también decide **con qué nace el local**: el nombre de su primer puesto y sus tres servicios
de partida. Una barbería arranca con Corte, Corte + barba y Niño; un salón de uñas, con Manicura,
Pedicura y Semipermanente; un lavadero, con Lavado, Lavado + aspirado y Detailing.

Lo que **no** cambia: los servicios, precios, duraciones y puestos son datos de cada local y se
editan en Ajustes. Una peluquería puede trabajar con cola y un estudio puede renombrar sus mesas.
El tipo solo cambia el vocabulario y los valores iniciales.

Un oficio entra en la lista solo si cambia al menos dos de estas cuatro cosas: cómo se llama el
puesto, cómo se llama el servicio, qué se apunta en la ficha del cliente y con qué servicios nace.
Si no cambia nada de eso, es una etiqueta comercial, no un oficio.

Está en `barberias.tipo` (enumerado `tipo_negocio`), en `src/lib/vocabulario.ts` —el único sitio con
las etiquetas— y en `sembrar_local()`, que siembra el puesto y los servicios de partida. Los oficios
que se añadieron después de la primera puesta en marcha llevan su `alter type` en
`supabase/migrations/0041_tipos_negocio.sql`.

---

## Qué funciona de verdad

Todo esto se ejecuta, muta datos y **sobrevive a recargar** (localStorage `julex.demo.v1`):

**Cola del día**
- Cliente en sillón con cronómetro en vivo, servicio y su «cómo corta».
- Terminar → registra la visita, sube el contador, actualiza última visita, comprueba la promoción y avisa si ha ganado un corte gratis.
- Pasar al sillón, marcar «no vino» (con confirmación), ver cerrados del día.
- Nuevo cliente desde la propia cola.

**Ficha del cliente**
- «Cómo corta» como bloque principal, editable en línea.
- Notas y preferencias editables; última visita, cortes y gastado.
- Llavero: código, fecha, copiar enlace y retirar (irreversible).
- Fidelización con sellos y recompensas aplicables.
- Historial completo de visitas.

**Alta rápida**
- Nombre, teléfono, cómo corta, notas y preferencias.
- Tres consentimientos separados (datos / avisos / recordatorios) con enlaces legales.
- Al guardar: código único, opción de vincular un llavero del lote y añadir a la cola.

**Llavero NFC (sin botón de leer)**
- `/nfc/:token` resuelve el chip y abre **dos puertas con la misma URL**: con la sesión de la
  barbería abre la ficha (vincular, ver, poner en cola); sin sesión —el móvil del propio cliente—
  le lleva a **su tarjeta**, con sus sellos y su reserva ya personalizada.
- El puente es una única función pública, `llavero_tarjeta(token)`, que devuelve **solo** el token
  opaco de la tarjeta: ni nombre, ni teléfono, ni historial. Lo que se ve después lo decide la
  tarjeta, con su PIN si lo tiene. La pantalla de la tarjeta, cuando llega desde un llavero, invita
  a poner PIN y ofrece al barbero volver a entrar con `?next=/nfc/...`.
- Funciona con la aplicación cerrada porque es una URL normal, como hará el sistema operativo.
- El llavero retirado muere para siempre: `llavero_tarjeta()` devuelve vacío y no revela a quién
  perteneció.
- Por eso **el llavero no necesita QR personal**: en su cara B basta el código corto (`PBL-7K4Q`)
  para el inventario. El QR del local (`/cita/<slug>`) es aparte, para quien entra sin llavero.

**Tarjeta del cliente**
- Cabecera de socio con el color de la barbería, saludo, próxima cita (con cancelación), sellos, historial.
- «Mis datos»: teléfono, preferencias, consentimientos, descarga en JSON y solicitud de baja.

**Reservas**
- Servicio → día → hora → confirmación, en una sola pantalla.
- Huecos reales según el horario del local (por defecto 10:00–20:00 cada 30 min), sin solapar con citas existentes, respetando la duración del servicio y sin horas pasadas.
- Elige por defecto el primer día con hueco. La cita nace **pendiente** y con su origen (`qr`, `web`, `llavero`, `manual`).
- Si el día no tiene huecos, **«Avísame si queda un hueco»**: el cliente deja nombre, teléfono,
  ventana de fechas y franja, y entra en la misma lista de espera que usa el asistente. No es una
  cita y no reserva nada.

**Agenda, panel y ajustes**
- Agenda por día con estados y acciones (confirmar, no vino, cancelar, nueva cita manual).
- **Editar una cita** (hora, día, servicio, puesto y profesional) sin salir del calendario; avisa si
  el puesto está ocupado.
- **Citas recurrentes**: «cada 2 semanas, 6 citas» en el mismo puesto y profesional; las fechas
  ocupadas se saltan y se avisa. Cada cita muestra su serie y se puede cancelar la serie entera.
- **Lista de espera del día** en la agenda: quién espera, para qué servicio y en qué fechas, con
  «Dar cita» (crea la ficha si hace falta), «Avisar» por WhatsApp y «Quitar».
- Panel: clientes, llaveros activos, citas del mes, ingresos, gráfico de 8 semanas, origen de citas e inactivos +30 días con recordatorio.
- Ajustes: **logo del local** (subida, recorte automático a 512 px y borrado), nombre, teléfono, dirección, color de marca, **horario** (días abiertos, hora de apertura y cierre y descanso, guardado de la semana entera), meta de fidelización, precios y duraciones, cuota calculada, exportación, reinicio de demo y cierre de sesión.

**Horario del local**
- Es del local, no de cada profesional: una fila de `horarios` por día abierto, con apertura, cierre
  y un descanso opcional. Un día cerrado es **un día sin fila**, que es como ya lo leían la reserva,
  la agenda y el asistente.
- Se edita en Ajustes y se guarda entera de una vez. La validación (cierre después de apertura,
  descanso dentro del horario) se hace en el cliente y otra vez en `guardar_horario()`.
- Cambiar el horario no cancela citas: solo cambia lo que se ofrece a partir de ahora.
- Necesita `supabase/migrations/0040_horario_editable.sql` aplicada **antes** de desplegar la app.
  Es aditiva (la tabla y sus políticas ya existían), así que la versión anterior sigue funcionando
  mientras se aplica.

**Consola del creador**
- Barberías con su cuota, inventario de llaveros (copiar URL del chip, probar), generación de lotes y registro de mensajes.

**Salida**
- **Salir** en la barra del local (a la derecha en escritorio, sexta celda en la barra inferior del móvil) y en el panel del administrador; **Cerrar** en la tarjeta del cliente y en la reserva.
- En el local y en el panel pide confirmación, cierra la sesión (Supabase o local) y vuelve a la portada; desde ahí, la cola vuelve a pedir acceso.
- En la tarjeta del cliente y en la reserva **no** cierra sesión: el barbero que abre la tarjeta que le enseña un cliente vuelve a la portada sin tener que entrar otra vez.

---

## Manual del negocio

`docs/Manual-JULEX-negocios.pdf` (17 páginas): qué es JULEX, cómo dejar el local listo, dar de alta
clientes, la cola, las citas, la ficha, la fidelización, el panel, los llaveros, la tarjeta del
cliente, el dinero, la privacidad y las averías típicas. Se genera desde `docs/manual/manual.html`
con `node scripts/manual-pdf.mjs`.

## Cumplimiento

Lo que está implantado y lo que no.

**Datos y permisos.** La casilla obligatoria del alta ya no es un consentimiento: es la constancia
de que se entregó la información de privacidad. Los permisos son tres, separados y desmarcados
—fidelización, preferencias y promociones—, y se pueden retirar desde la tarjeta. Los avisos de
turno son parte del servicio.

**Baja.** El cliente pide la baja desde su tarjeta: se apagan sus comunicaciones al momento y se crea
una **solicitud** que entra en la bandeja del local (Ajustes → Solicitudes de baja), con un mes de
plazo. El local elige **anonimizar** (se borran nombre, teléfono, notas y preferencias y se retira el
llavero; las visitas quedan sin datos personales) o **bloquear** (la ficha se conserva pero ni la
tarjeta ni el llavero vuelven a abrirla).

**Tarjeta.** El PIN es opcional, pero cuando la tarjeta llega desde un llavero la app invita a
ponerlo. Los clientes bloqueados o anonimizados no tienen tarjeta pública.

**Datos sensibles.** Las notas y las preferencias avisan de que no se guarden datos de salud, y el
formulario rechaza los términos inequívocos (alergias, medicación, diagnósticos…). «Cómo corta» ya
no es obligatorio.

**Textos.** `/legal` es el índice; cada documento vive en su ruta: `/aviso-legal`, `/privacidad`,
`/cookies`, `/condiciones`, `/encargo-tratamiento`, `/creditos`, `/accesibilidad`. Cada local tiene
las suyas: `/local/<slug>/legal`, `/privacidad`, `/reservas` y `/fidelizacion`, con su domicilio y su
correo legales (se piden al crear el local y se editan en Ajustes).

**Precio publicado.** No hay alta: al contratar se paga la **primera mensualidad de 25 € + IVA**, que
incluye **10 llaveros** (su material no se cobra). En la misma pantalla de alta se pueden añadir más
llaveros de 5 en 5, y se cobran en ese primer pago. Después, la cuota es de **25 €/mes + IVA, plana**:
no sube con los llaveros. A partir de ahí, cada llavero que se pida cuesta **2 € + IVA una sola vez**
(el material), siempre en pedidos de **5 en 5 llaveros como mínimo**; el cargo se apunta solo en
`cargos_llavero` al crear los llaveros y se marca cobrado desde la ficha del local. El panel del
administrador ofrece lotes de 5 y de 10. Los tres números viven en `src/lib/precios.ts`, en la
migración `0043_precios_25.sql` y en los precios de Stripe: se cambian juntos o no se cambian.

**Compañero de trabajo.** El panel abre con un saludo y un resumen de lo que
importa hoy: citas de mañana, huecos por cancelación con clientes a los que les encajan, clientes a
los que ya toca volver, reseñas recién terminadas y cumpleaños. Cada sugerencia trae el mensaje
escrito; se envía desde el WhatsApp del propio local con un enlace `wa.me` o desde su app de SMS, sin
API de Meta ni servicios externos. El compañero registra cada envío en `mensajes_log` con su motivo y,
cuando toca, el hueco propuesto, y mide resultados con reglas explícitas: una recuperación exige que
el cliente vuelva después; un hueco, que la cita se cree en ese mismo rato. Ventana de 30 días. Las
reseñas se proponen **una hora después** de cerrar la visita, con el enlace de Google que el local haya
guardado en el alta o en Ajustes. La lógica vive en `src/lib/companero.ts`; el cumpleaños se guarda en
`clientes.cumple`.

**Suscripciones anteriores.** Las que nacieron con el precio viejo (1 € por llavero, 15-40 €/mes) no
se cambian solas. `npm run migrar:suscripciones -- --precio price_…` enseña qué haría y
`-- --aplicar` las deja en una unidad de 25 €/mes sin prorrateo, conservando el complemento de
recepción. Necesita `STRIPE_SECRET_KEY` en el entorno.

**Cobro.** Cada local tiene `proximo_pago` y un `estado_cobro` que avanza solo:
`al_dia` → `pendiente` (venció hace menos de 8 días, todo sigue) → `lectura` (hasta 15 días: el local
no puede escribir, sus clientes sí reservar y usar su tarjeta) → `suspendido` (no entra, páginas
públicas ocultas y llaveros que dejan de abrir). `revisar_cobros()` aplica la escalera y corre a
diario con pg_cron (6:00); también se puede lanzar a mano desde el panel. El llavero no se retira:
se marca `suspendido` y vuelve al pagar. Desde la ficha del local, el administrador marca el mes
pagado (`marcar_pagado`) o suspende a mano con una nota (`suspender_local`). La suspensión manual no
la revierte el barrido.

**Alta a distancia.** `/alta` es pública: el negocio rellena sus datos y la dirección de envío, elige
cuántos llaveros quiere (10 incluidos y, si quiere más, de 5 en 5) y paga en el mismo flujo con
Stripe. La función `crear_alta_publica` crea la cuenta con el correo ya confirmado, siembra
servicios, sillón y horario, y genera los llaveros sin asignar. El pago cobra la primera mensualidad
de 25 € + IVA y, si añadió llaveros de más, su material a 2 € + IVA cada uno. La dirección queda en
la ficha del local, en el panel del administrador.

**Clientes perdidos.** El panel lista a quien lleva más de 60 días sin venir. Cada uno tiene dos
salidas: **«Baja»** manda una petición al administrador (`peticiones_admin`) para que retire el
llavero —el local no puede retirarlo solo—, y **«Mensaje»** ofrece SMS (abre la app de mensajes del móvil) o WhatsApp
(`wa.me`, con el número en formato internacional), con el texto y el enlace de reserva ya escritos. El mensaje solo se ofrece si
el cliente aceptó promociones, y queda registrado en `mensajes_log`. No hay proveedor de mensajería: el
mensaje sale del número del propio local.

**Pendiente, y no es código:** aceptar y conservar los DPA de Supabase y Cloudflare, revisar los
textos con un abogado antes de cobrar a un local real, y cerrar o redirigir el dominio antiguo de
Netlify. La retención aprobada (un año tras la última visita, seis meses las reservas no atendidas,
cinco años la facturación, noventa días los registros, treinta las copias) está escrita en
`/privacidad`, pero no hay todavía un proceso automático que la ejecute.

## Qué es real y qué falta

Real, sobre Supabase: cuentas con correo y contraseña, RLS por local, sillas con capacidad,
reservas sin dobles, cola con reparto automático, tarjeta del cliente por token, llaveros con
vinculación permanente y el panel de administrador con sus locales.

| Cosa | Estado |
|---|---|
| Lectura NFC | La hace el móvil del cliente al acercar el chip: abre `/nfc/:token`. La app no lee chips. |
| WhatsApp (recepción) | **Desplegado, sin línea.** Las cuatro funciones están activas; falta configurar el número, la verificación de Meta y una prueba real. `npm run preflight` dice qué falta. |
| WhatsApp / SMS (avisos de la app) | **Manual.** El compañero prepara el texto y abre WhatsApp o la app de SMS; el envío automático, sin intervención, sigue pendiente. |
| Cobro de la cuota | Suscripción de Stripe a **25 €/mes** (una unidad, no una por llavero). El panel la calcula igual para todos los locales. |
| Reseñas | **Construidas.** Se piden una hora después de cerrar la visita; la petición es manual y se mide. |
| Bonos, club y caja | No construidos. |
| Cobro real | Sin suscripciones activas; falta la primera prueba de pago real. |
| Alta desde el admin | Crea locales sin fecha de pago: no se cobran solos. |

Los ingresos se calculan **a precio de tarifa** a partir de visitas registradas; la caja real
(efectivo, tarjeta, bonos) no existe todavía.

## Grabar un llavero de verdad

El chip **no conoce al cliente**. Se graba en blanco, en el taller, y nunca se vuelve a escribir.

1. En `/admin`, pulsa **Generar lote de 15**. Cada llavero recibe un token aleatorio y un código legible (`PBL-7K4Q`).
2. En la ficha del local, cada fila del inventario tiene un botón para **copiar la URL del chip**:
   `https://julex.app/nfc/<token>`. Hazlo desde el móvil con el que vas a grabar.
3. Graba esa URL en un **NTAG213/215/216** con una app de escritura NDEF (por ejemplo NFC Tools):
   URL en texto plano, no un enlace de app ni un acortador. Copiar, pegar, acercar la etiqueta.
4. Etiqueta cada llavero con **su** código corto, para poder encontrarlo en el inventario.
5. Comprueba tocándolo con el móvil **sin sesión**: debe decir «Este llavero aún no tiene tarjeta».
6. En la barbería: el barbero lo acerca a su móvil → la app pide a quién se lo da → vinculado. Desde
   entonces, ese mismo llavero abre la ficha con el barbero y la tarjeta con el cliente.

**No lleva QR personal.** Desde la migración 0011 el chip basta para las dos puertas, así que en la
cara B solo va el código corto. El QR del local (`/cita/<slug>`) es otra cosa: se imprime desde
Ajustes y sirve para quien entra sin llavero.

Bloquear el chip como **solo lectura** (NFC Tools lo permite) evita que lo reescriban en la barbería,
pero es irreversible: hazlo solo cuando el dominio sea definitivo.

**Enlaces universales (pendiente de Fase 4).** Para que abra la PWA instalada en vez del navegador hacen falta:

- Un dominio propio con HTTPS.
- `apple-app-site-association` servido en `/.well-known/` y el entitlement `associated-domains` en la app iOS.
- `assetlinks.json` en `/.well-known/` con la huella SHA-256 del certificado Android.
- La PWA empaquetada (o una app nativa) para ambas tiendas.

Mientras eso no exista, la URL abre el navegador y funciona igual: es una consecuencia del diseño, no un fallo.

---

## Arquitectura

```
src/
  lib/
    types.ts     modelo de datos (barberías, clientes, llaveros, citas, cola, visitas, fidelización…)
    seed.ts      datos de demostración coherentes, con fechas relativas a hoy
    store.ts     estado único + localStorage + useSyncExternalStore
    actions.ts   todas las mutaciones del dominio (atender, vincular, reservar…)
    derive.ts    selectores y cálculos (cola del día, fidelidad, cuota, métricas)
    publico.ts   tarjeta y reserva sin sesión: misma forma de datos desde el almacén o desde las RPC
                 (ficha_publica, local_publico, huecos_publicos, solicitar_cita, cancelar_cita…)
    format.ts    fechas, dinero, duraciones, cronómetro
    ids.ts       identificadores y tokens
  components/    ui.tsx (botones, hojas, campos, avisos), Shell, Timer
  routes/        una pantalla por fichero
```

**Conectar Supabase** no obliga a rehacer la interfaz: `actions.ts` es la única puerta de escritura y `derive.ts` la única de lectura. Sustituir el store por consultas y las acciones por llamadas a Supabase mantiene las pantallas intactas.

Tablas previstas: `barberias`, `barberos`, `clientes`, `servicios`, `llaveros`, `citas`, `cola`, `visitas`,
`movimientos_fidelizacion`, `recompensas`, `mensajes_log`, `eventos`, `consentimientos`, `horarios`, `bloqueos_agenda`, `pagos`.

**El local.** La entidad `barberias` es en realidad el **local**: nombre, logo, teléfono, dirección, color de
marca y meta de fidelización. Está pensada para servir igual a una barbería, una peluquería o un salón de
uñas sin cambiar el modelo: el tipo del local (`barberias.tipo`) decide el vocabulario y los valores con
los que nace, y la portada habla de cualquier negocio que atienda con cita o cola.

**Logo.** En modo local se guarda como data URL WebP (máx. 512 px, ~7 KB). Con Supabase configurado se
sube a Storage (`logos/<barberia>/logo.webp`) y la tabla guarda solo la URL pública, con marca de
tiempo para que el móvil no siga enseñando el logo viejo. El recorte se hace en el navegador antes de
subir, así que nunca viaja una foto de 3 MB.

Notas para el paso a producción:

- Todas las entidades llevan `barberiaId`: RLS por barbería en cada tabla.
- La tarjeta del cliente y la reserva pública no deben leer la tabla `clientes` entera: vistas o funciones `security definer` por código/token.
- El rol del creador solo ve logística: nada de `comoCorta`, `notas`, `visitas` ni importes de la barbería.
- Los tokens de llavero son opacos y revocables; el token retirado no se reutiliza nunca.

---

## Reglas de producto ya cerradas

- **El llavero muere con el cliente.** Un llavero retirado no se reasigna: su token y su QR quedan muertos para siempre.
- **Sin planes.** Todo lo construido va incluido; no hay botones bloqueados ni mejoras de plan.
- **Cuota plana de 25 €/mes.** No depende de los llaveros: los 10 del alta van incluidos y cada uno de más cuesta 2 € una sola vez. No hay tope que alcanzar.
- **Demo aislada.** Clave `julex.demo.v1`, versión de seed en `SEED_VERSION`. Nada toca datos reales.

Datos de demostración: Barbería Pablo, 3 servicios (15 €/30 min, 22 €/45 min, 10 €/20 min), 6 clientes (P-0001…P-0006, con 3, 7, 12, 23, 1 y 9 cortes), 15 llaveros (uno retirado), 3 citas hoy y 3 mañana, dos clientes esperando, uno en el sillón y una promoción 10+1.

---

## Pruebas hechas (Chrome real, Playwright)

- Portada y simulador de llavero.
- Ruta protegida: `/barbero/cola` sin sesión → login → vuelta a la cola.
- Terminar un corte: visita registrada, contador a 24, toast, sillón libre, cliente en «cerrados».
- Pasar al siguiente: cronómetro arranca, cola se reordena.
- Ficha: lectura de todos los bloques, edición de «cómo corta», retirada de llavero con confirmación.
- Llavero en blanco → vinculación a un cliente → la misma pantalla pasa a ficha con su estado de cola.
- Llavero activo → añadir a la cola desde el toque.
- Alta rápida completa (P-0007), vinculación de llavero y persistencia tras recargar.
- Tarjeta del cliente, sellos, historial, próxima cita.
- Reserva: huecos reales, día por defecto con hueco, cita creada como pendiente y visible en la agenda.
- Panel con gráfico y cliente inactivo con recordatorio simulado.
- Consola del creador con inventario y cuota.
- `npm run typecheck` y `npm run build` en verde.

Pendiente de probar en hardware: lectura de un chip físico y enlaces universales.

---

## Lo que falta (y en qué orden)

Orden de cierre antes de abrir a clientes de pago:

1. **Prueba de pago real** con una tarjeta propia: alta, pago, webhook, local `al_dia`, `proximo_pago`
   y suscripción; después, reembolso o cancelación. Es el único bloqueo que no se puede sustituir con
   una revisión de código.
2. **Cobro de los locales creados desde el admin**: poner `pendiente` y `proximo_pago` al crearlos, o
   usar solo el alta pública. Decidir qué pasa con Barbería Centro y Barbería Pablo, hoy `al_dia` sin
   suscripción.
3. **Límite o captcha** en el alta y la reserva públicas.
4. **Monitorización** de errores y alertas.
5. **Pedido de llaveros solo tras el pago** (o comprobación obligatoria antes de enviar).
6. **Piloto con 3–5 locales**, con el primer pago mirado a mano.

Después: fotos reales de locales, caja, bonos y club, multi-barbero, y conectar la recepción por
WhatsApp (las funciones ya están desplegadas; falta línea, verificación de Meta y prueba real).

---

## Capturas

En `shots/`, generadas con el navegador real durante el desarrollo: portada en móvil y escritorio,
cola del día, ficha, tarjeta del cliente, reserva, panel, consola y el estado vacío de la cola.
