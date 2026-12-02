# Compañero JULEX · auditoría, implementación y validación

**Fecha:** 2 de diciembre de 2026
**Repositorio:** `/home/alexander/Escritorio/harness/julex`
**Estado:** migración `0054`, Edge Function `companero` y frontend desplegados y verificados en producción.
**Alcance:** convertir el asistente integrado en una forma completa de usar JULEX, sin romper la app existente.

---

## 1. Resumen ejecutivo

JULEX ya tenía dos asistentes: el del llavero (para clientes) y el “compañero de trabajo” del panel (tarjetas de sugerencias, sin conversación). Faltaba el paso que pedía la misión: **un compañero conversacional dentro de la app, con conocimiento de todas las funciones, datos reales, navegación y acciones con permisos**.

Se ha construido sobre lo que ya existía, no al margen:

- **Catálogo central de conocimiento** con 32 funciones reales, sus rutas, requisitos, ventajas, problemas habituales, precio y perfiles.
- **Registro de destinos de navegación** validado contra las rutas reales de `App.tsx`.
- **Herramientas de consulta y acción** con validación de argumentos, permisos y propuestas de escritura.
- **Confirmación en dos pasos**: el modelo propone; el usuario pulsa; el servidor ejecuta. Sin botón no hay cambio.
- **Migración `0054_companero.sql`** con conversaciones, propuestas, auditoría, funciones agregadas, RLS y ejecución idempotente.
- **Edge Function `companero`** con JWT del usuario, contexto por local, prompt construido con datos y bucle de herramientas.
- **Interfaz dentro de la app**: burbuja en todas las pantallas del local, panel conversacional, botones reales, tarjetas de confirmación y continuidad entre pantallas. La mascota cambia con el oficio del local.
- **Administración**: variante del compañero en `/admin` y `/admin/local/:id`, de solo lectura sobre locales/cobros.
- **Pruebas**: 174 comprobaciones unitarias, 327 de esquema en PostgreSQL real, 28 E2E del compañero y las 83 E2E preexistentes, todas en verde.

La conclusión corta: **el usuario ya puede preguntar, decidir y actuar sin saberse el menú**, y el sistema no se apoya en un prompt gigante ni en respuestas prefijadas.

---

## 2. Metodología

1. **Auditoría del repositorio** antes de tocar código:
   - `src/App.tsx`, rutas y layouts.
   - `src/routes/*` (cola, agenda, clientes, ficha, panel, ajustes, recepción, escaparate, entre colegas, admin).
   - `src/lib/actions.ts`, `repo.ts`, `derive.ts`, `store.ts`, `acceso.ts`, `publico.ts`.
   - `supabase/migrations/*` (esquema, RLS, RPC, automatizaciones).
   - Edge Functions existentes (`asistente`, WhatsApp, Stripe).
   - Pruebas (`tests/asistente.mjs`, `esquema.mjs`, `flujos.mjs`, `whatsapp.mjs`).
2. **Inventario funcional** (sección 3).
3. **Diseño de la capa nueva** con separación entre conocimiento, consulta, acción y presentación.
4. **Implementación por capas**: catálogo → cálculos → herramientas → SQL → Edge Function → UI → pruebas.
5. **Validación** con TypeScript, build, PGlite y Playwright.

La migración, la Edge Function y el frontend se han desplegado en el proyecto de producción `lgcaqzraqhecyzxkgujh` (commit `4cc281a`, CI de Cloudflare Pages en verde). Además, se hizo una prueba de humo real con un local temporal: autenticación, resumen, modelo y botones; el local y el usuario de prueba se borraron después.

---

## 3. Inventario real de JULEX

### 3.1. Pantallas y rutas

