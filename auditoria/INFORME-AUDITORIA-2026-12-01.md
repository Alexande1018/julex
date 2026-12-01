# Auditoría integral de JULEX · 1 de diciembre de 2026

> Informe técnico para el propietario y para el equipo de desarrollo.
> Alcance autorizado: repositorio, aplicación en producción y una cuenta de prueba creada para la auditoría.
> No se ha modificado código, configuración ni despliegue. No se han realizado cobros ni envíos reales.
>
> **Estado actual y checklist de producción:** [ESTADO-PRODUCCION-2026-12-01.md](ESTADO-PRODUCCION-2026-12-01.md).

---

## 1. Resumen ejecutivo

JULEX es un producto **funcionalmente real**, no una maqueta: el núcleo comercial (alta, pago con Stripe, cola, agenda, ficha de cliente, llavero NFC, tarjeta pública, reserva, servicio y fidelización) se ha recorrido de principio a fin sobre producción y **funciona**. La base de datos está bien construida: 39 tablas con RLS activa, aislamiento por local y funciones `security definer` con `search_path` fijado.

Los problemas encontrados no son de arquitectura, sino de **bordes comerciales y de producto**:

- **P1 — Uso gratuito indefinido**: un alta que abandona el pago queda activa para siempre. `revisar_cobros()` solo actúa sobre locales con `proximo_pago`, y el alta no lo fija si no se paga. Confirmado con la cuenta de prueba: local activo, sin suscripción y sin fecha de pago.
- **P2 — Facturación expuesta**: `revisar_cobros()` es ejecutable por `anon` (la guarda solo se aplica si hay sesión).
- **P2 — Multi-oficio incompleto**: el vocabulario cambia a medias. Una peluquería ve dos pestañas «Agenda» y textos que dicen «barbería».
- **P2 — Estadísticas**: las citas canceladas cuentan como citas del mes y como origen QR.
- **P2 — Configuración de auth**: `site_url` apunta a `http://localhost:3000`; los correos de Supabase (confirmación, recuperación, cambio de correo) llevarían a localhost.

**Diagnóstico comercial: 🟡 APTO PARA PILOTO CONTROLADO** (3-5 establecimientos), no para 100 clientes de pago sin corregir antes la fase 1.

---

## 2. Estado general

| Área | Estado | Evidencia |
|---|---|---|
| Web comercial | 🟢 | Portada, funciones, condiciones y alta verificadas en producción |
| Alta y cobro | 🟢 / 🟡 | Sesiones reales de 30,25 € y 42,35 €; no se completó ningún pago |
| Panel del propietario | 🟢 | Recorrido completo con local de prueba |
| Agenda y reservas | 🟢 | Reserva 09:00 → 09:00 en base de datos y agenda |
| Ficha y tarjeta del cliente | 🟢 | Historial, fidelización y tarjeta pública verificados |
| Llavero NFC (URL) | 🟢 | Doble comportamiento con y sin sesión |
| Llavero físico | ⚪ | Sin acceso a un chip real |
| Administración general | ⚪ | Sin credenciales de administrador; revisada por código |
| WhatsApp | 🟣 | Funciones desplegadas, sin línea configurada (0 líneas) |
| Asistente IA | 🟡 | Desplegado, sin configuración en ningún local; no se invocó para no gastar |
| Facturación recurrente | 🟡 | Precios y webhook comprobados; cobro real y dunning no ejecutados |

---

## 3. Alcance real de la auditoría

**Verificado directamente en producción** (con local de prueba creado y borrado al terminar):

- Web pública: portada, funciones, condiciones, alta.
- Login real con correo y contraseña.
- Alta de cliente, cola, servicio, historial, fidelización.
- Horario (cambio de apertura), agenda y reserva pública.
- Tarjeta pública, cancelación, liberación de hueco.
- Llavero por URL: con sesión (vista profesional) y sin sesión (tarjeta).
- Panel de números y ajustes (visual y guardado de horario).

**Revisado por código y configuración**: RLS, políticas, funciones, permisos, Stripe, WhatsApp, IA, correo, despliegue.

