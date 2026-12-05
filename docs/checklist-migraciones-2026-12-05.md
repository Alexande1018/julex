# Checklist de migraciones 0057–0061 (2026-12-05)

Estado verificado en producción (`lgcaqzraqhecyzxkgujh`, comprobación de ChatGPT):
las funciones y tablas nuevas **no existen** todavía. El workflow de `main`
solo genera y aprueba `supabase/aplicar_todo.sql`; **no aplica migraciones**.
El merge debe coordinarse con la aplicación de 0057, 0058, 0059, 0060 y 0061.

## Qué añade cada migración

### 0057_arreglos_2026_12_05.sql
- `llaveros_incluidos_alta()` → 10.
- `vincular_llavero(p_token text, p_cliente uuid)` (security definer).
- `auditar_cambio()` + triggers en `suscripciones`, `llaveros` y `pedidos_llavero`.
- `auditar_barberia()` ahora registra también sin `auth.uid()` (webhook).
- `clientes_consentimiento` (tabla) + `registrar_consentimiento(...)`.
- `entre_colegas_codigo_nuevo()` con bytes de uuid.

### 0058_alta_y_consentimiento_2026_12_05.sql
- `crear_alta_publica(...)`: `email_confirmed_at` NULL y local `activo = false`.
- `activar_local_al_confirmar()` + trigger en `auth.users`.
- `registrar_consentimiento_cita(p_cita uuid, p_version text)`.
- `lista_espera`: columnas `cons_avisos boolean not null default false` y `verificado_en timestamptz`.
- `registrar_consentimiento_espera(p_espera uuid, p_version text)`.
- `escaparate_sesion()` (primera versión; la definitiva es de 0059).

### 0059_cita_consentimiento_y_sesion.sql
- `solicitar_cita_con_consentimiento(...)` (cita y consentimiento en una transacción).
- `escaparate_sesiones` (tabla) y `escaparate_sesion()` definitiva.
- `validar_sesion_escaparate()` + trigger en `escaparate_eventos`.

### 0060_autorreferencia_y_resumen.sql
- `marcar_autorreferencia()` + trigger en `entre_colegas_recomendaciones` (NIF, correo legal, teléfono o email de acceso).
- `entre_colegas_madurar()` no libera las marcadas para revisión.
- `admin_resumen()`: agregados para la cabina del administrador.

## ⚠️ `aplicar_todo.sql` NO es el mecanismo de upgrade

`supabase/aplicar_todo.sql` junta **todas** las migraciones (60) y sirve para
**instalar una base limpia** (proyecto nuevo, staging desde cero). Ejecutarlo
sobre producción **vuelve a aplicar las migraciones históricas**: el esquema
base ya existe y muchas no son idempotentes (ALTER, DROP, triggers, políticas),
así que puede fallar a mitad y dejar el esquema inconsistente.

En producción se aplican **solo los ficheros incrementales**, uno a uno y en orden.

### 0061_espera_atomica_y_wa_fail_closed.sql
- `pedir_espera_con_consentimiento(...)`: espera y consentimiento en una transacción, con opt-in obligatorio.
- Se retira `registrar_consentimiento_espera` a anon/authenticated (aceptaba cualquier espera_id).
- `wa_ofertas_reclamar`: solo reclama ofertas de teléfonos con `cons_avisos` y `verificado_en` (fail-closed; sin OTP no se envía nada).

## Orden y forma segura de aplicar (solo los incremental 0057–0061)

> No ejecutar todavía: pendiente de revisión del diff y de aprobación explícita.

Por cada fichero, en este orden: `0057_arreglos_2026_12_05.sql`,
`0058_alta_y_consentimiento_2026_12_05.sql`,
`0059_cita_consentimiento_y_sesion.sql`,
`0060_autorreferencia_y_resumen.sql`,
`0061_espera_atomica_y_wa_fail_closed.sql`.