| Ruta | Para quién | Qué hace |
|---|---|---|
| `/` | Visitante | Portada, simulador de llavero y accesos. |
| `/funciones` | Visitante / negocio | Explica el producto. |
| `/alta` | Visitante | Alta pública con pago y llaveros. |
| `/barbero/login` | Equipo | Acceso con correo o demo. |
| `/barbero/cola` | Dueño / empleado | Cola, sillones, tiempos, cierre de servicio. |
| `/barbero/agenda` | Dueño / empleado | Citas por día, silla, creación, edición y series. |
| `/barbero/clientes` | Dueño / empleado | Directorio, búsqueda, filtros activos/inactivos. |
| `/barbero/clientes/:id` | Dueño / empleado | Ficha, historial, preferencias, llavero, tarjeta, premios. |
| `/barbero/alta` | Dueño / empleado | Alta de cliente. |
| `/barbero/panel` | Dueño / empleado | Métricas, resumen, reseñas, clientes perdidos, llaveros. |
| `/barbero/entre-colegas` | Dueño | Recomendaciones y recompensas. |
| `/barbero/escaparate` | Dueño | Página pública, galería, promociones, estadísticas. |
| `/barbero/ajustes` | Dueño | Local, horario, servicios, sillas, cuota, avisos, pago, escaparate, cumplimiento, equipo, datos. |
| `/panel/recepcion` | Dueño | WhatsApp: requisitos, conexión, modo prueba/real, actividad, espera, consumo. |
| `/admin` | Administrador | Locales, cuentas, cobros, pedidos, bajas, errores, Entre Colegas. |
| `/admin/local/:id` | Administrador | Ficha de un local: cuenta, cobro, envío, llaveros, tipo de negocio. |
| `/nfc/:token` | Cliente / equipo | Lectura del llavero; vinculación si está en blanco. |
| `/c/:token` | Cliente | Tarjeta personal, sellos, próxima cita, asistente. |
| `/c/:token/cita` · `/cita/:slug` | Cliente | Reserva pública. |
| `/recuperar`, `/nueva-clave` | Equipo | Recuperación de acceso. |
| `/legal`, `/aviso-legal`, `/privacidad`, `/cookies`, `/condiciones`, `/encargo-tratamiento`, `/creditos`, `/accesibilidad` | Todos | Textos legales. |
| `/local/:slug` | Visitante | Escaparate público. |
| `/local/:slug/legal`, `/privacidad`, `/reservas`, `/fidelizacion` | Visitante / cliente | Páginas legales y de reservas del local. |

### 3.2. Funciones (catálogo completo)

El catálogo ejecutable está en `supabase/functions/companero/catalogo.ts`. Estas son las 32 fichas:

| # | Función | Qué resuelve | Perfiles |
|---|---|---|---|
| 1 | Cola y mostrador | Quién espera, quién está en el sillón, cierre de servicio. | Dueño, empleado |
| 2 | Agenda | Citas del día, filtros por silla, estados. | Dueño, empleado |
| 3 | Crear cita | Cita manual con cliente, servicio, silla y profesional. | Dueño, empleado |
| 4 | Mover / editar cita | Cambio de hora, servicio, silla o profesional. | Dueño, empleado |
| 5 | Citas recurrentes | Series cada 1–4 semanas, hasta 12. | Dueño, empleado |
| 6 | Lista de espera | Clientes que reciben huecos liberados. | Dueño, empleado |
| 7 | Clientes | Directorio, búsqueda, filtros. | Dueño, empleado |
| 8 | Ficha del cliente | Historial, preferencias, notas, llavero, premios. | Dueño, empleado |
| 9 | Alta de cliente | Ficha nueva con consentimientos. | Dueño, empleado |
| 10 | Llaveros NFC | Identificación sin decir el nombre; vínculo permanente. | Dueño, empleado |
| 11 | Tarjeta pública | Página del cliente sin cuenta. | Dueño, empleado, cliente |
| 12 | Fidelización y premios | Un sello por servicio, premio a la meta. | Dueño, empleado, cliente |
| 13 | Reseñas | Petición una hora después de la visita. | Dueño, empleado |
| 14 | Panel del negocio | Cifras, actividad, origen de citas, clientes perdidos. | Dueño, empleado |
| 15 | Compañero JULEX | Uso conversacional de toda la app. | Dueño, empleado, admin |
| 16 | Escaparate | Página pública, galería, promociones, red de proximidad. | Dueño |
| 17 | Entre Colegas | Recomendar JULEX y ganar llaveros. | Dueño |
| 18 | Recepción por WhatsApp | Recepcionista virtual, modo prueba, espera, aprobaciones. | Dueño |
| 19 | Asistente del llavero | Chat del cliente al tocar su tarjeta. | Dueño |
| 20 | Ajustes del local | Nombre, dirección, color, logo, datos fiscales. | Dueño |
| 21 | Horario | Días, horas y descansos. | Dueño |
| 22 | Servicios y precios | Catálogo, tarifas y duración. | Dueño |
| 23 | Sillas y puestos | Capacidad simultánea. | Dueño |
| 24 | Equipo | Invitar/retirar empleados. | Dueño |
| 25 | Cuota y pagos | 25 €/mes, portal de Stripe, facturas. | Dueño |
| 26 | Avisos y asistente | Enlace de reseñas y asistente del llavero. | Dueño |
| 27 | Privacidad y cumplimiento | Consentimientos, bajas, textos legales. | Dueño |
| 28 | Administración | Locales, cuentas, cobros, llaveros. | Admin |
| 29 | Ficha de un local (admin) | Cuenta, cobro, envío y llaveros. | Admin |
| 30 | Alta de negocio | Contratación pública con pago. | Visitante, dueño |
| 31 | Página de funciones | Producto para visitantes. | Todos |
| 32 | Textos legales | Documentos legales. | Todos |