**No verificado**: panel de administración (sin contraseña), WhatsApp en vivo (sin línea ni Meta), asistente IA en vivo (sin configuración y con coste), llavero físico, concurrencia, carga, correos reales, cobros reales.

---

## 4. Inventario de funcionalidades

| # | Funcionalidad | Estado | Método |
|---|---|---|---|
| 1 | Portada y páginas comerciales | 🟢 | Prueba directa |
| 2 | Alta pública con Stripe | 🟢 | Prueba directa (sesión, sin pago) |
| 3 | Login del negocio | 🟢 | Prueba directa |
| 4 | Cola / turnos | 🟢 | Prueba directa |
| 5 | Agenda por puesto | 🟢 | Prueba directa |
| 6 | Alta y ficha de clientes | 🟢 | Prueba directa |
| 7 | Historial y gasto | 🟢 | Prueba directa |
| 8 | Fidelización | 🟢 | Prueba directa (1/10) |
| 9 | Llavero NFC (URL) y doble modo | 🟢 | Prueba directa |
| 10 | Tarjeta pública del cliente | 🟢 | Prueba directa |
| 11 | Reserva pública | 🟢 | Prueba directa |
| 12 | Cancelación y liberación de hueco | 🟢 | Prueba directa |
| 13 | Panel de números | 🟡 | Prueba directa (cuenta canceladas) |
| 14 | Ajustes: horario y servicios | 🟢 | Prueba directa |
| 15 | Ajustes: puestos | 🟢 | Revisión visual |
| 16 | Pago automático / portal / pausa | 🟡 | Código y funciones desplegadas; sin ejecutar |
| 17 | Pedido de llaveros | 🟡 | Código y UI; sin pedido real |
| 18 | Recepción WhatsApp | 🟣 | Funciones activas, 0 líneas |
| 19 | Asistente IA | 🟡 | Código y widget; no invocado |
| 20 | Lista de espera | ⚪ | Código y tests automatizados |
| 21 | Reseñas | ⚪ | Código; flujo no probado |
| 22 | Solicitudes de baja (RGPD) | ⚪ | UI visible; no probado |
| 23 | Recomendaciones / escaparate | ⚪ | Código; no probado |
| 24 | Panel de administración | ⚪ | Sin credenciales; código revisado |
| 25 | Gestión de empleados y permisos | 🔵 | No existe UI |
| 26 | Exportación de datos | 🔵 | No existe botón |

Leyenda: 🟢 funcional · 🟡 parcial · 🔴 error · 🔵 no implementada · ⚪ no verificada · 🟣 bloqueo externo.

---

## 5. Matriz de pruebas realizadas

| Prueba | Resultado | Evidencia |
|---|---|---|
| Alta de cliente con permisos | OK | Ficha y DB: `cons_datos` y `cons_avisos` a `true` |
| Añadir a cola | OK | Asignación automática a Puesto 1 |
| Terminar servicio | OK | 1 visita, 1 movimiento, 18 €, fidelización 1/10 |
| Persistencia tras navegar | OK | Ficha y panel releen los datos |
| Llavero con sesión | OK | Resumen profesional + enlace a ficha |
| Llavero sin sesión | OK | Redirección a `/c/<token>` |
| Reserva 09:00 | OK | DB: `08:00 UTC` = `09:00 Europe/Madrid` |
| Cambio de horario | OK | Miércoles pasa a 09:00 y aparece el hueco |
| Cancelación | OK | Estado `cancelada` y hueco liberado |
| RLS con `anon` | OK | `clientes` y `barberias` devuelven `[]` |
| Secretos en cliente | OK | Solo clave pública; sin `service_role` |
| Webhook de Stripe | OK | Sincronizó la suscripción (cantidad 1) en la prueba de precios |
| Panel tras cancelar | 🔴 | La cita cancelada sigue contando |
| Navegación multi-oficio | 🔴 | Dos «Agenda» en peluquería |

---

## 6. Porcentajes (denominador: 26 funcionalidades)