1. **Antes de empezar**: confirmar backup/PITR del proyecto (hoy no verificado)
   o `pg_dump` del esquema. Anotar el estado actual (ver consultas de abajo).
2. **Revisar el diff** del fichero concreto que se va a aplicar.
3. **Aplicar solo ese fichero** con el script, que acepta cualquier .sql:
   `DATABASE_URL="postgresql://..." node scripts/aplicar-sql.mjs supabase/migrations/0057_arreglos_2026_12_05.sql`
   (o pegar el contenido de ese único fichero en el SQL Editor de Supabase).
4. **Verificar entre pasos** con las consultas de abajo; si el paso falla, parar,
   inspeccionar qué quedó a medias y **no** volver a ejecutar el mismo fichero a
   ciegas: comprobar primero si el objeto ya existe.
5. Repetir 2–4 con el siguiente fichero.
6. Si algo deja el esquema inconsistente, usar el rollback de abajo y, si hace
   falta, restaurar el backup.

## Verificación después de aplicar

```sql
select proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public'
   and proname in ('vincular_llavero','registrar_consentimiento','registrar_consentimiento_cita',
                   'registrar_consentimiento_espera','escaparate_sesion',
                   'solicitar_cita_con_consentimiento','validar_sesion_escaparate','activar_local_al_confirmar');
select table_name from information_schema.tables
 where table_schema = 'public' and table_name in ('clientes_consentimiento','escaparate_sesiones');
select column_name from information_schema.columns
 where table_schema = 'public' and table_name = 'lista_espera'
   and column_name in ('cons_avisos','verificado_en');
select tgname from pg_trigger where not tgisinternal
   and tgname in ('auditar_suscripciones','auditar_llaveros','auditar_pedidos_llavero',
                  'activar_local_al_confirmar','validar_sesion_escaparate');
```

## Rollback (solo si hay que deshacer; perdería los consentimientos nuevos)

Se puede deshacer por pasos, empezando por el último fichero aplicado. No borra
el esquema base: solo los objetos que añaden 0057–0061.

```sql
drop trigger if exists validar_sesion_escaparate on public.escaparate_eventos;
drop function if exists public.validar_sesion_escaparate();
drop table if exists public.escaparate_sesiones;
drop function if exists public.solicitar_cita_con_consentimiento(text, uuid, timestamptz, text, text, text, origen_cita, text, uuid, text);

drop trigger if exists activar_local_al_confirmar on auth.users;
drop function if exists public.activar_local_al_confirmar();
drop function if exists public.registrar_consentimiento_espera(uuid, text);
alter table public.lista_espera drop column if exists verificado_en;
alter table public.lista_espera drop column if exists cons_avisos;
drop function if exists public.registrar_consentimiento_cita(uuid, text);

drop table if exists public.clientes_consentimiento;
drop function if exists public.registrar_consentimiento(text, uuid, text, text, boolean);
drop function if exists public.vincular_llavero(text, uuid);
drop function if exists public.auditar_cambio();
drop trigger if exists auditar_suscripciones on public.suscripciones;
drop trigger if exists auditar_llaveros on public.llaveros;
drop trigger if exists auditar_pedidos_llavero on public.pedidos_llavero;
```

`crear_alta_publica`, `auditar_barberia`, `llaveros_incluidos_alta` y
`entre_colegas_codigo_nuevo` quedan con la definición anterior en 0053/0048 si
se necesita revertirlas: no hay `drop` automático.

## Configuración que la app necesita después de migrar

- `app.escaparate_secret` (opcional): sin él la sesión del Escaparate sigue
  emitiéndose y validándose por tabla; no se rompe.
- SMTP de Supabase: necesario para el correo de confirmación del alta. Si no
  está, el alta avisa y el local queda inactivo (no se inventa el envío).
- Captcha (Turnstile/hCaptcha) y proveedor OTP: no configurados; las funciones
  siguen limitando por IP y no se activa nada que dependa de ellos.
- WhatsApp: sin verificación de Meta; no se envía nada real.