Cada ficha incluye: resumen, para qué sirve, cómo se usa, ruta, requisitos, ventajas, problemas habituales y si está incluida en la cuota.

### 3.3. Datos accesibles

- **Local:** nombre, slug, tipo, teléfono, dirección, zona horaria, estado de cobro, próximo pago, enlace de reseñas, escaparate y recepción activos.
- **Clientes:** ficha, teléfono, código, token público, consentimientos, cumpleaños, preferencias, notas, llavero, premios, historial de visitas, última visita, citas futuras.
- **Agenda:** citas, estados, origen, servicio, profesional, silla, series, bloqueos, lista de espera y ofertas.
- **Operación:** cola del día, sillones, tiempos, servicios, precios, duración, equipo y citas por profesional.
- **Negocio:** citas de hoy/mañana/semana/mes, ingresos a tarifa, clientes nuevos, activos, inactivos, a punto de volver, servicio más pedido, día más lleno, profesional con más citas.
- **Llaveros:** total, activos, sin asignar, retirados y vínculo con cliente.
- **Crecimiento:** reseñas pendientes, escaparate (publicación, fotos, promociones, visitas), Entre Colegas (recomendaciones, recompensas, pedidos), recepción (estado, modo, conversaciones, aprobaciones).
- **Cuenta:** cuota, estado, próximo pago, complementos, suscripción.
- **Administración:** locales, dueños, estado de cobro, material pendiente, envíos, llaveros, incidencias.

### 3.4. Acciones ejecutables

| Acción | Cómo se ejecuta | Confirmación |
|---|---|---|
| Crear cita | `crear_cita()` | Sí, propuesta |
| Mover cita | `editar_cita()` | Sí, propuesta |
| Cancelar cita | `UPDATE citas` + trigger de espera | Sí, propuesta |
| Cambiar estado de cita | `UPDATE citas` | Sí, propuesta |
| Crear cliente | `companero_confirmar()` → inserción con código | Sí, propuesta |
| Añadir a la cola | `companero_confirmar()` → `cola` | Sí, propuesta |
| Aplicar premio | `aplicar_recompensa()` | Sí, propuesta |
| Vincular llavero | `UPDATE llaveros` | Sí, propuesta |
| Preparar mensaje | Texto + enlace `wa.me`; no envía | El usuario abre WhatsApp |
| Navegar | `resolverDestino()` | No; solo botón |
| Consultar | RPC agregadas | No |

### 3.5. Permisos reales

| Capacidad | Dueño | Empleado | Admin | Cliente | Visitante |
|---|---|---|---|---|---|
| Cola, agenda, clientes | Sí | Sí | No | No | No |
| Crear/editar/cancelar citas | Sí | Sí | No | Solo las suyas (token/PIN) | No |
| Ajustes, precios, horario, sillas | Sí | No | No | No | No |
| Equipo | Sí | No | No | No | No |
| Cuota y facturas | Sí | No | No | No | No |
| Escaparate / Recepción / Entre Colegas | Sí | No | No | No | No |
| Panel del negocio | Sí | Sí | No | No | No |
| Administración de locales | No | No | Sí | No | No |
| Tarjeta y fidelización propias | No | No | No | Sí | No |
| Reserva pública | No | No | No | Sí | Sí |

Además, una cuenta en `lectura` o `suspendido` puede consultar pero no escribir. Esa regla se aplica en el prompt, en las herramientas y en `companero_proponer`/`companero_confirmar`.

### 3.6. Automatizaciones existentes

- Reseña programada una hora después de cerrar la visita.
- Oferta automática de un hueco cancelado a la lista de espera compatible.
- Recordatorios y avisos de WhatsApp (reclamación por cron).
- Barrido diario de cobros (`revisar_cobros`) y suspensión escalonada.
- Maduración de recompensas de Entre Colegas y validación tras el primer pago.
- Limpieza de conversaciones, eventos y límites de peticiones.
- Trigger de coherencia de llaveros (activo ↔ cliente).
- Trigger de protección del escaparate activo y de los cargos de llaveros.