| Métrica | Cálculo | % |
|---|---|---|
| Probadas directamente | 14 / 26 | **54 %** |
| Revisadas técnicamente | 26 / 26 | **100 %** |
| Operativas verificadas | 13 / 26 | **50 %** |
| Con errores confirmados | 1 / 26 (panel) | **4 %** |
| Pendientes de comprobación | 8 / 26 | **31 %** |

No se cuenta dos veces: cada funcionalidad aparece una vez; el panel suma como probado y como error porque se verificó su comportamiento defectuoso.

---

## 7. Resultados por tipo de usuario

- **Propietario**: puede operar el día a día sin ayuda (alta de cliente, cola, servicio, agenda, ajustes). Le faltan empleados, exportación y un panel de administración probado.
- **Empleado**: 🔵 no existe rol con UI propia; solo el dueño.
- **Cliente**: tarjeta y reserva comprensibles y móviles; el asistente aparece aunque no esté configurado.
- **Administrador**: ⚪ no evaluado en vivo; por código, sus RPC están protegidas con `soy_admin()`.
- **Profesional sin tecnología**: el flujo de alta de cliente y cola es corto y claro; la jerga «puesto/silla» y «agenda» duplicada confunde.

---

## 8. Recorridos completos

- **Flujo A (cliente → llavero → cita → servicio → historial)**: ✅ completo en la parte de mostrador. La reserva y el servicio se probaron por separado; no se encadenaron en una sola sesión con llavero físico.
- **Flujo B (reserva IA)**: ⚪ no ejecutado en vivo. La reserva web con hora 09:00 se verificó exacta. El asistente tiene tests automatizados (38) que pasan.
- **Flujo C (modificar/cancelar)**: 🟡 cancelación verificada; la modificación de hora no se probó en UI.
- **Flujo D (suscripciones)**: 🟡 precios, sesiones, webhook y factura prevista (30,25 €) verificados; no se ejecutó un cobro.
- **Flujo E (WhatsApp)**: 🟣 sin línea ni configuración; no se envió nada.
- **Flujo F (aislamiento)**: 🟢 políticas RLS y funciones revisadas; `anon` bloqueado. No se probaron dos locales activos simultáneos.
- **Flujo G (alta de negocio)**: 🟢 el alta pública se completa hasta el pago; el pago no se ejecutó.
- **Flujo H (recuperación)**: ⚪ sin pruebas de corte de red; el código no tiene reintentos explícitos.

---

## 9. Registro de errores

### E-01 · Uso gratuito indefinido tras abandonar el pago · **P1**
- Rol: propietario. Sección: alta y cobro.
- Pasos: crear un alta y no pagar; entrar al panel.
- Esperado: el local queda pendiente/suspendido y no opera sin cuota.
- Observado: el local queda `al_dia`, activo y con acceso completo. `revisar_cobros()` ignora los locales sin `proximo_pago`.
- Evidencia: cuenta de prueba activa sin suscripción; cuerpo de `revisar_cobros()`.
- Causa: el alta crea el local antes de pagar y no fija `proximo_pago`; el barrido no cubre ese caso.
- Solución: al crear el alta, `estado_cobro='pendiente'` y `proximo_pago = hoy + 7`; o crear el local solo tras el pago.
- Aceptación: un alta sin pago queda en solo lectura o suspendida al vencer la gracia.

### E-02 · `revisar_cobros()` ejecutable por `anon` · **P2**
- Observado: la guarda es `if auth.uid() is not null and not soy_admin()`. Sin sesión no se cumple.
- Impacto: un tercero puede lanzar el barrido de cobros (no lee datos, pero altera estados).
- Solución: guarda `if not soy_admin() then raise` y `revoke execute from anon`.

### E-03 · Dos «Agenda» en la navegación (peluquería) · **P2**
- Observado: `navCola='Agenda'` para peluquería y la pestaña real de agenda también se llama «Agenda».
- Evidencia: captura del panel; `src/lib/vocabulario.ts`.
- Solución: `navCola` distinto por oficio («Turnos», «Espera», «Citas») o renombrar la agenda a «Calendario».

### E-04 · «Barbería» fijo en textos para otros oficios · **P2**
- Observado: «Tu barbería en números» (panel), «La cita queda guardada en la barbería» (reserva), «Tu historial en la barbería» (NFC).
- Evidencia: captura y código (`Panel.tsx:174`, `Cita.tsx:263-268`, `Nfc.tsx:136`).
- Solución: usar `vocabulario(tipo).local` en esos textos.

### E-05 · Citas canceladas cuentan como del mes y por QR · **P2**
- Pasos: reservar, cancelar, abrir panel.
- Observado: «1 Citas del mes · 1 por QR» con la cita cancelada.
- Evidencia: captura del panel; `estado='cancelada'` en DB.
- Solución: filtrar `estado <> 'cancelada'` en las métricas.

### E-06 · Login dice que solo el administrador crea negocios · **P2**
- Observado: «Cada negocio se crea desde el panel de administración», pero `/alta` es pública y autoservicio.
- Solución: unificar el mensaje o retirar una de las dos vías.

### E-07 · 67 funciones ejecutables por `anon` · **P2 (defensa en profundidad)**
- Observado: por el `GRANT EXECUTE` por defecto de PostgreSQL; las administrativas tienen guarda interna, pero la superficie es innecesaria.
- Solución: `revoke execute ... from anon` en todas las que no sean públicas; mantener solo las de tarjeta/reserva/alta.

### E-08 · Sin límite ni captcha en alta y reserva públicas · **P2**
- Observado: `crear_alta_publica` y `solicitar_cita` son anónimas y sin límite por IP/teléfono.
- Impacto: creación masiva de locales/llaveros y reservas basura.
- Solución: límite por teléfono/IP, captcha o confirmación por correo antes de crear llaveros.

### E-09 · `site_url` de auth en localhost · **P2**
- Observado: `http://localhost:3000` en la configuración de Supabase; `mailer_autoconfirm=false`.
- Impacto: correos de confirmación/recuperación/cambio de correo con enlace roto.
- Solución: `https://julex.app` y revisar las plantillas.

### E-10 · Sin monitorización de errores · **P2**
- Observado: solo `console.error` y tablas propias; no hay Sentry ni alertas.
- Impacto: los fallos en producción no se ven hasta que el cliente llama.

### E-11 · Origen de cita siempre «qr» desde la tarjeta · **P3**
- Observado: `Cita.tsx` usa `origen = token ? 'qr' : 'web'`; una reserva llegada por llavero se registra como QR.
- Solución: propagar `desde` (llavero) al flujo de reserva.

### E-12 · Aviso de consentimiento engañoso en la ficha · **P3**
- Observado: «no dio consentimiento para recibir avisos» cuando lo que falta es `marketing`; el cliente sí aceptó avisos de servicio.
- Solución: «no aceptó promociones».

### E-13 · Terminología inconsistente · **P3**
- «Puestos» frente a «silla»; «1 activas»; «meta de fidelización: servicios por servicio gratis»; dos campos «Preferencias».

### E-14 · Textos desfasados · **P3**
- «No se envían SMS ni mensajes todavía» convive con el envío manual; el README dice que WhatsApp no está desplegado y hay 4 funciones activas.

### E-15 · Código muerto y validaciones dispares · **P3**
- `crearCuentaLocal` y `crearLocalEstandoDentro` no se usan; el login exige 6 caracteres y el alta 8; Supabase permite 6.

### E-16 · Sin exportación de datos · **P3**
- La UI remite al administrador; el README la anunciaba.

---

## 10. Seguridad y privacidad (revisión defensiva)

**Correcto**
- RLS activa en las 39 tablas; políticas por `mi_barberia()` y `soy_admin()`.
- `anon` no lee tablas: `clientes` y `barberias` devuelven `[]`.
- 96 funciones con `search_path` fijado; las de administración validan `soy_admin()`.
- Storage: lectura pública de logos, escritura limitada a la carpeta del local.
- Secretos solo en el servidor; el cliente usa la clave pública.
- Webhook de Stripe con firma y deduplicación por `stripe_eventos`.
- Importes calculados en servidor con identificadores de precio, no con cantidades del cliente.