### 3.7. Brechas detectadas antes de implementar

1. El asistente del llavero solo atendía al cliente; no había chat para el equipo.
2. El “compañero de trabajo” del panel eran tarjetas calculadas, sin conversación ni acciones.
3. No existía un catálogo único de funciones: el conocimiento estaba repartido entre pantallas y README.
4. No había navegación asistida ni botones contextuales.
5. No había propuestas de escritura con confirmación ni auditoría de acciones.
6. No había consultas agregadas para que un agente viera el negocio sin cargar toda la base.
7. El filtro de clientes inactivos existía en la UI, pero no se podía enlazar desde fuera.
8. La agenda no aceptaba una fecha por URL.
9. La ficha no abría la edición por URL.
10. Los ajustes no tenían anclas para llegar a una sección concreta.

---

## 4. Qué se ha implementado

### 4.1. Arquitectura

```
Usuario
  │
  ├── UI: src/components/Companero.tsx (staff) / CompañeroAdmin.tsx (admin)
  │      · pantalla actual, burbujas, botones, confirmaciones
  │
  ├── Cliente: src/lib/companeroCliente.ts
  │      · Supabase → Edge Function `companero`
  │      · demo → motor local determinista
  │
  ├── Edge Function: supabase/functions/companero/index.ts
  │      · JWT → perfil real (barberos/admins)
  │      · contexto mínimo + resumen
  │      · bucle de herramientas (máx. 6 turnos)
  │      · registro de conversación y coste
  │
  ├── Conocimiento: catalogo.ts
  │      · 32 funciones, 30 destinos, permisos, precios
  │
  ├── Datos: consultas.ts (cálculos puros) + RPC SQL agregadas
  │
  ├── Acciones: herramientas.ts
  │      · consultas y propuestas; nunca escritura directa
  │
  └── SQL: 0054_companero.sql
         · conversaciones, mensajes, acciones, RLS
         · companero_proponer / companero_confirmar (idempotente)
         · resumen, clientes, agenda, huecos, equipo, cola, llaveros,
           suscripción, escaparate, recepción
```

Principio: **el modelo propone, el servidor decide y el usuario confirma**. El prompt no concede permisos; las herramientas disponibles sí.

### 4.2. Catálogo central

`catalogo.ts` es la fuente única. Contiene:

- `FUNCIONES`: 32 fichas.
- `DESTINOS`: 30 destinos con ruta, perfiles y parámetros.
- `PLAN` y `CUOTA`: 25 €/mes, 10 llaveros, 2 € por extra, 5 € Escaparate, 10 € Recepción.
- `permisosDe(perfil, estadoCobro)`: matriz de capacidades.
- `resolverDestino(id, contexto)`: valida perfil, parámetros y ruta.
- `buscarFunciones(consulta, límite, perfil)`: búsqueda con palabras vacías y sin acentos.
- `indiceParaPrompt(perfil)`: índice compacto para el prompt.

Añadir una pantalla nueva es añadir una ficha y un destino; no hay que reescribir el agente.

### 4.3. Herramientas

**Consulta (sin efectos):**

`resumen_negocio`, `clientes`, `agenda`, `huecos`, `servicios`, `equipo`, `llaveros`, `cola`, `suscripcion`, `escaparate_estado`, `recepcion_estado`, `buscar_funcion`, `navegar`.

**Escritura (siempre propuesta):**

`crear_cita`, `mover_cita`, `cancelar_cita`, `marcar_cita`, `crear_cliente`, `anadir_cola`, `aplicar_recompensa`, `vincular_llavero`, `preparar_mensaje`.

Cada herramienta declara:

- Esquema JSON de argumentos; `validarArgumentos()` rechaza campos que sobran, tipos incorrectos, fechas mal formadas y strings demasiado largos.
- Permiso requerido (`verPanel`, `crearCitas`, `verCuota`, etc.).
- Si escribe, solo se ofrece cuando la cuenta puede escribir.
- Descripción pensada para que el modelo sepa cuándo usarla y cuándo no.

### 4.4. Confirmación y auditoría

1. El modelo llama a una herramienta de escritura.
2. La herramienta resuelve cliente/servicio/cita y valida el hueco.
3. `companero_proponer()` guarda una fila `propuesta` con herramienta, argumentos, resumen, riesgo y clave idempotente.
4. La UI recibe una acción `confirmar` con el id y el resumen.
5. El usuario pulsa. `companero_confirmar()`:
   - bloquea la fila con `for update`;
   - comprueba que sigue pendiente y que no han pasado 15 minutos;
   - comprueba el estado de cobro;
   - ejecuta la rama correspondiente;
   - marca `ejecutada` o `fallida`;
   - devuelve el resultado.