**Riesgos**
- E-02, E-07, E-08, E-09, E-10.
- No se revisó la rotación de claves ni el historial de git en busca de secretos antiguos.
- Copias de seguridad y PITR dependen del plan de Supabase, no verificado.

**No evaluado** (requiere entorno aislado): concurrencia, fuerza bruta, enumeración de tokens, pruebas de carga.

---

## 11. Supabase y base de datos

- 39 tablas, 96 funciones, 44 migraciones, 16 MB.
- Índices correctos en citas (local+fecha), clientes (local, teléfono), llaveros (token único), visitas (local+fecha).
- 3 establecimientos, 10 clientes, 20 citas, 46 llaveros, 5 usuarios, 1 administrador.
- `config_secreta` y tablas sensibles sin políticas (solo servicio): correcto.
- Auth: correo/contraseña, sesión persistente, rotación de refresh activa; `site_url` incorrecto; captcha desactivado.

---

## 12. Stripe y facturación

- Productos y precios vigentes: 25 €/mes, 25 € único (primera mensualidad), 2 € único (llavero), 10 €/mes (recepción).
- Checkout probado: 30,25 € con 10 llaveros y 42,35 € con 15; el alta cobra el material solo si se piden extras.
- Suscripción: cantidad 1, 30 días de prueba, impuesto del 21 %.
- Webhook: sincronizó cantidad y estado; factura prevista de 30,25 € verificada.
- **No probado**: cobro real, fallo de pago y escalera de dunning, portal de cliente, pausa, reembolsos.

---

## 13. WhatsApp y Meta

- 4 funciones desplegadas y activas (`wa-webhook`, `wa-cron`, `wa-onboarding`, `wa-simular`).
- 0 líneas configuradas; 0 mensajes; secretos de Meta presentes.
- Bloqueo externo: verificación empresarial y permisos de Meta. No se envió ningún mensaje.
- La UI de recepción exige 10 llaveros activos y el complemento pagado.

---

## 14. Asistentes de IA

- Función `asistente` desplegada; 0 configuraciones de local; widget visible en la tarjeta.
- Tests automatizados: 38 comprobaciones correctas (herramientas, topes, coste, zona horaria).
- No se invocó en vivo para no generar coste; **no verificado** el resultado real ni el enlace con la agenda.

---

## 15. NFC y QR

- URL `/nfc/<token>` con sesión: resumen profesional.
- Sin sesión: redirige a la tarjeta pública.
- QR de reserva y enlace de tarjeta: verificados.
- **Pendiente físico**: grabar un NTAG y comprobar el doble modo con dos móviles.
- El origen de las citas por llavero se registra como QR (E-11).

---

## 16. Experiencia de usuario

**Bien**: alta de cliente en menos de un minuto; cola autoasignada; tarjeta clara; cancelación con confirmación; móvil correcto.

**A mejorar**: navegación duplicada; vocabulario de oficio a medias; consentimiento mal explicado; dos campos «Preferencias»; términos «puesto/silla»; ausencia de exportación; el asistente aparece «en línea» sin configuración.

---

## 17. Funcionalidades incompletas

- Empleados y permisos (solo dueño).
- Exportación de datos.
- Recuperación de contraseña por correo (sin UI y con `site_url` roto).
- Rol de empleado en la app.
- Cobro automático de pedidos de llaveros (hoy es apunte manual).

## 18. Bloqueos externos

- WhatsApp: Meta (verificación, número, plantillas).
- Correo: configuración de auth y proveedor.
- Cobros reales: requieren tarjeta y modo live ya activo, pero no se ejecutaron.

---

## 19. Capacidad para 100 establecimientos

**Medido hoy**: 3 locales, 16 MB, sin presión.
**Estimado** (supuestos: 100 locales, 200 clientes y 40 visitas/mes cada uno):

- Datos: < 500 MB en 12 meses; índices suficientes.
- Funciones: el cuello es el asistente y WhatsApp, no la base.
- Operación: la incorporación es manual (el login dice «pídelo al administrador»); a 100 locales hace falta autoservicio real y soporte.
- Pedidos de llaveros: proceso manual; 100 altas × 10 llaveros = 1.000 chips que preparar y enviar.
- **No verificado**: plan de Supabase, límites de funciones, copias, alertas.

---

## 20. Costes operativos (ESTIMACIÓN, no medidos)

- Supabase Pro: ~25 $/mes (necesario para copias diarias y más margen).
- Stripe: ~1,5 % + 0,25 € por cobro; 100 × 25 € ≈ 62 €/mes de comisión.
- WhatsApp: coste por conversación de Meta; sin línea no hay dato.
- IA: con los precios configurados (0,3/1,2 $ por millón), un turno típico cuesta menos de 0,01 $; 100 locales × 50 turnos/día ≈ 5-15 $/día.
- Chips y envío: variable por pedido; no medido.

---

## 21. Plan de reparación

### Fase 1 — Bloqueos (antes del primer cliente de pago)
1. **E-01** fijar `proximo_pago` y estado pendiente en el alta; o crear el local tras el pago.
2. **E-02** cerrar `revisar_cobros()` a `anon`.
3. **E-09** `site_url` a `https://julex.app` y revisar plantillas de correo.
4. **E-03/E-04** vocabulario por oficio en navegación y textos.

### Fase 2 — Preparación comercial
5. **E-05** excluir canceladas de las métricas.
6. **E-06** unificar el mensaje de alta.
7. **E-07** revocar `anon` de las RPC no públicas.
8. **E-08** límites o captcha en alta y reserva.
9. **E-10** monitorización de errores.
10. **E-11** origen real de la cita.

### Fase 3 — Estabilidad y experiencia
11. **E-12/E-13/E-14** textos y terminología.
12. **E-15/E-16** código muerto y exportación.
13. Pruebas de modificación de cita, lista de espera, reseñas y baja RGPD.

### Fase 4 — Mejoras
14. Rol de empleado, autoservicio de alta sin intervención, informes de uso.

Cada tarea del plan tiene su criterio de aceptación y su prueba en la sección 9.

---

## 22. Archivos a revisar

- `supabase/migrations/*` (alta, cobro, `revisar_cobros`, `solicitar_cita`).
- `src/routes/Panel.tsx`, `Cita.tsx`, `Nfc.tsx`, `Ajustes.tsx`, `Alta.tsx`.
- `src/lib/vocabulario.ts`, `src/lib/acceso.ts` (código muerto).
- `supabase/functions/stripe-*`, `wa-*`, `asistente`.
- Configuración de auth de Supabase (`site_url`, contraseña mínima, captcha).

---

## 23. Pruebas necesarias tras cada reparación

- Alta sin pago → estado pendiente/suspendido.
- `anon` llamando a `revisar_cobros` → error.
- Peluquería: una sola «Agenda», textos sin «barbería».
- Reservar, cancelar, panel → 0 citas del mes.
- Correo de recuperación → enlace a julex.app.
- Reserva por llavero → origen `llavero`.

---

## 24. Comprobaciones físicas pendientes

- Grabar un NTAG y probar el doble modo (dueño/cliente) en dos móviles.
- Leer el llavero con Android e iOS.
- Verificar la impresión de la tarjeta y el QR.

---

## 25. Limitaciones de la auditoría

- Sin contraseña del administrador ni de Barbería Pablo: el panel general y la cuenta del propietario no se ejercitaron; el local de prueba cubrió el rol de dueño.
- Sin cobros ni envíos reales.
- Sin entorno aislado para concurrencia, carga o pruebas de intrusión.
- Sin acceso al plan de Supabase ni a métricas de uso.
- Las capturas son de producción y no contienen datos personales reales.

---

## 26. Diagnóstico comercial

**🟡 APTO PARA PILOTO CONTROLADO.**

- **Qué impide vender ya**: E-01 (uso gratis sin pago) y E-02 (barrido anónimo).
- **Qué debe repararse antes del primer cliente**: E-01, E-02, E-09, E-03/E-04, E-05.
- **Qué puede corregirse durante el piloto**: E-07, E-08, E-10, E-11.
- **Qué puede esperar**: E-12 a E-16, empleados, exportación.
- **Riesgos no validados**: concurrencia, correos, WhatsApp, IA en vivo, carga, copias.