6. Un segundo clic recibe `ya_resuelta`. La misma propuesta pendiente no se duplica (`unique index` parcial).

La tabla `companero_accion` es además el registro de auditoría: quién, qué, con qué argumentos, cuándo y con qué resultado.

### 4.5. Edge Function

`supabase/functions/companero/index.ts`:

- CORS y `POST`.
- `Authorization: Bearer <JWT>`; resuelve el usuario con `auth.getUser(token)`.
- Límite de 80 peticiones / 10 minutos por usuario.
- `companero_perfil()`: rol, local, estado de cobro.
- Historial de 10 mensajes de la conversación propia.
- Un solo `companero_resumen()` por turno; el resto se consulta si hace falta.
- Prompt construido con: identidad, perfil, local, pantalla, resumen, reglas, plan, índice del catálogo y hasta 3 fichas relevantes.
- Modelo compatible con OpenAI (`deepseek-flash` por defecto), `max_tokens` 700, máximo 6 turnos.
- Sin clave: responde en modo prueba con el catálogo y botones; no gasta IA.
- Registra mensajes, tokens y coste.
- Errores: `sin_sesion`, `sin_local`, `sin_servicio`, `tope`, `derivado`.

### 4.6. Interfaz

**Staff (`Companero.tsx`):**

- Burbuja fija en todas las pantallas del local.
- Cabecera con pantalla actual y perfil (`dueño` / `equipo`).
- Sugerencias iniciales distintas para dueño y empleado.
- Historial que sobrevive a la navegación dentro de la sesión.
- Botones de navegación, confirmación, WhatsApp y copiar.
- El botón de confirmación se desactiva al pulsarlo.
- El panel se cierra al navegar.

**Administración (`CompaneroAdmin.tsx`):**

- Burbuja en `/admin` y `/admin/local/:id`.
- Consulta locales y cobros; no opera la agenda de un local.
- Botones a `/admin` y `/admin/local/:id`.

**Cliente (`Asistente.tsx`):**

- Se mantiene el chat existente en la tarjeta.
- Se añaden accesos directos: «Pedir cita», «Mi próxima cita», «Mis sellos».
- La cabecera usa la mascota del oficio (`MascotaCompanero`) en lugar de una inicial.

### 4.7. Navegación con filtros reales

Se añadieron:

- `Clientes`: lee `?filtro=inactivos|activos|todos` y `?q=` al cargar; los botones actualizan la URL.
- `Agenda`: lee `?fecha=AAAA-MM-DD` y `?nueva=1`; calcula el offset del día y lo mantiene al cambiar la URL.
- `Ficha`: lee `?editar=1` y abre la edición.
- `Ajustes`: anclas `#local`, `#horario`, `#servicios`, `#puestos`, `#cuota`, `#avisos`, `#escaparate`, `#cumplimiento`, `#equipo`, `#datos`; desplazamiento al cargar.
- `Panel`: anclas `#resenas` y `#sin-venir`.

Así los botones no son decorativos: llevan a una pantalla que existe, con el filtro o la sección aplicada.

---

## 5. Seguridad y fiabilidad

| Riesgo | Medida |
|---|---|
| Suplantación | El servidor resuelve el usuario por JWT; no acepta `barbero_id` del cliente. |
| Aislamiento entre locales | Todas las RPC comprueban `p_barberia = mi_barberia()` o `soy_admin()`; RLS en conversaciones y acciones. |
| Escritura desde el navegador | `companero_accion` solo tiene política de lectura; las escrituras pasan por `security definer`. |
| Acción no confirmada | Las herramientas de escritura crean propuesta; `companero_confirmar` es la única puerta. |
| Doble ejecución | `for update` + estado `ejecutando` + índice único de propuestas pendientes. |
| Acción caducada | 15 minutos; se marca `caducada`. |
| Cita duplicada | `crear_cita()`/`editar_cita()` validan hueco, silla y bloqueos; cerrojo por local. |
| Cuenta bloqueada | `companero_proponer` y `companero_confirmar` rechazan `lectura`/`suspendido`. |
| Inyección de instrucciones | El prompt declara que los datos de herramientas son datos, no órdenes; los argumentos se validan contra esquema. |
| Rutas inventadas | `resolverDestino()` solo acepta ids del registro y perfiles autorizados. |
| Fuga de datos al modelo | Se envía un resumen agregado; listas limitadas a 12–40 filas; sin historial de dinero ajeno. |
| Fechas y zonas | `Europe/Madrid`, `instanteEnZona()`, claves locales sin `Z`; SQL usa `at time zone` del local. |
| Errores del proveedor | `llm_XXX`, `tope`, `sin_servicio`; la UI no confirma nada que no se haya ejecutado. |
| Respuestas inventadas | Regla explícita + catálogo + herramientas; si no hay dato, se dice. |
| Coste descontrolado | Límite de peticiones, 6 turnos, 700 tokens de salida, resumen agregado, índice de catálogo. |

---

## 6. Pruebas y evidencias

### 6.1. Comandos ejecutados

```bash
npm run typecheck          # sin errores
npm run build              # build de producción correcto
npm run build:demo         # build demo correcto
node tests/asistente.mjs   # 38/38
node tests/companero.mjs   # 174/174
node tests/esquema.mjs     # 327/327
node tests/whatsapp.mjs    # 88/88
node tests/flujos.mjs      # 83/83
node tests/companero-e2e.mjs # 28/28
```

### 6.2. Qué cubre cada suite

**`tests/companero.mjs` (174):**

- Catálogo: 32 fichas, ids únicos, rutas reales, destinos existentes, perfiles.
- Permisos: dueño, empleado, solo lectura, admin.
- Navegación: filtros, ficha, admin, destino desconocido, perfil sin permiso.
- Cálculos: citas de hoy/mañana, ingresos, activos/inactivos, servicio top, llaveros, agenda, clientes a punto de volver.
- Herramientas: consulta, propuesta de cita, hora local convertida a UTC, hueco no disponible, validación de argumentos, navegación, mensaje preparado.
- Empleado: no recibe cuota/escaparate; no recibe escritura en solo lectura.
- Prompt: identidad, cifras, ficha relevante, regla de no inventar, tamaño acotado, saludo.

**`tests/esquema.mjs` (327, PGlite/PostgreSQL 18):**

- Migraciones aplicadas.
- Tablas, RLS y funciones.
- Alta de local, sillas, llaveros, cola, fidelización, PIN, reservas, series, espera, Stripe, Entre Colegas.
- Compañero: perfil, resumen, clientes, servicios, llaveros, agenda, equipo, cola, cuota, escaparate, recepción, huecos.
- Propuesta de cliente y de cita; confirmación única; doble confirmación; cola; cancelación; auditoría; aislamiento entre locales; perfil admin.

**`tests/companero-e2e.mjs` (28, Chrome headless sobre build demo):**

- El Compañero está y se abre.
- Responde con cifras reales y botón al panel.
- Lista clientes perdidos y aplica `?filtro=inactivos`.
- Encuentra «Servicios y precios» y lleva a `#servicios`.
- Propone una cita, no la crea, confirma y la crea una sola vez.
- Lleva a la agenda del día correcto.
- La tarjeta del cliente conserva su asistente y sus accesos.
- Perfil empleado: no ve navegación de dueño, no recibe botón de precios y se le dice que los lleva el dueño.
- Sin errores de JavaScript.

**`tests/flujos.mjs` (83):** la suite preexistente sigue en verde: portada, legales, alta, cola, agenda, ficha, panel, escaparate, recepción, Entre Colegas, service worker, salida y llavero.

**`tests/whatsapp.mjs` (88):** el canal de WhatsApp no se ha tocado y sigue en verde.

### 6.3. Evidencias manuales

- Capturas y trazas de la sesión de Playwright en `.dsh/playwright-output/` (no forman parte del repositorio).
- Comprobación manual del flujo: login demo → Compañero → «¿Cómo va el negocio?» → panel → «¿Qué clientes estoy perdiendo?» → clientes inactivos → «Llévame a cambiar los precios» → Ajustes → «Cita para Marco mañana a las 17:00» → confirmar → agenda del 3 de diciembre.

---

## 7. Informe final solicitado

### 7.1. Qué conoce ahora el agente

- Las 32 funciones reales de JULEX, con para qué sirven, cómo se usan, dónde están, requisitos, ventajas, problemas y precio.
- El plan: 25 €/mes + IVA, 10 llaveros incluidos, 2 € por llavero extra, 5 € Escaparate, 10 € Recepción, pedido mínimo de 5.
- Los perfiles y sus límites: dueño, empleado, administrador, cliente, visitante.
- El estado de la cuenta: al día, pendiente, solo lectura, suspendida.
- La pantalla en la que está el usuario y el contexto de la conversación.
- Las rutas reales y los filtros disponibles.
- Qué acciones requieren confirmación y cuáles son solo consulta.