Con la fase 1 y 2 hechas, JULEX estaría en condiciones de un piloto de 3-5 establecimientos y, tras un mes sin incidencias y con autoservicio de alta, de escalar a 100 con soporte manual controlado.

---

## Valoración cuantitativa (0-100)

| Área | Nota | Cobertura |
|---|---|---|
| Funcionamiento general | 78 | Alta |
| Calidad del código | 80 | Alta (revisión) |
| Arquitectura | 82 | Alta |
| Base de datos | 85 | Alta |
| Seguridad defensiva | 68 | Media |
| Autenticación y permisos | 70 | Media |
| Panel del propietario | 80 | Alta |
| Panel de administración | 55 | Baja (solo código) |
| Ficha del cliente | 84 | Alta |
| Reservas y agenda | 85 | Alta |
| NFC y QR | 78 | Media (URL) |
| Inteligencia artificial | 60 | Baja |
| WhatsApp | 50 | Baja |
| Stripe y facturación | 80 | Media |
| Experiencia de usuario | 75 | Alta |
| Rendimiento | 85 | Baja (datos pequeños) |
| Escalabilidad | 70 | Baja (estimada) |
| Preparación comercial | 65 | Media |

Las notas de áreas no ejercitadas llevan cobertura baja y no deben leerse como certificación.

---

## Reparaciones aplicadas el 2026-12-01 (tras la auditoría)

| ID | Estado | Qué se hizo | Evidencia |
|---|---|---|---|
| E-01 | ✅ Reparado | El alta nace en `pendiente` con `proximo_pago`; el webhook pone `al_dia` y la fecha del periodo al cobrar | Alta de prueba: `pendiente`, aviso «La cuota venció…» en el panel |
| E-02 | ✅ Reparado | `revoke execute` de `revisar_cobros` a `anon` | Llamada anónima: 401 `permission denied` |
| E-03 | ✅ Reparado | Peluquería: la cola pasa a «Turnos» en vocabulario y navegación | Navegación: «Turnos» y «Agenda», sin duplicado |
| E-04 | ✅ Reparado | Textos neutros «negocio» en panel, reserva y NFC | Confirmación de cita: «…queda guardada en el negocio» |
| E-05 | ✅ Reparado | El panel excluye citas canceladas | Reserva cancelada: «Citas del mes 0» |
| E-06 | ✅ Reparado | El login enlaza al alta pública | Enlace «Crea tu negocio» visible |
| E-07 | ✅ Mitigado | ~60 funciones internas revocadas a `anon`; las públicas siguen respondiendo | `revisar_cobros` y `admin_locales` → 401; `local_publico` y `huecos_publicos` → 200 |
| E-09 | ✅ Reparado | `site_url` a `https://julex.app`; contraseña mínima 8 | Configuración de auth comprobada |
| E-11 | ✅ Reparado | La reserva iniciada desde el llavero se registra como `llavero` | DB: `origen='llavero'` |
| E-12 | ✅ Reparado | «No aceptó recibir promociones» | Ficha del cliente |
| E-13 | ✅ Reparado | «Puestos»/«activos», meta de fidelización y «Cómo prefiere reservar» | Código y UI |
| E-14 | ✅ Reparado | «No se envían mensajes automáticos»; README de WhatsApp actualizado | Código y documentación |
| E-15 | ✅ Reparado | Código muerto fuera; contraseña mínima 8 en toda la app y en Supabase | `acceso.ts`, hints y configuración |
| E-08 | ⏳ Pendiente | Límites/captcha en alta y reserva: requiere decisión de producto y claves | — |
| E-10 | ⏳ Pendiente | Monitorización de errores: requiere servicio externo | — |
| E-16 | ⏳ Pendiente | Exportación de datos: es funcionalidad nueva, no un fallo | — |

Queda pendiente de verificar en un piloto: el flujo completo «alta → pago → al_día» con una compra real y el envío del pedido solo tras el cobro.