### 7.2. Qué datos puede consultar

Clientes, historial, última visita, frecuencia, preferencias, cumpleaños, consentimientos, llaveros, citas, agenda, huecos, servicios, precios, equipo, cola, espera, reseñas, escaparate, recepción, cuota, suscripción y métricas del negocio. Todo filtrado por el local del usuario y por su perfil.

### 7.3. Qué acciones puede ejecutar

Previa confirmación: crear, mover, cancelar y marcar citas; crear clientes; añadir a la cola; aplicar premios; vincular llaveros. Sin confirmación: consultar, explicar, navegar y preparar mensajes (el envío lo decide el usuario).

### 7.4. A qué pantallas puede dirigir

Cola, agenda (día concreto o formulario), clientes (todos, activos, inactivos, búsqueda), ficha de cliente y edición, alta de cliente, panel, reseñas, clientes perdidos, escaparate, Entre Colegas, recepción, ajustes (local, horario, servicios, puestos, cuota, avisos, privacidad, equipo), admin, ficha de local de admin, funciones y legales.

### 7.5. Qué elementos interactivos incorpora

- Botones de navegación reales.
- Botones de confirmación con resumen y nivel de riesgo.
- Botones de WhatsApp y copiar.
- Chips de sugerencia.
- Tarjetas de resumen dentro del chat (texto estructurado).
- Indicador de pantalla y perfil.
- Historial persistente durante la sesión.
- Accesos rápidos en la tarjeta del cliente.

No se han añadido gráficos nuevos para no recargar el asistente; los datos ya están en el panel y el Compañero enlaza a él.

### 7.6. Qué pruebas ha superado

Todas las de la sección 6: 174 unitarias, 327 de esquema, 28 E2E del Compañero, 83 E2E de regresión, 88 de WhatsApp y 38 del asistente del llavero. Typecheck y build correctos.

### 7.7. Qué limitaciones permanecen

1. **Falta validación con usuarios reales.** La prueba de producción se hizo con un local temporal y se borró después; falta que un dueño y un empleado reales usen el Compañero durante unos días y revisar sus respuestas.
2. **El Compañero de administración es de solo lectura.** Consulta locales y cobros y explica funciones; no crea locales ni cambia cobros desde el chat.
3. **El asistente del cliente mantiene su motor actual.** Se le añadieron accesos rápidos, pero no se reescribió su Edge Function ni se le dieron las herramientas nuevas del equipo.
4. **La búsqueda de clientes es limitada.** No usa `unaccent`; se ha añadido `translate` para vocales y ñ, pero nombres con caracteres muy raros pueden no encontrarse.
5. **La creación de citas usa `validar_hueco()`.** Respeta horario, descanso y bloqueos; el dueño no puede meter una cita fuera de horario desde el chat (sí desde la agenda con `editar_cita`).
6. **El coste no tiene un tope por local en servidor.** Hay límite de peticiones y topes del proveedor; falta un presupuesto mensual por local como el del asistente.
7. **No hay caja real ni inventario.** Los ingresos son a precio de tarifa; el Compañero lo dice y no inventa.
8. **El modo demo es determinista.** No usa IA; cubre los flujos principales, no cualquier frase. En producción el modelo real amplía la cobertura.
9. **La auditoría de acciones no tiene pantalla propia.** Se consulta en base de datos; no hay un historial visual para el dueño.
10. **La conversación del admin no se guarda.** No tiene barbería propia y `companero_conversacion` exige una.

### 7.8. Qué costes adicionales puede generar

- **IA:** el prompt ronda 8.700 caracteres (~2.200 tokens) y el resumen/tool results añaden 300–1.500 tokens. Una respuesta de hasta 700 tokens. Con los precios configurados por defecto (0,30 $/millón de entrada y 1,20 $/millón de salida), un turno simple sale aproximadamente **0,002–0,004 $**; con dos rondas de herramientas, **hasta 0,006 $**. A 1.500 turnos/mes por local, **3–9 $/mes** de IA, además de la cuota.
- **Base de datos:** las RPC agregadas y las tablas nuevas añaden lecturas y escrituras pequeñas; el coste depende del plan de Supabase. No se guarda la base entera ni se envían volcados al modelo.
- **Latencia:** una consulta de resumen + una o dos rondas de modelo; el modo demo es instantáneo. La UI muestra «Mirando…» y no bloquea la app.
- **Sin clave de IA:** el Compañero responde en modo prueba con el catálogo, sin coste.

Para controlar el gasto: poner un límite mensual en el proveedor, mantener `COMPANERO_PRECIO_*` actualizado y revisar `companero_conversacion` (tokens y coste por local).

---

## 8. Despliegue

### 8.1. Estado en producción (2 dic 2026)

- Proyecto: `lgcaqzraqhecyzxkgujh` (`julex`).
- Migración `0054_companero.sql`: aplicada en una transacción. Verificadas las tablas `companero_conversacion`, `companero_mensaje` y `companero_accion`, y las 15 funciones `companero_*`.
- Edge Function `companero`: desplegada con `--use-api`; responde `401` sin sesión y `200` con un JWT válido.
- Prueba real: usuario temporal, local temporal, inicio de sesión, llamada a la función con «¿Cómo va el negocio?». Respondió con las cifras reales del resumen y dos botones; coste registrado `0,003953 $` (11.664 tokens de entrada, 378 de salida). Después se borraron el local y el usuario de prueba; no quedan restos.
- Frontend: desplegado por el CI de Cloudflare Pages con el commit `4cc281a`; verificado en `https://julex.app` con un local temporal (login real, burbuja, respuesta con cifras y botones).
- Limpieza: el local y el usuario temporales se borraron; no quedan restos.

### 8.2. Repetir el despliegue

1. Aplicar la migración:

   ```bash
   npx supabase db push
   # o aplicar supabase/migrations/0054_companero.sql en el SQL editor
   ```

2. Configurar secretos (los mismos del asistente o propios):

   ```bash
   npx supabase secrets set \
     COMPANERO_LLM_URL=... \
     COMPANERO_LLM_KEY=... \
     COMPANERO_LLM_MODEL=deepseek-flash
   ```

3. Desplegar la función:

   ```bash
   npx supabase functions deploy companero --remote=lgcaqzraqhecyzxkgujh --use-api --yes
   ```

4. Comprobar:
   - Entrar como dueño, abrir el Compañero, preguntar «¿Cómo va el negocio?».
   - Entrar como empleado y comprobar que no aparecen ajustes ni precios.
   - Proponer una cita y confirmarla; verla en la agenda.
   - Confirmar dos veces la misma propuesta y comprobar `ya_resuelta`.
   - Entrar como admin y abrir el Compañero en `/admin`.

5. Volver a ejecutar `npm run test` y `node tests/companero-e2e.mjs` contra el build demo antes de publicar.

---

## 9. Archivos nuevos y modificados

**Nuevos**

- `supabase/functions/companero/catalogo.ts`
- `supabase/functions/companero/consultas.ts`
- `supabase/functions/companero/fechas.ts`
- `supabase/functions/companero/herramientas.ts`
- `supabase/functions/companero/prompt.ts`
- `supabase/functions/companero/admin.ts`
- `supabase/functions/companero/types.ts`
- `supabase/functions/companero/index.ts`
- `supabase/migrations/0054_companero.sql`
- `src/components/Companero.tsx`
- `src/components/CompaneroAdmin.tsx`
- `src/lib/companeroCliente.ts`
- `src/lib/companeroLocal.ts`
- `tests/companero.mjs`
- `tests/companero-e2e.mjs`

**Modificados**

- `src/App.tsx` (montaje lazy del Compañero)
- `src/components/Asistente.tsx` (accesos rápidos del cliente)
- `src/routes/Admin.tsx`, `AdminLocal.tsx` (Compañero de administración)
- `src/routes/Clientes.tsx` (filtros por URL)
- `src/routes/Agenda.tsx` (fecha y nueva cita por URL)
- `src/routes/Ficha.tsx` (edición por URL)
- `src/routes/Ajustes.tsx` (anclas y scroll)
- `src/routes/Panel.tsx` (anclas)
- `package.json` (scripts de prueba)
- `README.md` (documentación)
- `tests/esquema.mjs` (pruebas del Compañero en SQL)

---

## 10. Conclusión

El Compañero ya no es un chatbot pegado a la app: es una capa de conocimiento, datos y acciones sobre las mismas reglas de JULEX. Sabe lo que existe, consulta lo que puede, propone lo que cambia y lleva al usuario a la pantalla exacta. Lo que no sabe lo dice; lo que no puede, no lo ofrece; lo que ejecuta, lo confirma y lo registra.

La migración, la función y el frontend ya están desplegados y probados con una clave de IA real. Queda revisar el resultado con usuarios de los tres perfiles. Es el siguiente paso, no un requisito de diseño.
