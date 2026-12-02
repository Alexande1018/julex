/**
 * Comprueba que las migraciones son SQL válido y que las reglas de negocio
 * se sostienen, sobre un Postgres real (WASM, en memoria).
 *
 *   node tests/esquema.mjs
 *
 * No sustituye a probar contra Supabase: verifica sintaxis, restricciones,
 * funciones y RLS, que es justo lo que se rompe al escribir el esquema a ciegas.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

const DIR = 'supabase/migrations';
let fallos = 0;
let total = 0;

function ok(condicion, titulo, detalle = '') {
  total++;
  if (!condicion) fallos++;
  console.log(`${condicion ? '  ok  ' : ' FALLO'} ${titulo}${detalle ? ` — ${detalle}` : ''}`);
}

// pgcrypto sí, porque el PIN de la tarjeta se guarda con bcrypt y hay que
// comprobar contra Postgres que el hash y el bloqueo por intentos funcionan.
const db = new PGlite({ extensions: { pgcrypto } });

/* Entorno mínimo que Supabase ya trae: roles, auth y storage. */
async function preparar() {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;

    create schema auth;
    create table auth.users (
      id uuid primary key,
      email text,
      encrypted_password text,
      email_confirmed_at timestamptz,
      banned_until timestamptz,
      updated_at timestamptz,
      instance_id uuid,
      aud text, role text, created_at timestamptz,
      raw_app_meta_data jsonb, raw_user_meta_data jsonb,
      is_sso_user boolean, is_anonymous boolean,
      confirmation_token text, recovery_token text, email_change text,
      email_change_token_new text, email_change_token_current text,
      phone_change text, phone_change_token text, reauthentication_token text
    );
    create table auth.identities (id uuid primary key, user_id uuid, identity_data jsonb,
      provider text, provider_id text, last_sign_in_at timestamptz, created_at timestamptz, updated_at timestamptz);

    -- El id del usuario se inyecta desde el test con set_config('test.uid', ...)
    create function auth.uid() returns uuid
      language sql stable as $$
        select nullif(current_setting('test.uid', true), '')::uuid;
      $$;

    -- En Supabase las extensiones viven aquí; se replica para probar lo mismo.
    create schema extensions;
    create extension pgcrypto schema extensions;

    create schema storage;
    create table storage.buckets (
      id text primary key,
      name text,
      public boolean default false,
      file_size_limit bigint,
      allowed_mime_types text[]
    );
    create table storage.objects (
      id uuid primary key default gen_random_uuid(),
      bucket_id text,
      name text
    );
    create function storage.foldername(name text) returns text[]
      language sql immutable as $$ select string_to_array(name, '/') $$;
  `);
}

async function aplicarMigraciones() {
  const ficheros = readdirSync(DIR).filter((f) => f.endsWith('.sql')).sort();
  for (const f of ficheros) {
    let sql = readFileSync(join(DIR, f), 'utf8');
    // pgcrypto no está en el WASM; gen_random_uuid() ya es nativo en PG 18.
    sql = sql.replace(/create extension if not exists pgcrypto;/i, '');
    try {
      await db.exec(sql);
      ok(true, `Migración aplicada: ${f}`);
    } catch (e) {
      ok(false, `Migración aplicada: ${f}`, e.message.slice(0, 160));
      throw e;
    }
  }
}

async function main() {
  await preparar();

  /* Las migraciones, tal cual. */
  await aplicarMigraciones();

  /* Tablas y funciones */
  const tablas = await db.query(`
    select count(*)::int as n from information_schema.tables
     where table_schema = 'public' and table_type = 'BASE TABLE'
  `);
  ok(tablas.rows[0].n >= 14, 'Están las tablas del modelo', `${tablas.rows[0].n} tablas`);

  const funciones = await db.query(`
    select proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
  `);
  const nombres = new Set(funciones.rows.map((r) => r.proname));
  for (const f of [
    'mi_barberia',
    'crear_local',
    'atender_cola',
    'aplicar_recompensa',
    'local_publico',
    'ficha_publica',
    'solicitar_cita',
    'guardar_horario',
  ]) {
    ok(nombres.has(f), `Existe la función ${f}()`);
  }

  /* RLS activo en todo lo que lleva barberia_id */
  const sinRls = await db.query(`
    select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity
  `);
  ok(sinRls.rows.length === 0, 'Todas las tablas tienen RLS', sinRls.rows.map((r) => r.relname).join(', '));

  /* Alta de local: crea local, dueño, servicios y horario */
  const dueno = '11111111-1111-1111-1111-111111111111';
  await db.query(`insert into auth.users (id) values ($1)`, [dueno]);
  await db.query(`select set_config('test.uid', $1, false)`, [dueno]);

  const alta = await db.query(`select crear_local('Barbería Paco', 'barberia-paco') as id`);
  const barberiaId = alta.rows[0].id;
  ok(!!barberiaId, 'crear_local() devuelve el local');

  const cuenta = await db.query(
    `select
       (select count(*)::int from servicios where barberia_id = $1) as servicios,
       (select count(*)::int from horarios where barberia_id = $1) as horarios,
       (select count(*)::int from barberos where barberia_id = $1) as barberos`,
    [barberiaId],
  );
  const c = cuenta.rows[0];
  ok(c.servicios === 3 && c.horarios === 7 && c.barberos === 1, 'El alta deja el local listo', JSON.stringify(c));

  /* Un segundo alta con el mismo usuario falla */
  let repetido = false;
  try {
    await db.query(`select crear_local('Otro', 'otro')`);
  } catch {
    repetido = true;
  }
  ok(repetido, 'Un usuario no puede tener dos locales');

  /* Coherencia del llavero: activo siempre con cliente */
  const cliente = await db.query(
    `insert into clientes (barberia_id, codigo, nombre, telefono)
     values ($1, 'P-0001', 'Cliente Uno', '600000000') returning id, token_publico`,
    [barberiaId],
  );
  const clienteId = cliente.rows[0].id;
  ok(/^[a-f0-9]{32}$/.test(cliente.rows[0].token_publico), 'El cliente nace con token público');

  await db.query(
    `insert into llaveros (barberia_id, token, codigo_corto) values ($1, 'tok_uno', 'PBL-0001')`,
    [barberiaId],
  );

  let incoherente = false;
  try {
    await db.query(`update llaveros set estado = 'activo' where token = 'tok_uno'`);
  } catch {
    incoherente = true;
  }
  ok(incoherente, 'Un llavero activo sin cliente es rechazado');

  await db.query(
    `update llaveros set estado = 'activo', cliente_id = $1, asignado_en = now() where token = 'tok_uno'`,
    [clienteId],
  );
  ok(true, 'Con cliente sí se vincula');

  /* Atender: visita, movimiento, cita atendida y fidelización */
  const cola = await db.query(
    `insert into cola (barberia_id, cliente_id, servicio_id, estado, inicio_en)
     values ($1, $2, (select id from servicios where barberia_id = $1 limit 1), 'sillon', now())
     returning id`,
    [barberiaId, clienteId],
  );
  await db.query(
    `insert into citas (barberia_id, cliente_id, servicio_id, inicio, estado)
     values ($1, $2, (select id from servicios where barberia_id = $1 limit 1), now(), 'confirmada')`,
    [barberiaId, clienteId],
  );

  const atencion = await db.query(`select atender_cola($1) as r`, [cola.rows[0].id]);
  const r = atencion.rows[0].r;
  ok(r.cortesTotales === 1, 'atender_cola() cuenta el corte', JSON.stringify(r));

  const resena = await db.query(
    `select estado, programada_para between now() + interval '55 minutes' and now() + interval '1 hour 5 minutes' as a_una_hora
       from resenas where cliente_id = $1 order by creada_en desc limit 1`,
    [clienteId],
  );
  ok(
    resena.rows[0]?.estado === 'pendiente' && resena.rows[0]?.a_una_hora === true,
    'Cerrar el servicio programa la reseña para una hora después',
    JSON.stringify(resena.rows[0] ?? {}),
  );

  const post = await db.query(
    `select
       (select count(*)::int from visitas where cliente_id = $1) as visitas,
       (select count(*)::int from movimientos_fidelizacion where cliente_id = $1) as movs,
       (select count(*)::int from citas where cliente_id = $1 and estado = 'atendida') as atendidas`,
    [clienteId],
  );
  const p = post.rows[0];
  ok(p.visitas === 1 && p.movs === 1 && p.atendidas === 1, 'La visita deja rastro completo', JSON.stringify(p));

  let doble = false;
  try {
    await db.query(`select atender_cola($1)`, [cola.rows[0].id]);
  } catch {
    doble = true;
  }
  ok(doble, 'No se puede cerrar dos veces el mismo servicio');

  /* Ficha pública y solicitud de cita desde la web */
  const ficha = await db.query(`select ficha_publica($1) as f`, [cliente.rows[0].token_publico]);
  const f = ficha.rows[0].f;
  ok(f?.local?.nombre === 'Barbería Paco' && f?.cortes === 1, 'ficha_publica() devuelve la tarjeta', JSON.stringify(f?.cliente));

  const sinFicha = await db.query(`select ficha_publica('inventado') as f`);
  ok(sinFicha.rows[0].f === null, 'Un token inventado no devuelve nada');

  const pedida = await db.query(
    `select solicitar_cita($1, (select id from servicios where barberia_id = $2 limit 1), ((current_date + 2) + time '10:00') at time zone 'Europe/Madrid', 'Cliente Dos', '611111111') as id`,
    ['barberia-paco', barberiaId],
  );
  ok(!!pedida.rows[0].id, 'solicitar_cita() crea la cita');

  const nuevo = await db.query(`select codigo from clientes where telefono = '611111111'`);
  ok(nuevo.rows[0]?.codigo === 'P-0002', 'Numera al cliente nuevo', nuevo.rows[0]?.codigo);

  /* La recompensa salta exactamente en la meta */
  const antesRw = await db.query(
    `select count(*)::int as n from recompensas where cliente_id = $1`,
    [clienteId],
  );
  ok(antesRw.rows[0].n === 0, 'Con un corte todavía no hay recompensa');

  await db.query(`update barberias set fidelidad_meta = 2 where id = $1`, [barberiaId]);
  const cola2 = await db.query(
    `insert into cola (barberia_id, cliente_id, servicio_id, estado, inicio_en)
     values ($1, $2, (select id from servicios where barberia_id = $1 limit 1), 'sillon', now())
     returning id`,
    [barberiaId, clienteId],
  );
  const segundo = await db.query(`select atender_cola($1) as r`, [cola2.rows[0].id]);
  ok(segundo.rows[0].r.recompensaGanada === true, 'Al llegar a la meta salta la recompensa', JSON.stringify(segundo.rows[0].r));

  const rw = await db.query(
    `select estado from recompensas where cliente_id = $1`,
    [clienteId],
  );
  ok(rw.rows.length === 1 && rw.rows[0].estado === 'disponible', 'La recompensa queda disponible');

  const movs = await db.query(
    `select tipo, count(*)::int as n from movimientos_fidelizacion
      where cliente_id = $1 group by tipo order by tipo`,
    [clienteId],
  );
  const tipos = Object.fromEntries(movs.rows.map((r) => [r.tipo, r.n]));
  ok(tipos.corte === 2 && tipos.recompensa_ganada === 1, 'El histórico de fidelización cuadra', JSON.stringify(tipos));

  /* Cara pública: cancelar, mis datos y baja */
  const token = cliente.rows[0].token_publico;

  const fichaConGasto = await db.query(`select ficha_publica($1) as f`, [token]);
  ok(Number(fichaConGasto.rows[0].f?.gastado) === 30, 'La ficha suma lo gastado', String(fichaConGasto.rows[0].f?.gastado));

  const f2 = fichaConGasto.rows[0].f;
  ok(
    typeof f2?.cliente?.telefono === 'string' &&
      typeof f2?.cliente?.preferencias === 'string' &&
      !!f2?.cliente?.creado_en &&
      typeof f2?.consentimientos?.datos === 'boolean',
    'La ficha trae los datos que el cliente puede editar',
    JSON.stringify(f2?.consentimientos),
  );

  const citaFutura = await db.query(
    `insert into citas (barberia_id, cliente_id, servicio_id, inicio, estado)
     values ($1, $2, (select id from servicios where barberia_id = $1 limit 1), now() + interval '2 days', 'pendiente')
     returning id`,
    [barberiaId, clienteId],
  );

  const cancelada = await db.query(`select cancelar_cita($1, $2) as r`, [token, citaFutura.rows[0].id]);
  ok(cancelada.rows[0].r === true, 'El cliente cancela su cita con margen');

  const estadoCita = await db.query(`select estado from citas where id = $1`, [citaFutura.rows[0].id]);
  ok(estadoCita.rows[0].estado === 'cancelada', 'La cita queda cancelada');

  const tarde = await db.query(
    `insert into citas (barberia_id, cliente_id, servicio_id, inicio, estado)
     values ($1, $2, (select id from servicios where barberia_id = $1 limit 1), now() + interval '30 minutes', 'pendiente')
     returning id`,
    [barberiaId, clienteId],
  );
  const noCancelada = await db.query(`select cancelar_cita($1, $2) as r`, [token, tarde.rows[0].id]);
  ok(noCancelada.rows[0].r === false, 'Con menos de dos horas no se cancela sola');

  const ajenia = await db.query(
    `select cancelar_cita($1, gen_random_uuid()) as r`,
    [token],
  );
  ok(ajenia.rows[0].r === false, 'No se puede cancelar una cita ajena o inexistente');

  const datos = await db.query(
    `select actualizar_mis_datos($1, '699888777', 'Prefiere los viernes', true, false) as r`,
    [token],
  );
  ok(datos.rows[0].r === true, 'El cliente puede editar sus datos');

  const trasDatos = await db.query(
    `select telefono, preferencias, cons_avisos, cons_marketing, cons_datos
       from clientes where id = $1`,
    [clienteId],
  );
  const d = trasDatos.rows[0];
  ok(
    d.telefono === '699888777' && d.preferencias === 'Prefiere los viernes' && d.cons_avisos === true && d.cons_datos === true,
    'Cambian teléfono, preferencias y avisos; el consentimiento de datos no',
    JSON.stringify(d),
  );

  const baja = await db.query(`select solicitar_baja($1) as r`, [token]);
  const trasBaja = await db.query(
    `select cons_avisos, cons_marketing from clientes where id = $1`,
    [clienteId],
  );
  ok(baja.rows[0].r === true && trasBaja.rows[0].cons_avisos === false && trasBaja.rows[0].cons_marketing === false,
    'La baja apaga los consentimientos opcionales');

  const aviso = await db.query(
    `select count(*)::int as n from mensajes_log where cliente_id = $1 and texto like 'SOLICITUD DE BAJA%'`,
    [clienteId],
  );
  ok(aviso.rows[0].n === 1, 'La baja queda registrada para el local');

  /* Disponibilidad pública y reserva sin dobles */
  const manana = await db.query(
    `select (current_date + 1)::date as d, extract(dow from current_date + 1)::int as dow`,
  );
  const dia = new Date(manana.rows[0].d).toISOString().slice(0, 10);

  const huecos = await db.query(`select huecos_publicos('barberia-paco', $1, 30, 30) as h`, [dia]);
  const lista = huecos.rows[0].h;
  ok(Array.isArray(lista) && lista.length > 0, 'El día devuelve huecos libres', `${lista?.length ?? 0} huecos`);

  const primero = lista[0];
  const [hh, mm] = primero.split(':').map(Number);
  const inicio = `${dia}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00`;
  const tomado = await db.query(
    `select solicitar_cita('barberia-paco', (select id from servicios where barberia_id = $1 limit 1), ($2::timestamp at time zone 'Europe/Madrid'), 'Cliente Tres', '622222222') as id`,
    [barberiaId, inicio],
  );
  ok(!!tomado.rows[0].id, 'Se puede reservar un hueco libre');

  const trasReservar = await db.query(`select huecos_publicos('barberia-paco', $1, 30, 30) as h`, [dia]);
  ok(!trasReservar.rows[0].h.includes(primero), 'El hueco reservado desaparece de la lista', primero);

  let dobleReserva = false;
  try {
    await db.query(
      `select solicitar_cita('barberia-paco', (select id from servicios where barberia_id = $1 limit 1), ($2::timestamp at time zone 'Europe/Madrid'), 'Cliente Cuatro', '633333333')`,
      [barberiaId, inicio],
    );
  } catch (e) {
    dobleReserva = e.message.includes('horario_ocupado');
  }
  ok(dobleReserva, 'Dos reservas en el mismo hueco: la segunda se rechaza');

  /* Con dos sillas, el mismo tramo admite dos reservas y no tres */
  await db.query(`insert into sillas (barberia_id, nombre, orden) values ($1, 'Silla 2', 2)`, [barberiaId]);
  ok((await db.query(`select sillas_activas($1::uuid) as n`, [barberiaId])).rows[0].n === 2,
    'Con dos sillas activas la capacidad sube a 2');

  const libres2 = await db.query(`select huecos_publicos('barberia-paco', $1, 30, 30) as h`, [dia]);
  ok(libres2.rows[0].h.includes(lista[0]), 'La segunda silla vuelve a abrir el hueco ocupado', lista[0]);

  const c2 = await db.query(
    `select solicitar_cita('barberia-paco', (select id from servicios where barberia_id = $1 limit 1), ($2::timestamp at time zone 'Europe/Madrid'), 'Cliente Dos', '600111222') as id`,
    [barberiaId, inicio],
  );
  const silla2 = await db.query(`select silla_id from citas where id = $1`, [c2.rows[0].id]);
  ok(!!silla2.rows[0].silla_id, 'La reserva se queda con una silla concreta');

  let tercera = false;
  try {
    await db.query(
      `select solicitar_cita('barberia-paco', (select id from servicios where barberia_id = $1 limit 1), ($2::timestamp at time zone 'Europe/Madrid'), 'Cliente Tres', '600333444')`,
      [barberiaId, inicio],
    );
  } catch (e) {
    tercera = e.message.includes('horario_ocupado');
  }
  ok(tercera, 'Con las dos sillas ocupadas, la tercera se rechaza');

  /* Un bloqueo de agenda quita el hueco */
  const otro = lista[1];
  const [h2, m2] = otro.split(':').map(Number);
  const inicio2 = `${dia}T${String(h2).padStart(2, '0')}:${String(m2).padStart(2, '0')}:00`;
  await db.query(
    `insert into bloqueos_agenda (barberia_id, desde, hasta, motivo)
     values ($1, ($2::timestamp at time zone 'Europe/Madrid'), (($2::timestamp at time zone 'Europe/Madrid') + interval '1 hour'), 'comida')`,
    [barberiaId, inicio2],
  );
  const conBloqueo = await db.query(`select huecos_publicos('barberia-paco', $1, 30, 30) as h`, [dia]);
  ok(!conBloqueo.rows[0].h.includes(otro), 'Un bloqueo de agenda quita el hueco', otro);

  /* La ficha trae los servicios del local */
  const fConServicios = await db.query(`select ficha_publica($1) as f`, [token]);
  ok((fConServicios.rows[0].f?.servicios ?? []).length === 3, 'La ficha trae los servicios para reservar');

  await db.query(`select aplicar_recompensa($1)`, [clienteId]);
  const trasCanje = await db.query(
    `select
       (select count(*)::int from recompensas where cliente_id = $1 and estado = 'aplicada') as aplicadas,
       (select count(*)::int from movimientos_fidelizacion where cliente_id = $1 and tipo = 'recompensa_canjeada') as canjes,
       (select count(*)::int from visitas where cliente_id = $1) as visitas`,
    [clienteId],
  );
  const t = trasCanje.rows[0];
  ok(t.aplicadas === 1 && t.canjes === 1 && t.visitas === 2, 'Canjear no borra el historial', JSON.stringify(t));

  /* ------------------------------------------------------------------ */
  /* La tarjeta con PIN                                                  */
  /* ------------------------------------------------------------------ */

  const pinToken = token;

  /* Sin PIN, la tarjeta se abre como siempre */
  let fPin = await db.query(`select ficha_publica($1) as f`, [pinToken]);
  ok(fPin.rows[0].f?.estado === 'abierta', 'Sin PIN, la tarjeta se abre con el enlace');

  /* Un PIN fuera de 4-6 cifras no entra */
  let corto = false;
  try {
    await db.query(`select pin_poner($1, '12')`, [pinToken]);
  } catch {
    corto = true;
  }
  ok(corto, 'Se rechaza un PIN de menos de cuatro cifras');

  /* Se pone el PIN */
  const puesto = await db.query(`select pin_poner($1, '4821') as ok`, [pinToken]);
  fPin = await db.query(`select ficha_publica($1) as f`, [pinToken]);
  ok(puesto.rows[0].ok === true, 'pin_poner() guarda el PIN');
  ok(
    fPin.rows[0].f?.estado === 'denegada' && !fPin.rows[0].f?.cliente,
    'Con PIN, el enlace solo no devuelve ningún dato',
  );

  /* El PIN guardado no es el PIN: es un hash bcrypt */
  const guardado = await db.query(`select hash from clientes_pin where cliente_id = $1`, [clienteId]);
  ok(
    /^\$2[aby]\$/.test(guardado.rows[0].hash) && !guardado.rows[0].hash.includes('4821'),
    'El PIN se guarda cifrado, nunca en claro',
  );

  /* Un PIN equivocado no abre; el bueno sí */
  const malo = await db.query(`select ficha_publica($1, '0000') as f`, [pinToken]);
  const bueno = await db.query(`select ficha_publica($1, '4821') as f`, [pinToken]);
  ok(malo.rows[0].f?.estado === 'denegada', 'Un PIN equivocado no abre la tarjeta');
  ok(
    bueno.rows[0].f?.estado === 'abierta' && bueno.rows[0].f?.cliente?.nombre === 'Cliente Uno',
    'El PIN correcto abre la tarjeta',
  );

  /* Las acciones de la tarjeta también lo piden */
  const sinPinActualizar = await db.query(
    `select actualizar_mis_datos($1, '699000000', null, null, null) as ok`,
    [pinToken],
  );
  const conPinActualizar = await db.query(
    `select actualizar_mis_datos($1, '699000000', null, null, null, null, null, null, '4821') as ok`,
    [pinToken],
  );
  ok(
    sinPinActualizar.rows[0].ok === false && conPinActualizar.rows[0].ok === true,
    'Editar los datos exige el PIN',
  );

  /* Cinco fallos seguidos bloquean quince minutos */
  for (let i = 0; i < 5; i++) {
    await db.query(`select ficha_publica($1, '0000') as f`, [pinToken]);
  }
  const bloqueada = await db.query(`select ficha_publica($1, '4821') as f`, [pinToken]);
  ok(bloqueada.rows[0].f?.estado === 'bloqueada', 'Cinco fallos bloquean la tarjeta, aun con el PIN bueno');

  /* El barbero ve que hay PIN y puede quitarlo, pero no leerlo */
  const estadoBarbero = await db.query(`select pin_barbero_estado($1) as e`, [clienteId]);
  const quitado = await db.query(`select pin_barbero_quitar($1) as q`, [clienteId]);
  const trasQuitar = await db.query(`select ficha_publica($1) as f`, [pinToken]);
  ok(estadoBarbero.rows[0].e === true, 'El barbero ve que la tarjeta está protegida');
  ok(quitado.rows[0].q === true && trasQuitar.rows[0].f?.estado === 'abierta',
     'Y puede quitar el PIN; la tarjeta vuelve a abrirse con el enlace');

  /* Un barbero de otro local no toca esta tarjeta */
  const otroDueno = '22222222-2222-2222-2222-222222222222';
  await db.query(`insert into auth.users (id) values ($1)`, [otroDueno]);
  await db.query(`select set_config('test.uid', $1, false)`, [otroDueno]);
  await db.query(`select crear_local('Barbería Otra', 'barberia-otra')`);
  await db.query(`select pin_poner($1, '1357')`, [pinToken]); // sin PIN previo: cualquiera con el enlace
  const ajeno = await db.query(`select pin_barbero_quitar($1) as q, pin_barbero_estado($1) as e`, [clienteId]);
  ok(ajeno.rows[0].q === false && ajeno.rows[0].e === false, 'Otro local no puede tocar el PIN de esta tarjeta');

  /* ------------------------------------------------------------------ */
  /* El llavero traduce a la tarjeta                                    */
  /* ------------------------------------------------------------------ */

  const puente = await db.query(`select llavero_tarjeta('tok_uno') as t`);
  ok(
    puente.rows[0].t === cliente.rows[0].token_publico,
    'El llavero devuelve el token público de su cliente',
  );

  await db.query(
    `insert into llaveros (barberia_id, token, codigo_corto) values ($1, 'tok_blanco', 'PBL-0900')`,
    [barberiaId],
  );
  const enBlanco = await db.query(`select llavero_tarjeta('tok_blanco') as t`);
  ok(enBlanco.rows[0].t === null, 'Un llavero en blanco no devuelve tarjeta');

  await db.query(
    `insert into llaveros (barberia_id, token, codigo_corto) values ($1, 'tok_retirado', 'PBL-0901')`,
    [barberiaId],
  );
  await db.query(
    `update llaveros set estado = 'activo', cliente_id = $1, asignado_en = now() where token = 'tok_retirado'`,
    [clienteId],
  );
  await db.query(`update llaveros set estado = 'retirado' where token = 'tok_retirado'`);
  const retirado = await db.query(`select llavero_tarjeta('tok_retirado') as t`);
  ok(retirado.rows[0].t === null, 'Un llavero retirado ya no abre ninguna tarjeta');

  const inventado = await db.query(`select llavero_tarjeta('no_existe') as t`);
  ok(inventado.rows[0].t === null, 'Un token inventado no devuelve nada');

  const permiso = await db.query(
    `select has_function_privilege('anon', 'public.llavero_tarjeta(text)', 'execute') as p`,
  );
  ok(permiso.rows[0].p === true, 'El público anónimo puede llamarla');

  /* ------------------------------------------------------------------ */
  /* El tipo de negocio                                                 */
  /* ------------------------------------------------------------------ */

  const tipoPaco = await db.query(`select tipo from barberias where slug = 'barberia-paco'`);
  ok(tipoPaco.rows[0].tipo === 'barberia', 'Sin decir el tipo, el local nace barbería');

  const dueno3 = '33333333-3333-3333-3333-333333333333';
  await db.query(`insert into auth.users (id) values ($1)`, [dueno3]);
  await db.query(`select set_config('test.uid', $1, false)`, [dueno3]);

  const unas = await db.query(`select crear_local('Salón Luna', 'salon-luna', null, 'unas') as id`);
  const salonId = unas.rows[0].id;
  const semilla = await db.query(
    `select
       (select tipo from barberias where id = $1) as tipo,
       (select nombre from sillas where barberia_id = $1 order by orden limit 1) as puesto,
       (select string_agg(nombre, ' · ' order by orden) from servicios where barberia_id = $1) as servicios`,
    [salonId],
  );
  const sem = semilla.rows[0];
  ok(sem.tipo === 'unas', 'El local nace con el tipo elegido');
  ok(sem.puesto === 'Mesa 1', 'Y su primer puesto se llama Mesa', sem.puesto);
  ok(
    /Manicura/.test(sem.servicios) && !/Corte \+ barba/.test(sem.servicios),
    'Los servicios de partida son los del sector',
    sem.servicios,
  );

  // El administrador puede cambiarlo después.
  await db.query(`insert into admins (user_id) values ($1)`, [dueno]);
  await db.query(`select set_config('test.uid', $1, false)`, [dueno]);
  const cambiado = await db.query(`select cambiar_tipo_local($1, 'tatuaje') as ok`, [salonId]);
  const tipoNuevo = await db.query(`select tipo from barberias where id = $1`, [salonId]);
  ok(cambiado.rows[0].ok === true && tipoNuevo.rows[0].tipo === 'tatuaje',
     'El administrador cambia el tipo de un local');

  // Y el público lo ve.
  const publico = await db.query(`select local_publico('salon-luna') as l`);
  ok(publico.rows[0].l?.tipo === 'tatuaje', 'El tipo sale en el local público');

  /* Los once oficios: cada uno nace con su puesto y sus tres servicios */
  const oficios = [
    ['barberia',   'Silla 1',    'Corte + barba'],
    ['peluqueria', 'Puesto 1',   'Color'],
    ['unas',       'Mesa 1',     'Manicura'],
    ['tatuaje',    'Estación 1', 'Sesión media'],
    ['estetica',   'Cabina 1',   'Limpieza facial'],
    ['depilacion', 'Cabina 1',   'Zona completa'],
    ['canina',     'Mesa 1',     'Baño y corte'],
    ['spa',        'Camilla 1',  'Descontracturante'],
    ['auto',       'Bahía 1',    'Detailing'],
    ['taller',     'Box 1',      'Cambio de aceite'],
    ['otro',       'Puesto 1',   'Servicio completo'],
  ];

  const cuantos = await db.query(
    `select count(*)::int as n from unnest(enum_range(null::tipo_negocio))`,
  );
  ok(cuantos.rows[0].n === 11, 'El enum tiene los once oficios', `${cuantos.rows[0].n}`);

  const prueba = await db.query(
    `insert into barberias (nombre, slug) values ('Prueba oficios', 'prueba-oficios') returning id`,
  );
  const pruebaId = prueba.rows[0].id;

  for (const [tipo, puesto, servicio] of oficios) {
    await db.query(`delete from servicios where barberia_id = $1`, [pruebaId]);
    await db.query(`delete from sillas where barberia_id = $1`, [pruebaId]);
    await db.query(`select sembrar_local($1, $2::tipo_negocio)`, [pruebaId, tipo]);
    const siembra = await db.query(
      `select
         (select nombre from sillas where barberia_id = $1 order by orden limit 1) as puesto,
         (select count(*)::int from servicios where barberia_id = $1) as cuantos,
         (select string_agg(nombre, ' · ' order by orden) from servicios where barberia_id = $1) as lista`,
      [pruebaId],
    );
    const s = siembra.rows[0];
    ok(
      s.puesto === puesto && s.cuantos === 3 && s.lista.includes(servicio),
      `El oficio ${tipo} nace con su puesto y sus tres servicios`,
      `${s.puesto} · ${s.lista}`,
    );
  }

  // La barbería de prueba no se queda en la base.
  await db.query(`delete from servicios where barberia_id = $1`, [pruebaId]);
  await db.query(`delete from sillas where barberia_id = $1`, [pruebaId]);
  await db.query(`delete from barberias where id = $1`, [pruebaId]);

  /* ------------------------------------------------------------------ */
  /* Baja: solicitud, bandeja y resolución                              */
  /* ------------------------------------------------------------------ */

  await db.query(`select set_config('test.uid', $1, false)`, [dueno]);
  const tokBaja = cliente.rows[0].token_publico;

  const pide1 = await db.query(`select solicitar_baja($1, '1357') as ok`, [tokBaja]);
  const pide2 = await db.query(`select solicitar_baja($1, '1357') as ok`, [tokBaja]);
  const abiertas = await db.query(
    `select count(*)::int n from solicitudes_baja where cliente_id = $1 and estado <> 'resuelta'`,
    [clienteId],
  );
  ok(pide1.rows[0].ok === true && pide2.rows[0].ok === true, 'El cliente puede pedir la baja');
  ok(abiertas.rows[0].n === 1, 'Pedirla dos veces no duplica la solicitud');

  const solicitud = await db.query(
    `select id from solicitudes_baja where cliente_id = $1 and estado <> 'resuelta'`,
    [clienteId],
  );
  const resolvio = await db.query(`select resolver_solicitud_baja($1, 'anonimizar', '') as ok`, [
    solicitud.rows[0].id,
  ]);
  const tras = await db.query(
    `select nombre, telefono, preferencias, privacidad, cons_fidelidad from clientes where id = $1`,
    [clienteId],
  );
  const llaverosTras = await db.query(
    `select count(*)::int n from llaveros where cliente_id = $1 and estado = 'activo'`,
    [clienteId],
  );
  const fichaTras = await db.query(`select ficha_publica($1) as f`, [tokBaja]);
  const bajaT = tras.rows[0];
  ok(resolvio.rows[0].ok === true, 'El local resuelve la solicitud');
  ok(
    bajaT.nombre === 'Cliente dado de baja' && bajaT.telefono === '' && bajaT.preferencias === '',
    'Anonimizar borra los datos personales',
    JSON.stringify(bajaT),
  );
  ok(bajaT.privacidad === 'anonimizado' && llaverosTras.rows[0].n === 0, 'Y retira el llavero');
  ok(fichaTras.rows[0].f === null, 'La tarjeta de un cliente dado de baja ya no existe');

  const puenteTras = await db.query(`select llavero_tarjeta('tok_uno') as t`);
  ok(puenteTras.rows[0].t === null, 'Y el llavero ya no lleva a ninguna tarjeta');

  /* ------------------------------------------------------------------ */
  /* Cobro: la escalera y sus efectos                                   */
  /* ------------------------------------------------------------------ */

  const localCobro = await db.query(`select id from barberias order by creado_en limit 1`);
  const localId = localCobro.rows[0].id;

  const cliCobro = await db.query(
    `insert into clientes (barberia_id, codigo, nombre, token_publico)
     values ($1, 'P-9999', 'Cobro Test', 'tokcobro') returning id`,
    [localId],
  );
  const cliCobroId = cliCobro.rows[0].id;
  await db.query(
    `insert into llaveros (barberia_id, token, codigo_corto, estado, cliente_id, asignado_en)
     values ($1, 'tokcobro-tag', 'COB-01', 'activo', $2, now())`,
    [localId, cliCobroId],
  );

  const estadoCobro = async () =>
    (await db.query(`select estado_cobro, activo from barberias where id = $1`, [localId])).rows[0];

  // El barrido se lanza sin sesión (como el cron).
  const barrer = async () => {
    await db.query(`select set_config('test.uid', '', false)`);
    await db.query(`select revisar_cobros() as r`);
    await db.query(`select set_config('test.uid', $1, false)`, [dueno]);
  };

  await db.query(`update barberias set proximo_pago = current_date - 3 where id = $1`, [localId]);
  await barrer();
  let ec = await estadoCobro();
  ok(ec.estado_cobro === 'pendiente' && ec.activo === true, 'Tres días tarde: aviso, todo sigue');

  await db.query(`update barberias set proximo_pago = current_date - 10 where id = $1`, [localId]);
  await barrer();
  ec = await estadoCobro();
  ok(ec.estado_cobro === 'lectura' && ec.activo === true, 'Diez días: solo lectura');

  let fallo = null;
  try {
    await db.query(`update clientes set nombre = 'Cambiado' where id = $1`, [cliCobroId]);
  } catch (e) {
    fallo = e.message;
  }
  ok(fallo === 'local_en_solo_lectura', 'En solo lectura el local no puede escribir', String(fallo));

  const puenteLectura = await db.query(`select llavero_tarjeta('tokcobro-tag') as t`);
  ok(
    puenteLectura.rows[0].t === 'tokcobro',
    'En solo lectura el llavero del cliente sigue abriendo su tarjeta',
  );

  // El cliente anónimo sí puede reservar mientras no esté suspendido.
  await db.query(`select set_config('test.uid', '', false)`);
  const citaAnon = await db.query(
    `insert into citas (barberia_id, cliente_id, servicio_id, inicio, estado)
     select $1, $2, s.id, now() + interval '2 days', 'confirmada'
       from servicios s where s.barberia_id = $1 limit 1 returning id`,
    [localId, cliCobroId],
  );
  await db.query(`select set_config('test.uid', $1, false)`, [dueno]);
  ok(citaAnon.rowCount === 1, 'En solo lectura el cliente sí puede reservar');

  await db.query(`update barberias set proximo_pago = current_date - 20 where id = $1`, [localId]);
  await barrer();
  ec = await estadoCobro();
  const tagSuspendido = await db.query(`select llavero_tarjeta('tokcobro-tag') as t`);
  const baneado = await db.query(`select banned_until from auth.users where id = $1`, [dueno]);
  ok(ec.estado_cobro === 'suspendido' && ec.activo === false, 'Veinte días: el local se suspende');
  ok(tagSuspendido.rows[0].t === null, 'Y sus llaveros dejan de abrir tarjetas');
  ok(baneado.rows[0].banned_until === null, 'La cuenta sigue abierta para poder pagar');

  let falloAnon = null;
  await db.query(`select set_config('test.uid', '', false)`);
  try {
    await db.query(
      `insert into citas (barberia_id, cliente_id, servicio_id, inicio, estado)
       select $1, $2, s.id, now() + interval '3 days', 'confirmada'
         from servicios s where s.barberia_id = $1 limit 1`,
      [localId, cliCobroId],
    );
  } catch (e) {
    falloAnon = e.message;
  }
  await db.query(`select set_config('test.uid', $1, false)`, [dueno]);
  ok(falloAnon === 'local_suspendido', 'Un local suspendido ya no acepta reservas');

  // Pagar lo devuelve todo.
  await db.query(`insert into admins (user_id) values ($1) on conflict do nothing`, [dueno]);
  const pago = await db.query(`select marcar_pagado($1) as ok`, [localId]);
  const trasPago = await db.query(
    `select b.estado_cobro, b.activo, l.suspendido, u.banned_until
       from barberias b
       join llaveros l on l.barberia_id = b.id and l.token = 'tokcobro-tag'
       join auth.users u on u.id = $2
      where b.id = $1`,
    [localId, dueno],
  );
  const tagPagado = await db.query(`select llavero_tarjeta('tokcobro-tag') as t`);
  const tp = trasPago.rows[0];
  ok(pago.rows[0].ok === true, 'El administrador marca el mes pagado');
  ok(
    tp.estado_cobro === 'al_dia' && tp.activo === true && tp.suspendido === false && tp.banned_until === null,
    'Y el local vuelve: cuenta abierta, llaveros vivos',
    JSON.stringify(tp),
  );
  ok(tagPagado.rows[0].t === 'tokcobro', 'El mismo llavero abre otra vez, sin reasignarlo');

  await db.query(`delete from admins where user_id = $1`, [dueno]);

  /* ------------------------------------------------------------------ */
  /* Material: el llavero que pasa de 10 se cobra 2 € una sola vez      */
  /* ------------------------------------------------------------------ */

  const tope = await db.query(
    `insert into barberias (nombre, slug) values ('Prueba Tope', 'prueba-tope') returning id`,
  );
  const topeId = tope.rows[0].id;

  await db.query(
    `insert into clientes (barberia_id, codigo, nombre, token_publico)
     select $1, 'C-' || g, 'Cliente ' || g, 'clitope' || g from generate_series(1, 42) g`,
    [topeId],
  );
  await db.query(
    `insert into llaveros (barberia_id, token, codigo_corto, estado, cliente_id, asignado_en)
     select $1, 'tagtope' || g, 'T-' || g, 'activo', c.id, now()
       from generate_series(1, 40) g
       join clientes c on c.codigo = 'C-' || g and c.barberia_id = $1`,
    [topeId],
  );

  const activos40 = await db.query(
    `select count(*)::int n from llaveros where barberia_id = $1 and estado = 'activo'`,
    [topeId],
  );
  const cargos40 = await db.query(
    `select count(*)::int n, coalesce(sum(importe), 0)::numeric s from cargos_llavero where barberia_id = $1`,
    [topeId],
  );
  ok(activos40.rows[0].n === 40, 'Cuarenta llaveros activos');
  ok(
    cargos40.rows[0].n === 30 && Number(cargos40.rows[0].s) === 60,
    'Con 40 llaveros, 30 pasan de los 10 incluidos: 60 € de material',
    JSON.stringify(cargos40.rows[0]),
  );

  // El 41 y el 42 sí.
  for (const g of [41, 42]) {
    await db.query(
      `insert into llaveros (barberia_id, token, codigo_corto, estado, cliente_id, asignado_en)
       select $1, 'tagtope' || $2, 'T-' || $2, 'activo', c.id, now()
         from clientes c where c.codigo = 'C-' || $2 and c.barberia_id = $1`,
      [topeId, g],
    );
  }
  const cargos42 = await db.query(
    `select count(*)::int n, sum(importe)::numeric s from cargos_llavero where barberia_id = $1`,
    [topeId],
  );
  ok(
    cargos42.rows[0].n === 32 && Number(cargos42.rows[0].s) === 64,
    'De los 42 llaveros, 32 pasan de los 10 incluidos y se apuntan a 2 €',
    JSON.stringify(cargos42.rows[0]),
  );

  // Volver a activar el mismo no lo cobra otra vez.
  await db.query(`update llaveros set estado = 'retirado' where token = 'tagtope41'`);
  await db.query(`update llaveros set estado = 'activo' where token = 'tagtope41'`);
  const cargoUnico = await db.query(
    `select count(*)::int n from cargos_llavero where llavero_id = (select id from llaveros where token = 'tagtope41')`,
    [],
  );
  ok(cargoUnico.rows[0].n === 1, 'Un llavero se cobra una sola vez, aunque se reactive');

  // Cobrar el material.
  await db.query(`insert into admins (user_id) values ($1) on conflict do nothing`, [dueno]);
  const cobrado = await db.query(`select marcar_material_cobrado($1) as n`, [topeId]);
  const pendiente = await db.query(
    `select count(*)::int n from cargos_llavero where barberia_id = $1 and cobrado_en is null`,
    [topeId],
  );
  ok(cobrado.rows[0].n === 32 && pendiente.rows[0].n === 0, 'El material se marca como cobrado');

  await db.query(`delete from admins where user_id = $1`, [dueno]);

  /* ------------------------------------------------------------------ */
  /* Petición del local: retirar el llavero de quien no vuelve          */
  /* ------------------------------------------------------------------ */

  await db.query(`select set_config('test.uid', $1, false)`, [dueno]);
  const cliPide = await db.query(
    `insert into clientes (barberia_id, codigo, nombre, token_publico)
     values ($1, 'P-7777', 'Sin Volver', 'tokpide') returning id`,
    [localId],
  );
  const cliPideId = cliPide.rows[0].id;
  await db.query(
    `insert into llaveros (barberia_id, token, codigo_corto, estado, cliente_id, asignado_en)
     values ($1, 'tokpide-tag', 'PID-01', 'activo', $2, now())`,
    [localId, cliPideId],
  );

  const pideLlavero1 = await db.query(`select peticion_baja_cliente($1) as ok`, [cliPideId]);
  const pideLlavero2 = await db.query(`select peticion_baja_cliente($1) as ok`, [cliPideId]);
  const abiertasPet = await db.query(
    `select count(*)::int n from peticiones_admin where cliente_id = $1 and estado = 'pendiente'`,
    [cliPideId],
  );
  ok(pideLlavero1.rows[0].ok === true && pideLlavero2.rows[0].ok === true, 'El local pide la baja del llavero');
  ok(abiertasPet.rows[0].n === 1, 'Pedirla dos veces no duplica la petición');

  const petId = (await db.query(
    `select id from peticiones_admin where cliente_id = $1 and estado = 'pendiente'`,
    [cliPideId],
  )).rows[0].id;

  // Sin ser administrador no se resuelve.
  let falloRes = null;
  try {
    await db.query(`select resolver_peticion_admin($1, 'retirar', '')`, [petId]);
  } catch (e) {
    falloRes = e.message;
  }
  ok(falloRes === 'solo_admin', 'Solo el administrador resuelve la petición');

  await db.query(`insert into admins (user_id) values ($1) on conflict do nothing`, [dueno]);
  const resuelta = await db.query(`select resolver_peticion_admin($1, 'retirar', '') as ok`, [petId]);
  const tagPide = await db.query(
    `select estado from llaveros where token = 'tokpide-tag'`,
  );
  const estadoPet = await db.query(`select estado from peticiones_admin where id = $1`, [petId]);
  ok(resuelta.rows[0].ok === true, 'El administrador la resuelve');
  ok(tagPide.rows[0].estado === 'retirado', 'Y el llavero queda retirado');
  ok(estadoPet.rows[0].estado === 'resuelta', 'La petición queda cerrada');

  await db.query(`delete from admins where user_id = $1`, [dueno]);

  /* ------------------------------------------------------------------ */
  /* El llavero extra se cobra desde el 11.º, una vez                    */
  /* ------------------------------------------------------------------ */

  const l16 = await db.query(
    `insert into barberias (nombre, slug) values ('Prueba Llaveros', 'prueba-llaveros') returning id`,
  );
  const l16id = l16.rows[0].id;

  await db.query(
    `insert into llaveros (barberia_id, token, codigo_corto, estado)
     select $1, 'tok16-' || g, 'X-' || g, 'sin_asignar' from generate_series(1, 20) g`,
    [l16id],
  );

  const cargos16 = await db.query(
    `select count(*)::int n, coalesce(sum(importe), 0)::numeric s from cargos_llavero where barberia_id = $1`,
    [l16id],
  );
  ok(
    cargos16.rows[0].n === 10 && Number(cargos16.rows[0].s) === 20,
    'Los 10 primeros llaveros no se cobran; del 11 al 20, 2 € cada uno',
    JSON.stringify(cargos16.rows[0]),
  );

  /* ------------------------------------------------------------------ */
  /* Los precios viven en la base de datos                               */
  /* ------------------------------------------------------------------ */

  const precios = await db.query(
    `select public.cuota_mensual()::numeric c,
            public.llaveros_incluidos_alta()::int i,
            public.precio_llavero_extra()::numeric p`,
  );
  ok(
    Number(precios.rows[0].c) === 25 && precios.rows[0].i === 10 && Number(precios.rows[0].p) === 2,
    'Cuota 25 €/mes, 10 incluidos y 2 € por llavero extra',
    JSON.stringify(precios.rows[0]),
  );

  await db.query(`select set_config('test.uid', $1, false)`, [dueno]);
  let minimoRechazado = false;
  try {
    await db.query(`select public.pedir_llaveros(4)`);
  } catch {
    minimoRechazado = true;
  }
  ok(minimoRechazado, 'Un pedido de 4 llaveros se rechaza');

  const pedido = await db.query(`select public.pedir_llaveros(5) as r`);
  const pedidoCinco = pedido.rows[0].r;
  ok(
    Number(pedidoCinco.cuota) === 25 &&
      pedidoCinco.extras === 5 &&
      Number(pedidoCinco.importe_extra) === 10,
    'Pedir 5 llaveros: 10 € una sola vez y la cuota sigue en 25 €',
    JSON.stringify(pedidoCinco),
  );

  /* ------------------------------------------------------------------ */
  /* El alta deja un pedido pendiente para el administrador             */
  /* ------------------------------------------------------------------ */

  const altaPublica = await db.query(
    `select crear_alta_publica(
       'Negocio Prueba', 'negocio-prueba', 'alta@prueba.test', 'ClaveLarga.2026',
       'barberia', 'Madrid', 'alta@prueba.test', 'Calle Prueba 1', '28001', 'Madrid', 'Madrid', '600111222', 20
     ) as r`,
  );
  const altaId = altaPublica.rows[0].r.barberia_id;
  const pedidoAlta = await db.query(
    `select cantidad, estado, origen from pedidos_llavero where barberia_id = $1`,
    [altaId],
  );
  const tagsAlta = await db.query(
    `select count(*)::int n from llaveros where barberia_id = $1`,
    [altaId],
  );
  ok(
    pedidoAlta.rows.length === 0,
    'El alta no abre pedido de envío antes de pagar',
    JSON.stringify(pedidoAlta.rows),
  );
  ok(tagsAlta.rows[0].n === 20, 'Y crea los 20 llaveros del alta');

  // El webhook crea el pedido cuando confirma el pago. Se simula aquí.
  await db.query(
    `insert into pedidos_llavero (barberia_id, cantidad, nota, origen)
     values ($1, 20, 'Alta: 20 llaveros', 'alta')`,
    [altaId],
  );
  const pedidoPagado = await db.query(
    `select cantidad, estado, origen from pedidos_llavero where barberia_id = $1`,
    [altaId],
  );
  ok(
    pedidoPagado.rows[0]?.cantidad === 20 &&
      pedidoPagado.rows[0]?.estado === 'pedido' &&
      pedidoPagado.rows[0]?.origen === 'alta',
    'Al pagar se abre el pedido de envío',
    JSON.stringify(pedidoPagado.rows[0] ?? {}),
  );
  const cargosAlta = await db.query(
    `select count(*)::int n, coalesce(sum(importe), 0)::numeric s from cargos_llavero where barberia_id = $1`,
    [altaId],
  );
  ok(
    cargosAlta.rows[0].n === 10 && Number(cargosAlta.rows[0].s) === 20,
    'Los llaveros del alta que pasan de 10 se cobran una vez a 2 €',
    JSON.stringify(cargosAlta.rows[0]),
  );

  const idPedido = (await db.query(`select id from pedidos_llavero where barberia_id = $1`, [altaId])).rows[0].id;
  await db.query(`insert into admins (user_id) values ($1) on conflict do nothing`, [dueno]);
  await db.query(`select mover_pedido($1, 'enviado')`, [idPedido]);
  const trasEnviar = await db.query(`select estado from pedidos_llavero where id = $1`, [idPedido]);
  ok(trasEnviar.rows[0].estado === 'enviado', 'El aviso se cierra al marcarlo enviado');

  await db.query(`delete from admins where user_id = $1`, [dueno]);

  /* ------------------------------------------------------------------ */
  /* Asistente del llavero                                              */
  /* ------------------------------------------------------------------ */

  await db.query(`select set_config('test.uid', $1, false)`, [dueno]);

  const asis = await db.query(
    `insert into clientes (barberia_id, codigo, nombre, telefono)
     values ($1, 'P-9001', 'Pablo Prueba', '600999888') returning id, token_publico`,
    [barberiaId],
  );
  const aCli = asis.rows[0].id;
  const aTok = asis.rows[0].token_publico;

  await db.query(
    `insert into visitas (barberia_id, cliente_id, servicio_id, fecha, precio)
     values ($1, $2, (select id from servicios where barberia_id = $1 limit 1),
             now() - interval '10 days', 15)`,
    [barberiaId, aCli],
  );

  const pub1 = (await db.query(`select asistente_publico($1) as r`, [aTok])).rows[0].r;
  ok(
    pub1.estado === 'abierta' && pub1.variante === 'normal',
    'El asistente abre con el saludo normal',
    pub1.variante,
  );
  ok(
    pub1.cliente.sellos.meta >= 2 && pub1.cliente.sellos.en_ciclo === 1,
    'Cuenta los sellos con la meta del local',
    JSON.stringify(pub1.cliente.sellos),
  );

  const svc = (
    await db.query(
      `select id, minutos from servicios where barberia_id = $1 order by orden limit 1`,
      [barberiaId],
    )
  ).rows[0];

  const cita = await db.query(
    `insert into citas (barberia_id, cliente_id, servicio_id, inicio, estado, origen)
     values ($1, $2, $3, now() + interval '2 days', 'confirmada', 'manual') returning id`,
    [barberiaId, aCli, svc.id],
  );
  const citaId = cita.rows[0].id;

  const pub2 = (await db.query(`select asistente_publico($1) as r`, [aTok])).rows[0].r;
  ok(
    pub2.variante === 'cita' && pub2.proxima?.id === citaId,
    'Con cita próxima, el saludo es el de la cita',
    pub2.variante,
  );

  /* Proponer la ficha no toca la ficha */
  const prop1 = (
    await db.query(`select proponer_ficha($1, $2, $3, $4) as id`, [
      aTok,
      'Fade bajo, 3 arriba',
      'Prefiere los viernes',
      'fade bajo tres arriba y los viernes mejor',
    ])
  ).rows[0].id;

  const pend = (await db.query(`select estado from ficha_propuesta where id = $1`, [prop1])).rows[0];
  ok(pend.estado === 'pendiente', 'La propuesta nace pendiente');

  const antes = (await db.query(`select como_corta from clientes where id = $1`, [aCli])).rows[0];
  ok(antes.como_corta === '', 'Proponer no escribe en la ficha del cliente');

  const prop2 = (
    await db.query(`select proponer_ficha($1, $2, '', '') as id`, [aTok, 'Maquinilla 2'])
  ).rows[0].id;
  const nPend = (
    await db.query(
      `select count(*)::int n from ficha_propuesta where cliente_id = $1 and estado = 'pendiente'`,
      [aCli],
    )
  ).rows[0].n;
  ok(prop2 === prop1 && nPend === 1, 'Una segunda propuesta reescribe la pendiente, no acumula');

  /* Otro local no puede aceptarla */
  const duenoAjeno = (
    await db.query(`select id from barberos where barberia_id = $1 limit 1`, [altaId])
  ).rows[0].id;
  await db.query(`select set_config('test.uid', $1, false)`, [duenoAjeno]);
  const aceptaAjeno = (await db.query(`select aceptar_propuesta($1) as ok`, [prop1])).rows[0].ok;
  ok(aceptaAjeno === false, 'Otro local no puede aceptar la propuesta');

  /* El barbero la acepta */
  await db.query(`select set_config('test.uid', $1, false)`, [dueno]);
  const aceptada = (await db.query(`select aceptar_propuesta($1) as ok`, [prop1])).rows[0].ok;
  const trasAceptar = (await db.query(`select como_corta, preferencias from clientes where id = $1`, [aCli]))
    .rows[0];
  ok(
    aceptada === true && trasAceptar.como_corta === 'Maquinilla 2',
    'El barbero acepta y la ficha se actualiza',
    JSON.stringify(trasAceptar),
  );

  /* Una propuesta con un campo vacío no borra el otro */
  const prop3 = (
    await db.query(`select proponer_ficha($1, '', 'Le gusta hablar poco', '') as id`, [aTok])
  ).rows[0].id;
  await db.query(`select aceptar_propuesta($1)`, [prop3]);
  const tras3 = (await db.query(`select como_corta, preferencias from clientes where id = $1`, [aCli]))
    .rows[0];
  ok(
    tras3.como_corta === 'Maquinilla 2' && tras3.preferencias === 'Le gusta hablar poco',
    'El campo vacío no borra lo que ya había',
    JSON.stringify(tras3),
  );

  /* Descartar no toca nada */
  const prop4 = (
    await db.query(`select proponer_ficha($1, 'Otra cosa', '', '') as id`, [aTok])
  ).rows[0].id;
  await db.query(`select descartar_propuesta($1)`, [prop4]);
  const tras4 = (await db.query(`select como_corta from clientes where id = $1`, [aCli])).rows[0];
  ok(tras4.como_corta === 'Maquinilla 2', 'Descartar deja la ficha como estaba');

  /* Mover la cita */
  const nueva = (
    await db.query(
      `select mover_cita($1, $2, ((current_date + 4) + time '10:00') at time zone 'Europe/Madrid') as id`,
      [aTok, citaId],
    )
  ).rows[0].id;
  const vieja = (await db.query(`select estado from citas where id = $1`, [citaId])).rows[0];
  const creada = (await db.query(`select origen, estado from citas where id = $1`, [nueva])).rows[0];
  ok(
    vieja.estado === 'cancelada' && creada.estado === 'confirmada' && creada.origen === 'web',
    'Mover cancela la vieja y crea la nueva con origen web',
    JSON.stringify(creada),
  );

  /* Un hueco ocupado en todos los sillones no se puede coger */
  const nSillas = (await db.query(`select sillas_activas($1) as n`, [barberiaId])).rows[0].n;
  const sillones = (
    await db.query(`select id from sillas where barberia_id = $1 and activa order by orden limit $2`, [
      barberiaId,
      nSillas,
    ])
  ).rows;
  for (const s of sillones) {
    await db.query(
      `insert into citas (barberia_id, cliente_id, servicio_id, inicio, estado, origen, silla_id)
       values ($1, $2, $3, ((current_date + 6) + time '10:00') at time zone 'Europe/Madrid', 'confirmada', 'manual', $4)`,
      [barberiaId, aCli, svc.id, s.id],
    );
  }
  let ocupado = false;
  try {
    await db.query(
      `select mover_cita($1, $2, ((current_date + 6) + time '10:00') at time zone 'Europe/Madrid')`,
      [aTok, nueva],
    );
  } catch (e) {
    ocupado = e.message.includes('horario_ocupado');
  }
  ok(ocupado, 'No se puede mover a un hueco sin sillón libre');

  /* Y no se mueve una cita que empieza en menos de dos horas */
  const pronta = (
    await db.query(
      `insert into citas (barberia_id, cliente_id, servicio_id, inicio, estado, origen)
       values ($1, $2, $3, now() + interval '1 hour', 'confirmada', 'manual') returning id`,
      [barberiaId, aCli, svc.id],
    )
  ).rows[0].id;
  let demasiadoTarde = false;
  try {
    await db.query(`select mover_cita($1, $2, (select now() + interval '7 days'))`, [aTok, pronta]);
  } catch (e) {
    demasiadoTarde = e.message.includes('demasiado_tarde');
  }
  ok(demasiadoTarde, 'No se mueve una cita con menos de dos horas');

  /* Huecos como instantes reales, en la zona del local */
  const diaPrueba = (await db.query(`select (now() + interval '10 days')::date as d`)).rows[0].d;
  const horas = (
    await db.query(`select huecos_asistente('barberia-paco', $1::date, 30) as h`, [diaPrueba])
  ).rows[0].h;
  ok(Array.isArray(horas) && horas.length > 0, 'huecos_asistente() devuelve instantes', String(horas.length));

  const primera = horas[0];
  const enMadrid = (
    await db.query(
      `select extract(hour from ($1::timestamptz at time zone 'Europe/Madrid'))::int as h`,
      [primera],
    )
  ).rows[0].h;
  ok(enMadrid >= 10 && enMadrid <= 19, 'Los instantes caen en el horario del local', `${enMadrid}h`);

  /* Ocupados todos los sillones a esa hora, el hueco desaparece */
  const sillonesDia = (
    await db.query(`select id from sillas where barberia_id = $1 and activa`, [barberiaId])
  ).rows;
  for (const s of sillonesDia) {
    await db.query(
      `insert into citas (barberia_id, cliente_id, servicio_id, inicio, estado, origen, silla_id)
       values ($1, $2, $3, $4, 'confirmada', 'manual', $5)`,
      [barberiaId, aCli, svc.id, primera, s.id],
    );
  }
  const trasOcupar = (
    await db.query(`select huecos_asistente('barberia-paco', $1::date, 30) as h`, [diaPrueba])
  ).rows[0].h;
  ok(
    Array.isArray(trasOcupar) && !trasOcupar.includes(primera),
    'Con el hueco ocupado, deja de ofrecerse',
  );

  /* Las citas vivas del cliente, para cancelar y mover */
  const mcs = (await db.query(`select mis_citas($1) as r`, [aTok])).rows[0].r;
  ok(
    Array.isArray(mcs.citas) && mcs.citas.length >= 1 && !!mcs.citas[0].servicio_id,
    'mis_citas() devuelve las citas vivas con su servicio',
    String(mcs.citas?.length ?? 0),
  );

  /* Local suspendido: el recuadro no atiende */
  await db.query(`update barberias set estado_cobro = 'suspendido' where id = $1`, [barberiaId]);
  const sus = (await db.query(`select asistente_publico($1) as r`, [aTok])).rows[0].r;
  ok(sus.estado === 'suspendido', 'Con el local suspendido, el recuadro no atiende');
  await db.query(`update barberias set estado_cobro = 'al_dia' where id = $1`, [barberiaId]);

  /* El barbero lo apaga, le pone nombre y lo vuelve a encender */
  await db.query(
    `insert into asistente_config (barberia_id, nombre, activo) values ($1, 'Julia', false)`,
    [barberiaId],
  );
  const apagado = (await db.query(`select asistente_publico($1) as r`, [aTok])).rows[0].r;
  ok(apagado.estado === 'apagado', 'El barbero puede apagar el recuadro');

  await db.query(`update asistente_config set activo = true where barberia_id = $1`, [barberiaId]);
  const conNombre = (await db.query(`select asistente_publico($1) as r`, [aTok])).rows[0].r;
  ok(conNombre.asistente.nombre === 'Julia', 'El nombre del asistente lo pone el local');

  /* Consumo del mes y limpieza */
  await db.query(`insert into asistente_conversacion (barberia_id, cliente_id) values ($1, $2)`, [
    barberiaId,
    aCli,
  ]);
  const consumo = (await db.query(`select asistente_consumo($1) as r`, [barberiaId])).rows[0].r;
  ok(
    consumo.conversaciones === 1 && consumo.limite === 300,
    'El consumo del mes se cuenta',
    JSON.stringify(consumo),
  );

  await db.query(
    `insert into asistente_conversacion (barberia_id, cliente_id, abierta_en)
     values ($1, $2, now() - interval '120 days')`,
    [barberiaId, aCli],
  );
  const borradas = (await db.query(`select limpiar_asistente() as n`)).rows[0].n;
  ok(borradas >= 1, 'La limpieza borra las conversaciones de más de 90 días');

  /* Topes del asistente y registro del coste */
  const conv = await db.query(
    `insert into asistente_conversacion (barberia_id, cliente_id) values ($1, $2) returning id`,
    [barberiaId, aCli],
  );
  const convId = conv.rows[0].id;
  await db.query(
    `insert into asistente_mensaje (conversacion_id, papel, texto)
     values ($1, 'cliente', 'hola'), ($1, 'asistente', 'buenas')`,
    [convId],
  );
  const m24 = (await db.query(`select asistente_mensajes_24h($1) as n`, [aCli])).rows[0].n;
  const mmes = (await db.query(`select asistente_mensajes_mes($1) as n`, [barberiaId])).rows[0].n;
  const mhoy = (await db.query(`select asistente_mensajes_hoy() as n`)).rows[0].n;
  ok(
    m24 >= 2 && mmes >= 2 && mhoy >= 2,
    'Los contadores de mensajes suman los turnos',
    JSON.stringify({ m24, mmes, mhoy }),
  );

  await db.query(`select asistente_registrar_turno($1, 100, 50, 0.00012, 'consulta', false)`, [convId]);
  await db.query(`select asistente_registrar_turno($1, 100, 50, 0.00012, 'consulta', false)`, [convId]);
  const acc = (
    await db.query(
      `select tokens_entrada, tokens_salida, coste from asistente_conversacion where id = $1`,
      [convId],
    )
  ).rows[0];
  ok(
    acc.tokens_entrada === 200 && acc.tokens_salida === 100 && Number(acc.coste) === 0.00024,
    'El turno suma tokens y coste, no los sobrescribe',
    JSON.stringify(acc),
  );

  /* Idempotencia de Stripe */
  await db.query(`insert into stripe_eventos (id, tipo) values ('evt_prueba', 'invoice.paid')`);
  let eventoRepetido = false;
  try {
    await db.query(`insert into stripe_eventos (id, tipo) values ('evt_prueba', 'invoice.paid')`);
  } catch {
    eventoRepetido = true;
  }
  ok(eventoRepetido, 'Un evento repetido de Stripe se rechaza');

  /* El PIN manda: sin él ni saluda */
  await db.query(`select pin_poner($1, '4821')`, [aTok]);
  const protegida = (await db.query(`select asistente_publico($1) as r`, [aTok])).rows[0].r;
  ok(
    protegida.estado === 'denegada' && !protegida.cliente,
    'Con PIN, el recuadro no saluda por su nombre',
  );

  const conPin = (await db.query(`select asistente_publico($1, '4821') as r`, [aTok])).rows[0].r;
  ok(conPin.estado === 'abierta', 'Con el PIN correcto, sí');

  /* ------------------------------------------------------------------ */
  /* Recepción por WhatsApp                                             */
  /* ------------------------------------------------------------------ */

  {
  const wa = (await db.query(
    `insert into barberias (nombre, slug) values ('Barbería WhatsApp', 'barberia-wa') returning id`,
  )).rows[0].id;

  // Un dueño propio: un usuario no puede tener dos locales.
  const waDueno = crypto.randomUUID();
  await db.query(`insert into auth.users (id) values ($1)`, [waDueno]);
  await db.query(
    `insert into barberos (id, barberia_id, nombre) values ($1, $2, 'Dueño WA')`,
    [waDueno, wa],
  );
  await db.query(`select set_config('test.uid', $1, false)`, [waDueno]);
  await db.query(
    `insert into horarios (barberia_id, dia_semana, abre, cierra)
     select $1, g, '09:00', '20:00' from generate_series(0, 6) g`,
    [wa],
  );
  await db.query(
    `insert into servicios (barberia_id, nombre, precio, minutos, orden)
     values ($1, 'Corte WA', 15, 30, 1)`,
    [wa],
  );
  await db.query(
    `insert into asistente_config (barberia_id, nombre, canal_whatsapp)
     values ($1, 'Nico', true)`,
    [wa],
  );
  await db.query(
    `insert into wa_linea (barberia_id, telefono, telefono_visible, estado, modo, phone_number_id)
     values ($1, '34600999888', '+34 600 99 98 88', 'activa', 'prueba', 'PN-WA')`,
    [wa],
  );

  const clienteWa = (await db.query(
    `insert into clientes (barberia_id, codigo, nombre, telefono, cons_avisos)
     values ($1, 'W-0001', 'Carlos Ruiz', '+34 600 11 22 33', true) returning id`,
    [wa],
  )).rows[0].id;

  ok(
    (await db.query(`select normalizar_telefono('+34 600 11 22 33') as t`)).rows[0].t === '600112233',
    'El teléfono se normaliza a nueve dígitos',
  );

  // Sin vínculo todavía: el número no está en ninguna ficha.
  let fichaWa = (await db.query(`select wa_publico($1, '34600112233') as r`, [wa])).rows[0].r;
  ok(fichaWa.estado === 'nuevo', 'Un número sin vínculo entra como cliente nuevo');

  const vinc = (await db.query(`select wa_vincular_auto($1, '34600112233', '34600112233') as r`, [wa]))
    .rows[0].r;
  ok(vinc.vinculado === true, 'Si el número está en una ficha, se vincula solo');

  fichaWa = (await db.query(`select wa_publico($1, '34600112233') as r`, [wa])).rows[0].r;
  ok(
    fichaWa.estado === 'abierta' && fichaWa.cliente.nombre === 'Carlos Ruiz',
    'Y a partir de ahí el agente sabe quién es',
  );

  // El canal apagado no atiende.
  await db.query(`update asistente_config set canal_whatsapp = false where barberia_id = $1`, [wa]);
  ok(
    (await db.query(`select wa_publico($1, '34600112233') as r`, [wa])).rows[0].r.estado === 'apagado',
    'Con el canal apagado, no contesta',
  );
  await db.query(`update asistente_config set canal_whatsapp = true where barberia_id = $1`, [wa]);

  // Un mensaje repetido de Meta no se atiende dos veces.
  const primero = (await db.query(`select wa_mensaje_entrante($1, '34600112233', 'wamid.X', 'text', 'hola') as n`, [wa])).rows[0].n;
  const segundo = (await db.query(`select wa_mensaje_entrante($1, '34600112233', 'wamid.X', 'text', 'hola') as n`, [wa])).rows[0].n;
  ok(primero === true && segundo === false, 'El reintento del webhook no se procesa dos veces');

  // Código: un número que no está en la ficha puede enlazarla.
  const otroCliente = (await db.query(
    `insert into clientes (barberia_id, codigo, nombre, telefono, cons_avisos)
     values ($1, 'W-0002', 'Marta Gil', '965000000', true) returning id`,
    [wa],
  )).rows[0].id;

  const pedido = (await db.query(`select wa_codigo_pedir($1, '34600777888') as r`, [wa])).rows[0].r;
  ok(/^\d{6}$/.test(String(pedido.codigo)), 'El código que se manda tiene seis cifras');

  const malo = (await db.query(`select wa_codigo_comprobar($1, '34600777888', '000000') as r`, [wa])).rows[0].r;
  ok(malo.ok === false, 'Un código que no es, no vale');

  const bueno = (await db.query(`select wa_codigo_comprobar($1, '34600777888', $2) as r`, [wa, pedido.codigo]))
    .rows[0].r;
  ok(bueno.ok === true && bueno.cliente_id === null, 'Un código válido se acepta');

  // Lista de espera: se apunta y se le ofrece el hueco que se libera.
  const espera = (await db.query(
    `select wa_espera_apuntar($1, '34600112233', 'Carlos', (select id from servicios where barberia_id = $1 limit 1), current_date, null, 'cualquiera') as r`,
    [wa],
  )).rows[0].r;
  ok(espera.apuntado === true && espera.puesto === 1, 'Se apunta en la lista de espera');

  const citaFutura = (await db.query(
    `insert into citas (barberia_id, cliente_id, servicio_id, inicio, estado)
     select $1, $2, s.id, now() + interval '3 days', 'confirmada'
       from servicios s where s.barberia_id = $1 limit 1 returning id`,
    [wa, otroCliente],
  )).rows[0].id;

  await db.query(`update citas set estado = 'cancelada' where id = $1`, [citaFutura]);
  const ofertaCreada = (await db.query(
    `select count(*)::int n from lista_espera_oferta where barberia_id = $1`,
    [wa],
  )).rows[0].n;
  ok(ofertaCreada === 1, 'Al cancelar, el hueco se ofrece a quien espera');

  const mia = (await db.query(`select wa_espera_mia($1, '34600112233') as r`, [wa])).rows[0].r;
  ok(mia.oferta && mia.oferta.inicio, 'El cliente ve el hueco que le han ofrecido');

  const resuelta = (await db.query(`select wa_oferta_resolver($1, true) as r`, [mia.oferta.id])).rows[0].r;
  ok(resuelta.ok === true, 'Y lo puede aceptar');

  // Recordatorios: se reclaman una vez, no dos.
  await db.query(
    `update citas set inicio = now() + interval '20 hours' where id = $1`,
    [citaFutura],
  );
  await db.query(`update citas set estado = 'confirmada' where id = $1`, [citaFutura]);
  await db.query(`update wa_linea set modo = 'real' where barberia_id = $1`, [wa]);

  const rec1 = (await db.query(`select wa_recordatorios_reclamar(50) as r`)).rows[0].r;
  const rec2 = (await db.query(`select wa_recordatorios_reclamar(50) as r`)).rows[0].r;
  ok(Array.isArray(rec1) && rec1.length >= 1, 'Se reclama el recordatorio de la cita de mañana');
  ok(Array.isArray(rec2) && rec2.length === 0, 'Y no se reclama dos veces');

  await db.query(`select wa_recordatorio_resultado($1, false, 'fallo de prueba')`, [citaFutura]);
  const estadoRec = (await db.query(`select estado from recordatorio where cita_id = $1`, [citaFutura])).rows[0];
  ok(estadoRec.estado === 'fallo', 'Un envío fallido queda registrado como fallo');

  // Aprobaciones: el hueco queda bloqueado y el dueño decide.
  const citaPend = (await db.query(
    `insert into citas (barberia_id, cliente_id, servicio_id, inicio, estado)
     select $1, $2, s.id, now() + interval '5 days', 'pendiente'
       from servicios s where s.barberia_id = $1 limit 1 returning id`,
    [wa, clienteWa],
  )).rows[0].id;
  const aprob = (await db.query(`select wa_aprobacion_crear($1, 'cita', $2, 'quiere cita') as id`, [wa, citaPend]))
    .rows[0].id;
  ok(
    (await db.query(`select recepcion_aprobar($1, true) as ok`, [aprob])).rows[0].ok === true,
    'El dueño aprueba su propia cita',
  );
  const trasAprobar = (await db.query(`select estado from citas where id = $1`, [citaPend])).rows[0].estado;
  ok(trasAprobar === 'confirmada', 'Aprobar confirma la cita');

  // El panel del dueño, con sus cifras.
  const panel = (await db.query(`select recepcion_panel($1) as r`, [wa])).rows[0].r;
  ok(panel.linea && panel.linea.estado === 'activa', 'El panel enseña la línea');
  ok(typeof panel.metricas.conversaciones === 'number' && panel.topes.conversaciones === 300,
     'Y sus métricas con los topes del mes');
  ok(Array.isArray(panel.espera), 'Y la lista de espera');

  // Otro local no puede mirar este panel.
  const intruso = crypto.randomUUID();
  await db.query(`insert into auth.users (id) values ($1)`, [intruso]);
  await db.query(`select set_config('test.uid', $1, false)`, [intruso]);
  const panelAjeno = (await db.query(`select recepcion_panel($1) as r`, [wa])).rows[0].r;
  ok(panelAjeno.error === 'sin_permiso', 'Y nadie de fuera puede verlo');

  await db.query(`select set_config('test.uid', $1, false)`, [waDueno]);

  /* El complemento se paga en Stripe: sin él, no hay recepción */
  const reqSinPagar = (await db.query(
    `select recepcion_requisitos($1) as r`, [wa])).rows[0].r;
  ok(reqSinPagar.pagada === false && reqSinPagar.puede === false,
     'Sin el complemento pagado, no se puede activar la recepción');

  await db.query(`select wa_recepcion_pagada($1, true)`, [wa]);
  const reqPagado = (await db.query(`select recepcion_requisitos($1) as r`, [wa])).rows[0].r;
  ok(reqPagado.pagada === true, 'Al pagarlo, queda marcado');
  ok(
    reqPagado.minimo === 10 && reqPagado.puede === false && reqPagado.faltan > 0,
    'Pero sigue sin poder: le faltan llaveros (mínimo 10)',
    String(reqPagado.faltan),
  );
  await db.query(`select wa_recepcion_pagada($1, false)`, [wa]);

  /* El cobro manda: suspendido no hay WhatsApp */
  // La cita se crea antes de suspender: con el local suspendido la base
  // no deja escribir, que es justo lo que hay que comprobar.
  const citaSuspendida = (await db.query(
    `insert into citas (barberia_id, cliente_id, servicio_id, inicio, estado)
     select $1, $2, s.id, now() + interval '20 hours', 'confirmada'
       from servicios s where s.barberia_id = $1 limit 1 returning id`,
    [wa, otroCliente],
  )).rows[0].id;

  await db.query(`update barberias set estado_cobro = 'suspendido' where id = $1`, [wa]);
  const lineaSuspendida = (await db.query(
    `select estado, ultimo_error from wa_linea where barberia_id = $1`, [wa])).rows[0];
  ok(lineaSuspendida.estado === 'pausa', 'Al suspenderse el local, la línea se pausa',
     JSON.stringify(lineaSuspendida));

  ok(
    (await db.query(`select wa_publico($1, '34600112233') as r`, [wa])).rows[0].r.estado === 'suspendido',
    'Y no contesta a los clientes',
  );

  // Un recordatorio de un local suspendido no sale: no se gasta mensajería.
  const recSuspendido = (await db.query(`select wa_recordatorios_reclamar(50) as r`)).rows[0].r;
  ok(Array.isArray(recSuspendido) && recSuspendido.length === 0,
     'Un local suspendido no manda recordatorios', JSON.stringify(recSuspendido).slice(0, 60));

  await db.query(`update barberias set estado_cobro = 'al_dia' where id = $1`, [wa]);
  ok(
    (await db.query(`select estado from wa_linea where barberia_id = $1`, [wa])).rows[0].estado === 'activa',
    'Al pagar, la línea vuelve sola',
  );
  await db.query(`delete from citas where id = $1`, [citaSuspendida]);

  // Desconectar deja el canal apagado y borra el token.
  await db.query(`select wa_desconectar($1)`, [wa]);
  const tras = (await db.query(
    `select w.estado, c.canal_whatsapp from wa_linea w join asistente_config c on c.barberia_id = w.barberia_id where w.barberia_id = $1`,
    [wa],
  )).rows[0];
  ok(tras.estado === 'pausa' && tras.canal_whatsapp === false, 'Desconectar apaga el canal');
  }

  /* El horario se edita desde Ajustes: una semana entera, validada antes de escribir */
  await db.query(`select set_config('test.uid', $1, false)`, [dueno]);

  const semana = [
    { dia: 0, abierto: false },
    { dia: 1, abierto: true, abre: '09:00', cierra: '18:00', descanso_desde: '14:00', descanso_hasta: '15:00' },
    { dia: 2, abierto: true, abre: '09:00', cierra: '18:00', descanso_desde: '14:00', descanso_hasta: '15:00' },
    { dia: 3, abierto: true, abre: '09:00', cierra: '18:00' },
    { dia: 4, abierto: true, abre: '09:00', cierra: '18:00' },
    { dia: 5, abierto: true, abre: '09:00', cierra: '18:00' },
    { dia: 6, abierto: true, abre: '10:00', cierra: '14:00' },
  ];
  await db.query(`select guardar_horario($1::jsonb)`, [JSON.stringify(semana)]);

  const semanaGuardada = (await db.query(
    `select dia_semana, abre, cierra, descanso_desde, descanso_hasta
       from horarios where barberia_id = $1 order by dia_semana`,
    [barberiaId],
  )).rows;
  ok(
    semanaGuardada.length === 6 && !semanaGuardada.some((r) => r.dia_semana === 0),
    'guardar_horario() deja solo los días abiertos',
    `${semanaGuardada.length} días`,
  );
  const lunes = semanaGuardada.find((r) => r.dia_semana === 1);
  ok(
    Boolean(lunes) && String(lunes.descanso_desde) === '14:00:00',
    'Y guarda el descanso de cada día',
  );

  let invertido = false;
  try {
    await db.query(
      `select guardar_horario('[{"dia":1,"abierto":true,"abre":"19:00","cierra":"10:00"}]'::jsonb)`,
    );
  } catch {
    invertido = true;
  }
  const trasFallo = (await db.query(
    `select count(*)::int as n from horarios where barberia_id = $1`,
    [barberiaId],
  )).rows[0].n;
  ok(invertido && trasFallo === 6, 'Un horario inválido se rechaza y no borra el bueno');

  let descansoFuera = false;
  try {
    await db.query(
      `select guardar_horario('[{"dia":2,"abierto":true,"abre":"09:00","cierra":"18:00","descanso_desde":"17:00","descanso_hasta":"19:00"}]'::jsonb)`,
    );
  } catch {
    descansoFuera = true;
  }
  ok(descansoFuera, 'El descanso tiene que caber dentro del horario');

  // El domingo cerrado no ofrece ni un hueco, aunque la fecha exista.
  const domingo = new Date();
  domingo.setDate(domingo.getDate() + ((7 - domingo.getDay()) % 7 || 7));
  const fechaDomingo = `${domingo.getFullYear()}-${String(domingo.getMonth() + 1).padStart(2, '0')}-${String(domingo.getDate()).padStart(2, '0')}`;
  const sinDomingo = (await db.query(`select huecos_publicos('barberia-paco', $1, 30, 30) as h`, [fechaDomingo])).rows[0].h;
  ok(Array.isArray(sinDomingo) && sinDomingo.length === 0, 'Un día cerrado no ofrece huecos');

  /* ------------------------------------------------------------------ */
  /* Endurecimiento de producción                                       */
  /* ------------------------------------------------------------------ */

  await db.query(`select set_config('test.uid', $1, false)`, [dueno]);
  const aclLocal = await db.query(
    `select has_function_privilege('authenticated',
       'public.crear_local(text,text,text,public.tipo_negocio)', 'execute') as puede`,
  );
  ok(aclLocal.rows[0].puede === false, 'Un usuario normal ya no puede crear locales con crear_local');

  const nuevoDueno = '44444444-4444-4444-4444-444444444444';
  await db.query(`insert into auth.users (id) values ($1)`, [nuevoDueno]);
  await db.query(`select set_config('test.uid', $1, false)`, [nuevoDueno]);
  const nuevoLocal = (
    await db.query(`select crear_local('Nuevo', 'nuevo-local') as id`)
  ).rows[0].id;
  const cobroInicial = (
    await db.query(`select estado_cobro, proximo_pago from barberias where id = $1`, [nuevoLocal])
  ).rows[0];
  ok(
    cobroInicial.estado_cobro === 'pendiente' && cobroInicial.proximo_pago !== null,
    'Un local nuevo nace pendiente y con fecha de pago',
    JSON.stringify(cobroInicial),
  );

  await db.query(`select set_config('test.uid', $1, false)`, [dueno]);

  let pasado = false;
  try {
    await db.query(
      `select solicitar_cita('barberia-paco',
         (select id from servicios where barberia_id = $1 limit 1),
         now() - interval '2 days', 'Pasado', '699000111')`,
      [barberiaId],
    );
  } catch (e) {
    pasado = e.message.includes('hora_pasada');
  }
  ok(pasado, 'Una reserva en el pasado se rechaza');

  let fueraHorario = false;
  try {
    await db.query(
      `select solicitar_cita('barberia-paco',
         (select id from servicios where barberia_id = $1 limit 1),
         ((current_date + 2) + time '03:00') at time zone 'Europe/Madrid',
         'Madrugada', '699000222')`,
      [barberiaId],
    );
  } catch (e) {
    fueraHorario = e.message.includes('fuera_de_horario');
  }
  ok(fueraHorario, 'Una reserva a las 03:00 se rechaza por horario');

  /* La cita manual pasa por el mismo cerrojo y la misma validación */
  let citaManual = null;
  const servicioManual = (
    await db.query(`select id from servicios where barberia_id = $1 limit 1`, [barberiaId])
  ).rows[0].id;
  for (let i = 1; i <= 7 && !citaManual; i++) {
    const d = new Date();
    d.setDate(d.getDate() + i);
    const f = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const horas = (
      await db.query(`select huecos_publicos('barberia-paco', $1, 30, 30) as h`, [f])
    ).rows[0].h;
    if (!Array.isArray(horas) || horas.length === 0) continue;
    const r = await db.query(
      `select crear_cita($1, $2, ($3::timestamp at time zone 'Europe/Madrid'), 'manual', '', null, $4) as id`,
      [clienteId, servicioManual, `${f}T${horas[0]}:00`, dueno],
    );
    citaManual = r.rows[0].id;
  }
  ok(!!citaManual, 'crear_cita() crea una cita manual con validación');
  const barberoCita = citaManual
    ? (await db.query(`select barbero_id from citas where id = $1`, [citaManual])).rows[0].barbero_id
    : null;
  ok(barberoCita === dueno, 'La cita manual guarda el profesional elegido');

  /* ---------- Escaparate ---------- */

  const escaparateInicial = (
    await db.query(`select count(*)::int as n from escaparates where barberia_id = $1`, [barberiaId])
  ).rows[0].n;
  ok(escaparateInicial === 1, 'Cada local nace con su configuración de escaparate');

  await db.query(`select set_config('test.uid', '', false)`);
  await db.query(
    `update barberias set estado_cobro = 'al_dia', escaparate_activo = true where id = $1`,
    [barberiaId],
  );
  await db.query(`select set_config('test.uid', $1, false)`, [dueno]);
  await db.query(
    `update escaparates
        set publicado = true,
            descripcion = 'Cortes clásicos y arreglo de barba en el centro.',
            lat = 38.3450, lng = -0.4810, radio_metros = 1000,
            categorias_permitidas = '{}', permitir_competencia = false,
            mostrar_publicidad = true
      where barberia_id = $1`,
    [barberiaId],
  );

  await db.query(
    `insert into escaparate_promos (barberia_id, titulo, texto, desde, hasta, activo)
     values ($1, 'Promo de prueba', 'Corte + barba esta semana', current_date, current_date + 7, true),
            ($1, 'Caducada', 'No debe salir', current_date - 10, current_date - 1, true)`,
    [barberiaId],
  );
  await db.query(
    `insert into escaparate_fotos (barberia_id, url, titulo, descripcion, servicio_id, barbero_id, precio, orden)
     values ($1, '/img/trabajo.jpg', 'Corte degradado', 'Un trabajo real', $2, $3, 25, 0)`,
    [barberiaId, servicioManual, dueno],
  );

  const escaparatePub = (
    await db.query(`select escaparate_publico('barberia-paco') as e`)
  ).rows[0].e;
  ok(escaparatePub?.id === barberiaId, 'El escaparate público devuelve el local publicado');
  ok(Array.isArray(escaparatePub?.servicios) && escaparatePub.servicios.length > 0, 'El escaparate incluye los servicios');
  ok(Array.isArray(escaparatePub?.profesionales) && escaparatePub.profesionales.length > 0, 'El escaparate incluye el equipo');
  ok(escaparatePub?.fotos?.length === 1 && escaparatePub.fotos[0].servicio === 'Corte', 'La galería enlaza el servicio');
  ok(escaparatePub?.promos?.length === 1 && escaparatePub.promos[0].titulo === 'Promo de prueba', 'Solo salen las promociones vigentes');

  await db.query(`update escaparates set publicado = false where barberia_id = $1`, [barberiaId]);
  const oculto = (await db.query(`select escaparate_publico('barberia-paco') as e`)).rows[0].e;
  ok(oculto === null, 'Sin publicar, el escaparate no existe para el público');
  await db.query(`update escaparates set publicado = true where barberia_id = $1`, [barberiaId]);

  await db.query(`select set_config('test.uid', '', false)`);
  await db.query(`update barberias set escaparate_activo = false where id = $1`, [barberiaId]);
  await db.query(`select set_config('test.uid', $1, false)`, [dueno]);
  const sinComplemento = (await db.query(`select escaparate_publico('barberia-paco') as e`)).rows[0].e;
  ok(sinComplemento === null, 'Sin el complemento pagado, el escaparate no se publica');
  await db.query(`select set_config('test.uid', '', false)`);
  await db.query(`update barberias set escaparate_activo = true where id = $1`, [barberiaId]);
  await db.query(`select set_config('test.uid', $1, false)`, [dueno]);

  /* Anunciante de otra categoría, a unos 350 m */
  const duenoTattoo = '55555555-5555-5555-5555-555555555555';
  await db.query(`insert into auth.users (id) values ($1)`, [duenoTattoo]);
  await db.query(`select set_config('test.uid', $1, false)`, [duenoTattoo]);
  const tattooId = (
    await db.query(`select crear_local('Tinta', 'tinta-local', null, 'tatuaje') as id`)
  ).rows[0].id;
  await db.query(`select set_config('test.uid', '', false)`);
  await db.query(
    `update barberias set estado_cobro = 'al_dia', escaparate_activo = true where id = $1`,
    [tattooId],
  );
  await db.query(`select set_config('test.uid', $1, false)`, [duenoTattoo]);
  await db.query(
    `update escaparates
        set publicado = true, descripcion = 'Tatuaje fino y realismo.',
            lat = 38.3480, lng = -0.4810
      where barberia_id = $1`,
    [tattooId],
  );
  await db.query(
    `insert into escaparate_promos (barberia_id, titulo, texto, desde, hasta, activo)
     values ($1, 'Primera sesión', 'Diseño pequeño desde 60 €', current_date, current_date + 10, true)`,
    [tattooId],
  );

  const tokenEsc = (
    await db.query(
      `insert into clientes (barberia_id, codigo, nombre, telefono)
       values ($1, 'P-9002', 'Cliente Escaparate', '600777666') returning token_publico`,
      [barberiaId],
    )
  ).rows[0].token_publico;
  await db.query(`select set_config('test.uid', $1, false)`, [dueno]);
  const anuncio = (await db.query(`select escaparate_anuncio($1) as a`, [tokenEsc])).rows[0].a;
  ok(anuncio?.slug === 'tinta-local', 'El anuncio elige un comercio cercano compatible');
  ok(
    anuncio?.distancia_metros >= 300 && anuncio.distancia_metros <= 400,
    'La distancia se calcula desde el local, sin pedir ubicación al cliente',
    String(anuncio?.distancia_metros),
  );

  await db.query(`update barberias set tipo = 'barberia' where id = $1`, [tattooId]);
  const competencia = (await db.query(`select escaparate_anuncio($1) as a`, [tokenEsc])).rows[0].a;
  ok(competencia === null, 'La competencia directa queda excluida por defecto');
  await db.query(`update barberias set tipo = 'tatuaje' where id = $1`, [tattooId]);

  await db.query(
    `update escaparates set categorias_permitidas = '{unas}' where barberia_id = $1`,
    [barberiaId],
  );
  const categoria = (await db.query(`select escaparate_anuncio($1) as a`, [tokenEsc])).rows[0].a;
  ok(categoria === null, 'Solo se anuncian las categorías permitidas');
  await db.query(
    `update escaparates set categorias_permitidas = '{tatuaje}' where barberia_id = $1`,
    [barberiaId],
  );
  ok(
    (await db.query(`select escaparate_anuncio($1) as a`, [tokenEsc])).rows[0].a?.slug === 'tinta-local',
    'La categoría permitida deja pasar al anunciante',
  );
  await db.query(`update escaparates set categorias_permitidas = '{}' where barberia_id = $1`, [barberiaId]);

  await db.query(`update escaparates set radio_metros = 100 where barberia_id = $1`, [barberiaId]);
  const lejos = (await db.query(`select escaparate_anuncio($1) as a`, [tokenEsc])).rows[0].a;
  ok(lejos === null, 'Fuera del radio no se muestra publicidad');
  await db.query(`update escaparates set radio_metros = 1000 where barberia_id = $1`, [barberiaId]);

  await db.query(`select escaparate_bloquear('tinta-local', true)`);
  ok(
    (await db.query(`select escaparate_anuncio($1) as a`, [tokenEsc])).rows[0].a === null,
    'Un establecimiento bloqueado no aparece',
  );
  await db.query(`select escaparate_bloquear('tinta-local', false)`);
  ok(
    (await db.query(`select escaparate_anuncio($1) as a`, [tokenEsc])).rows[0].a?.slug === 'tinta-local',
    'Al desbloquear vuelve a aparecer',
  );

  await db.query(`update escaparates set permitir_competencia = true where barberia_id = $1`, [barberiaId]);
  await db.query(`update barberias set tipo = 'barberia' where id = $1`, [tattooId]);
  ok(
    (await db.query(`select escaparate_anuncio($1) as a`, [tokenEsc])).rows[0].a?.slug === 'tinta-local',
    'El dueño puede permitir competencia expresa',
  );
  await db.query(`update barberias set tipo = 'tatuaje' where id = $1`, [tattooId]);
  await db.query(`update escaparates set permitir_competencia = false where barberia_id = $1`, [barberiaId]);

  /* Eventos y resultados */
  const clienteTattoo = (
    await db.query(
      `insert into clientes (barberia_id, codigo, nombre, telefono, cons_datos, privacidad)
       values ($1, 'T-0001', 'Cliente Tinta', '600999888', true, 'activo') returning id`,
      [tattooId],
    )
  ).rows[0].id;
  const servicioTattoo = (
    await db.query(`select id from servicios where barberia_id = $1 limit 1`, [tattooId])
  ).rows[0].id;
  const citaTattoo = (
    await db.query(
      `insert into citas (barberia_id, cliente_id, servicio_id, inicio, estado, origen)
       values ($1, $2, $3, now() + interval '1 day', 'atendida', 'web') returning id`,
      [tattooId, clienteTattoo, servicioTattoo],
    )
  ).rows[0].id;

  await db.query(`select registrar_evento_escaparate('visita', 'tinta-local', 'directo', null, null, 'v1')`);
  await db.query(`select registrar_evento_escaparate('impresion', 'tinta-local', 'publicidad', 'barberia-paco', null, 's1')`);
  await db.query(`select registrar_evento_escaparate('clic', 'tinta-local', 'publicidad', 'barberia-paco', null, 's1')`);
  await db.query(
    `select registrar_evento_escaparate('reserva', 'tinta-local', 'publicidad', 'barberia-paco', $1, 's2')`,
    [citaTattoo],
  );

  await db.query(`select set_config('test.uid', $1, false)`, [duenoTattoo]);
  const stats = (await db.query(`select escaparate_estadisticas($1) as e`, [tattooId])).rows[0].e;
  ok(stats?.visitas >= 1 && stats?.impresiones >= 1 && stats?.clics >= 1, 'Las visitas, impresiones y clics se cuentan');
  ok(stats?.reservas === 1 && stats?.reservas_atendidas === 1, 'Las reservas se atribuyen al escaparate');
  ok(stats?.reservas_publicidad === 1 && stats?.clientes_nuevos === 1, 'Se distingue la publicidad y el cliente nuevo');
  await db.query(`select set_config('test.uid', $1, false)`, [dueno]);

  await db.exec(`set role anon`);
  let anonNoLee = false;
  try {
    await db.query(`select count(*) from escaparates`);
  } catch {
    anonNoLee = true;
  }
  let anonPublico = null;
  try {
    anonPublico = (await db.query(`select escaparate_publico('barberia-paco') as e`)).rows[0].e;
  } catch {
    anonPublico = null;
  }
  await db.exec(`reset role`);
  ok(anonNoLee, 'La tabla de configuración no se expone a un anónimo');
  ok(anonPublico !== null, 'El escaparate público sí se puede leer sin cuenta');

  /* ------------------------------------------------------------------ */
  /* Agenda: editar una cita, series y lista de espera                  */
  /* ------------------------------------------------------------------ */

  await db.query(`select set_config('test.uid', $1, false)`, [dueno]);

  const sillaAgenda = (
    await db.query(`select id from sillas where barberia_id = $1 and activa order by orden limit 1`, [
      barberiaId,
    ])
  ).rows[0].id;
  const servicioAgenda = (
    await db.query(`select id, minutos from servicios where barberia_id = $1 order by orden limit 1`, [
      barberiaId,
    ])
  ).rows[0];
  const clienteAgenda = (
    await db.query(
      `insert into clientes (barberia_id, codigo, nombre, telefono)
       values ($1, 'P-9101', 'Agenda Uno', '611222333') returning id`,
      [barberiaId],
    )
  ).rows[0].id;

  const citaMover = (
    await db.query(
      `insert into citas (barberia_id, cliente_id, servicio_id, inicio, estado, silla_id)
       values ($1, $2, $3, ((current_date + 10) + time '10:00') at time zone 'Europe/Madrid',
               'confirmada', $4)
       returning id`,
      [barberiaId, clienteAgenda, servicioAgenda.id, sillaAgenda],
    )
  ).rows[0].id;

  const movida = await db.query(
    `select editar_cita(
       $1,
       ((current_date + 11) + time '11:00') at time zone 'Europe/Madrid',
       $2,
       $3
     ) as ok`,
    [citaMover, servicioAgenda.id, sillaAgenda],
  );
  ok(movida.rows[0].ok === true, 'editar_cita() mueve una cita abierta');

  const movimiento = (
    await db.query(
      `select (inicio at time zone 'Europe/Madrid')::time as hora,
              (inicio at time zone 'Europe/Madrid')::date as dia
         from citas where id = $1`,
      [citaMover],
    )
  ).rows[0];
  ok(
    String(movimiento.hora).startsWith('11:00'),
    'La cita queda a la hora nueva',
    JSON.stringify(movimiento),
  );
  ok(
    (await db.query(`select (inicio at time zone 'Europe/Madrid')::date = current_date + 11 as d from citas where id = $1`, [citaMover])).rows[0].d === true,
    'Y en el día nuevo',
  );

  const intrusa = (
    await db.query(
      `insert into citas (barberia_id, cliente_id, servicio_id, inicio, estado, silla_id)
       values ($1, $2, $3, ((current_date + 12) + time '11:00') at time zone 'Europe/Madrid',
               'confirmada', $4)
       returning id`,
      [barberiaId, clienteAgenda, servicioAgenda.id, sillaAgenda],
    )
  ).rows[0].id;

  let pisada = false;
  try {
    await db.query(
      `select editar_cita(
         $1,
         ((current_date + 12) + time '11:00') at time zone 'Europe/Madrid',
         $2,
         $3
       )`,
      [citaMover, servicioAgenda.id, sillaAgenda],
    );
  } catch {
    pisada = true;
  }
  ok(pisada, 'editar_cita() no deja pisar otra cita del mismo puesto');

  /* Series: misma hora cada dos semanas, mismo puesto */
  const serie = (
    await db.query(
      `select crear_serie(
         $1, $2, ((current_date + 20) + time '16:00') at time zone 'Europe/Madrid',
         2, 3, $3
       ) as r`,
      [clienteAgenda, servicioAgenda.id, sillaAgenda],
    )
  ).rows[0].r;
  ok(
    Array.isArray(serie?.creadas) && serie.creadas.length === 3 && serie.saltadas.length === 0,
    'crear_serie() crea las tres citas',
    JSON.stringify(serie),
  );
  const deSerie = (
    await db.query(
      `select count(*)::int as n,
              count(distinct serie_id)::int as series,
              count(distinct silla_id)::int as puestos,
              count(distinct serie_cada_semanas)::int as cadas
         from citas where serie_id = $1`,
      [serie.serie_id],
    )
  ).rows[0];
  ok(
    deSerie.n === 3 && deSerie.series === 1 && deSerie.puestos === 1 && deSerie.cadas === 1,
    'Las tres comparten serie, puesto y cadencia',
    JSON.stringify(deSerie),
  );
  const fechasSerie = (
    await db.query(
      `select (inicio at time zone 'Europe/Madrid')::date - current_date as d
         from citas where serie_id = $1 order by inicio`,
      [serie.serie_id],
    )
  ).rows.map((r) => r.d);
  ok(
    fechasSerie.join(',') === '20,34,48',
    'Las citas caen cada 14 días',
    fechasSerie.join(','),
  );

  /* Una fecha ocupada se salta, no rompe la serie */
  const choque = (
    await db.query(
      `insert into citas (barberia_id, cliente_id, servicio_id, inicio, estado, silla_id)
       values ($1, $2, $3, ((current_date + 36) + time '17:00') at time zone 'Europe/Madrid',
               'confirmada', $4)
       returning id`,
      [barberiaId, clienteAgenda, servicioAgenda.id, sillaAgenda],
    )
  ).rows[0].id;
  const serieCorta = (
    await db.query(
      `select crear_serie(
         $1, $2, ((current_date + 22) + time '17:00') at time zone 'Europe/Madrid',
         2, 3, $3
       ) as r`,
      [clienteAgenda, servicioAgenda.id, sillaAgenda],
    )
  ).rows[0].r;
  ok(
    serieCorta?.creadas?.length === 2 && serieCorta?.saltadas?.length === 1,
    'La fecha ocupada se salta y la serie sigue',
    JSON.stringify(serieCorta),
  );

  /* Lista de espera pública */
  await db.exec(`set role anon`);
  const apuntada = (
    await db.query(
      `select pedir_espera(
         'barberia-paco', $1, current_date + 1, current_date + 7,
         'Espera Uno', '622222222', 'cualquiera'
       ) as r`,
      [servicioAgenda.id],
    )
  ).rows[0].r;
  ok(apuntada?.apuntado === true && Number(apuntada?.puesto) === 1, 'pedir_espera() apunta al cliente', JSON.stringify(apuntada));

  let anonNoVeEspera = null;
  try {
    anonNoVeEspera = Number((await db.query(`select count(*)::int as n from lista_espera`)).rows[0].n);
  } catch {
    anonNoVeEspera = 0;
  }
  ok(anonNoVeEspera === 0, 'La lista de espera no se expone a un anónimo');
  await db.exec(`reset role`);

  const enEspera = (
    await db.query(
      `select id, estado, telefono, desde, hasta from lista_espera where barberia_id = $1`,
      [barberiaId],
    )
  ).rows[0];
  ok(
    enEspera?.estado === 'esperando' && enEspera?.telefono === '622222222',
    'La espera queda viva y con el teléfono normalizado',
    JSON.stringify(enEspera),
  );

  const citaQueLibra = (
    await db.query(
      `insert into citas (barberia_id, cliente_id, servicio_id, inicio, estado, silla_id)
       values ($1, $2, $3, ((current_date + 2) + time '10:00') at time zone 'Europe/Madrid',
               'confirmada', $4)
       returning id, inicio`,
      [barberiaId, clienteAgenda, servicioAgenda.id, sillaAgenda],
    )
  ).rows[0];
  await db.query(`update citas set estado = 'cancelada' where id = $1`, [citaQueLibra.id]);

  const trasCancelar = (
    await db.query(`select estado from lista_espera where id = $1`, [enEspera.id])
  ).rows[0];
  const oferta = (
    await db.query(
      `select count(*)::int as n, min(inicio) as inicio
         from lista_espera_oferta where espera_id = $1 and estado = 'pendiente'`,
      [enEspera.id],
    )
  ).rows[0];
  ok(trasCancelar?.estado === 'ofrecido' && oferta.n === 1, 'Una cancelación ofrece el hueco al primero de la lista');
  ok(
    new Date(oferta.inicio).getTime() === new Date(citaQueLibra.inicio).getTime(),
    'La oferta apunta a la hora que se liberó',
  );

  let telefonoMalo = false;
  await db.exec(`set role anon`);
  try {
    await db.query(
      `select pedir_espera('barberia-paco', $1, current_date, current_date + 3, 'Sin teléfono', '123', 'cualquiera')`,
      [servicioAgenda.id],
    );
  } catch {
    telefonoMalo = true;
  }
  await db.exec(`reset role`);
  ok(telefonoMalo, 'pedir_espera() rechaza un teléfono que no son 9 cifras');

  /* ------------------------------------------------------------------ */
  /* ENTRE COLEGAS                                                      */
  /* ------------------------------------------------------------------ */

  await db.query(`select set_config('test.uid', $1, false)`, [dueno]);
  await db.query(`insert into admins (user_id) values ($1) on conflict do nothing`, [dueno]);
  await db.query(
    `update barberias set telefono_contacto = '600123123', correo_legal = 'paco@test.local'
      where id = $1`,
    [barberiaId],
  );

  const codigoRef = (
    await db.query(`select codigo_recomendacion from barberias where id = $1`, [barberiaId])
  ).rows[0].codigo_recomendacion;
  ok(/^[A-Z2-9]{6}$/.test(codigoRef ?? ''), 'Cada local tiene un código permanente', codigoRef);

  async function altaConRef(nombre, slug, email, telefono, ref) {
    const r = await db.query(
      `select crear_alta_publica(
         $1, $2, $3, 'password123', 'barberia', '', '', 'Calle Prueba 1',
         '28001', 'Madrid', 'Madrid', $4, 10, $5
       ) as r`,
      [nombre, slug, email, telefono, ref],
    );
    return r.rows[0].r;
  }

  const altaA = await altaConRef(
    'Colega Uno', 'colega-uno', 'colega1@test.local', '611000001', codigoRef,
  );
  const refA = (
    await db.query(
      `select * from entre_colegas_recomendaciones where recomendado_id = $1`,
      [altaA.barberia_id],
    )
  ).rows[0];
  ok(
    altaA.recomendacion === true &&
      refA?.recomendador_id === barberiaId &&
      refA?.estado === 'pendiente' &&
      refA?.llaveros === 5,
    'El alta con enlace crea la recomendación pendiente',
    JSON.stringify({ altaA, ref: refA?.estado }),
  );

  const altaSelf = await altaConRef(
    'Mismo Telefono', 'mismo-telefono', 'mismo@test.local', '600123123', codigoRef,
  );
  const refSelf = (
    await db.query(
      `select count(*)::int as n from entre_colegas_recomendaciones
        where recomendado_id = $1`,
      [altaSelf.barberia_id],
    )
  ).rows[0].n;
  ok(refSelf === 0, 'El autorrecomendación por teléfono no genera premio');

  const altaMala = await altaConRef(
    'Codigo Malo', 'codigo-malo', 'malo@test.local', '611000003', 'ZZZZZZ',
  );
  const refMala = (
    await db.query(
      `select count(*)::int as n from entre_colegas_recomendaciones
        where recomendado_id = $1`,
      [altaMala.barberia_id],
    )
  ).rows[0].n;
  ok(refMala === 0 && altaMala.barberia_id, 'Un código inválido no bloquea el alta ni atribuye');

  /* El pago se confirma desde el webhook (servicio), no desde el navegador */
  await db.query(`update barberias set estado_cobro = 'al_dia' where id = $1`, [altaA.barberia_id]);
  await db.query(
    `insert into suscripciones (barberia_id, estado) values ($1, 'activa')
     on conflict (barberia_id) do update set estado = 'activa'`,
    [altaA.barberia_id],
  );
  await db.query(`select entre_colegas_pago_confirmado($1)`, [altaA.barberia_id]);
  const refAPago = (
    await db.query(
      `select estado, disponible_en, pago_confirmado_en
         from entre_colegas_recomendaciones where recomendado_id = $1`,
      [altaA.barberia_id],
    )
  ).rows[0];
  ok(
    refAPago?.estado === 'en_validacion' && refAPago?.pago_confirmado_en && refAPago?.disponible_en,
    'El primer pago pasa la recomendación a validación',
    JSON.stringify(refAPago),
  );

  await db.query(
    `update entre_colegas_recomendaciones
        set disponible_en = now() - interval '1 day'
      where recomendado_id = $1`,
    [altaA.barberia_id],
  );
  await db.query(`select entre_colegas_madurar()`);
  const refADisp = (
    await db.query(
      `select estado from entre_colegas_recomendaciones where recomendado_id = $1`,
      [altaA.barberia_id],
    )
  ).rows[0];
  ok(refADisp?.estado === 'disponible', 'Al vencer la validación la recompensa está disponible');

  /* Segundo colega: acumula */
  const altaB = await altaConRef(
    'Colega Dos', 'colega-dos', 'colega2@test.local', '611000002', codigoRef,
  );
  await db.query(`update barberias set estado_cobro = 'al_dia' where id = $1`, [altaB.barberia_id]);
  await db.query(
    `insert into suscripciones (barberia_id, estado) values ($1, 'activa')
     on conflict (barberia_id) do update set estado = 'activa'`,
    [altaB.barberia_id],
  );
  await db.query(`select entre_colegas_pago_confirmado($1)`, [altaB.barberia_id]);
  await db.query(
    `update entre_colegas_recomendaciones
        set disponible_en = now() - interval '1 day'
      where recomendado_id = $1`,
    [altaB.barberia_id],
  );
  await db.query(`select entre_colegas_madurar()`);

  const panelColegas = (
    await db.query(`select entre_colegas_panel() as p`)
  ).rows[0].p;
  ok(
    panelColegas?.resumen?.disponibles === 10 && panelColegas?.resumen?.incorporados === 2,
    'El panel acumula dos recompensas',
    JSON.stringify(panelColegas?.resumen),
  );

  /* Canje parcial: 5 de 10 */
  const pedidoParcial = (
    await db.query(`select entre_colegas_solicitar(5, 5) as r`)
  ).rows[0].r;
  const trasParcial = (
    await db.query(
      `select estado, count(*)::int as n from entre_colegas_recomendaciones
        where recomendador_id = $1 group by estado`,
      [barberiaId],
    )
  ).rows;
  const porEstado = Object.fromEntries(trasParcial.map((x) => [x.estado, x.n]));
  ok(
    pedidoParcial?.cantidad === 10 &&
      pedidoParcial?.recompensa === 5 &&
      pedidoParcial?.pagados === 5 &&
      Number(pedidoParcial?.importe_material) === 10 &&
      porEstado.disponible === 1 &&
      porEstado.reservada === 1,
    'El canje parcial reserva un bloque y combina 5 de pago',
    JSON.stringify({ pedidoParcial, porEstado }),
  );

  const pedidoDb = (
    await db.query(
      `select cantidad, llaveros_recompensa, llaveros_pagados, importe_material, entre_colegas
         from pedidos_llavero where id = $1`,
      [pedidoParcial.pedido_id],
    )
  ).rows[0];
  ok(
    pedidoDb.cantidad === 10 && pedidoDb.llaveros_pagados === 5 &&
      Number(pedidoDb.importe_material) === 10 && pedidoDb.entre_colegas === true,
    'El pedido guarda recompensa y material pagado por separado',
  );

  /* Cancelar el pedido libera la reserva */
  await db.query(`select mover_pedido($1, 'cancelado')`, [pedidoParcial.pedido_id]);
  const trasCancelarPedido = (
    await db.query(
      `select count(*)::int as n from entre_colegas_recomendaciones
        where recomendador_id = $1 and estado = 'disponible'`,
      [barberiaId],
    )
  ).rows[0].n;
  ok(trasCancelarPedido === 2, 'Cancelar el pedido devuelve los llaveros al saldo');

  /* Canje completo y confirmación: los bloques quedan canjeados */
  const pedidoTotal = (
    await db.query(`select entre_colegas_solicitar(10, 0) as r`)
  ).rows[0].r;
  await db.query(`select mover_pedido($1, 'enviado')`, [pedidoTotal.pedido_id]);
  const trasEnviarColegas = (
    await db.query(
      `select count(*)::int as n from entre_colegas_recomendaciones
        where recomendador_id = $1 and estado = 'canjeada'`,
      [barberiaId],
    )
  ).rows[0].n;
  ok(trasEnviarColegas === 2, 'Enviar el pedido canjea los bloques reservados');

  let sinSaldo = false;
  try {
    await db.query(`select entre_colegas_solicitar(5, 0)`);
  } catch {
    sinSaldo = true;
  }
  ok(sinSaldo, 'No se puede canjear dos veces el mismo saldo');

  let duplicada = false;
  try {
    await db.query(
      `insert into entre_colegas_recomendaciones
         (recomendador_id, recomendado_id, recomendado_nombre, estado, llaveros)
       values ($1, $2, 'Duplicada', 'pendiente', 5)`,
      [barberiaId, altaA.barberia_id],
    );
  } catch {
    duplicada = true;
  }
  ok(duplicada, 'Un establecimiento invitado no puede tener dos recomendadores');

  /* La configuración nueva solo afecta a recomendaciones nuevas */
  await db.query(`select entre_colegas_guardar_config(true, 7, 0, 2)`);
  const altaC = await altaConRef(
    'Colega Tres', 'colega-tres', 'colega3@test.local', '611000003', codigoRef,
  );
  const refC = (
    await db.query(
      `select llaveros, dias_validacion from entre_colegas_recomendaciones
        where recomendado_id = $1`,
      [altaC.barberia_id],
    )
  ).rows[0];
  const viejas = (
    await db.query(
      `select distinct llaveros from entre_colegas_recomendaciones
        where recomendado_id in ($1, $2) order by llaveros`,
      [altaA.barberia_id, altaB.barberia_id],
    )
  ).rows.map((x) => x.llaveros);
  ok(
    refC?.llaveros === 7 && refC?.dias_validacion === 0 && viejas.join(',') === '5',
    'La configuración nueva no cambia los premios ya creados',
    JSON.stringify({ refC, viejas }),
  );

  /* El programa se puede apagar desde administración */
  await db.query(`select entre_colegas_guardar_config(false, 7, 0, 2)`);
  const altaApagada = await altaConRef(
    'Colega Apagado', 'colega-apagado', 'colega6@test.local', '611000006', codigoRef,
  );
  const apagada = (
    await db.query(
      `select count(*)::int as n from entre_colegas_recomendaciones where recomendado_id = $1`,
      [altaApagada.barberia_id],
    )
  ).rows[0].n;
  ok(apagada === 0, 'Con el programa en pausa no se atribuyen recomendaciones');
  await db.query(`select entre_colegas_guardar_config(true, 7, 0, 2)`);

  /* Ajuste manual y métricas de administración */
  await db.query(`select entre_colegas_ajuste($1, 5, 'Compensación de prueba')`, [barberiaId]);
  const adminData = (
    await db.query(`select entre_colegas_admin() as a`)
  ).rows[0].a;
  ok(
    adminData?.config?.llaveros_por_recomendacion === 7 &&
      adminData?.metricas?.total >= 3 &&
      adminData?.metricas?.llaveros_generados >= 10 &&
      Number(adminData?.metricas?.coste_estimado) > 0,
    'La administración ve configuración, métricas y coste estimado',
    JSON.stringify(adminData?.metricas).slice(0, 220),
  );
  ok(
    Array.isArray(adminData?.recomendaciones) && adminData.recomendaciones.length >= 3 &&
      Array.isArray(adminData?.movimientos) && adminData.movimientos.length > 0,
    'La administración tiene historial de recomendaciones y movimientos',
  );

  /* Invalidar una recomendación pendiente con motivo */
  const altaD = await altaConRef(
    'Colega Cuatro', 'colega-cuatro', 'colega4@test.local', '611000004', codigoRef,
  );
  await db.query(`select entre_colegas_invalidar($1, 'Prueba de incidencia')`, [
    (
      await db.query(
        `select id from entre_colegas_recomendaciones where recomendado_id = $1`,
        [altaD.barberia_id],
      )
    ).rows[0].id,
  ]);
  const invalida = (
    await db.query(
      `select estado, motivo from entre_colegas_recomendaciones where recomendado_id = $1`,
      [altaD.barberia_id],
    )
  ).rows[0];
  ok(
    invalida?.estado === 'invalidada' && invalida?.motivo === 'Prueba de incidencia',
    'El administrador invalida con motivo y queda registrado',
  );

  /* Aprobar una incidencia revisada */
  const altaE = await altaConRef(
    'Colega Cinco', 'colega-cinco', 'colega5@test.local', '611000005', codigoRef,
  );
  const refEId = (
    await db.query(
      `select id from entre_colegas_recomendaciones where recomendado_id = $1`,
      [altaE.barberia_id],
    )
  ).rows[0].id;
  await db.query(
    `update entre_colegas_recomendaciones
        set estado = 'en_validacion', pago_confirmado_en = now(),
            disponible_en = now() + interval '20 days',
            revisar = true, revisar_motivo = 'Prueba de revisión'
      where id = $1`,
    [refEId],
  );
  await db.query(`select entre_colegas_aprobar($1)`, [refEId]);
  const aprobada = (
    await db.query(
      `select estado, revisar from entre_colegas_recomendaciones where id = $1`,
      [refEId],
    )
  ).rows[0];
  ok(
    aprobada?.estado === 'disponible' && aprobada?.revisar === false,
    'El administrador aprueba una incidencia y la recompensa queda disponible',
  );

  /* RLS: un anónimo no ve recomendaciones */
  await db.exec(`set role anon`);
  let anonVe = null;
  try {
    anonVe = Number(
      (await db.query(`select count(*)::int as n from entre_colegas_recomendaciones`)).rows[0].n,
    );
  } catch {
    anonVe = 0;
  }
  await db.exec(`reset role`);
  ok(anonVe === 0, 'Las recomendaciones no se exponen a un anónimo');


  await db.query(`delete from admins where user_id = $1`, [dueno]);
  /* ------------------------------------------------------------------ */
  /* Compañero: consultas, propuestas y confirmación                    */
  /* ------------------------------------------------------------------ */
  await db.query(`select set_config('test.uid', $1, false)`, [dueno]);

  const cmPerfil = (await db.query(`select companero_perfil() as p`)).rows[0].p;
  ok(cmPerfil?.rol === 'dueno' && cmPerfil?.barberia_id === barberiaId, 'El Compañero resuelve al dueño y su local', JSON.stringify(cmPerfil));

  const cmResumen = (await db.query(`select companero_resumen($1) as r`, [barberiaId])).rows[0].r;
  ok(cmResumen && typeof cmResumen.clientes?.total === 'number', 'El resumen del Compañero es JSON con cifras', JSON.stringify(cmResumen?.clientes));
  ok(cmResumen.llaveros?.sinAsignar >= 0 && cmResumen.cola !== undefined, 'El resumen incluye llaveros y cola');

  const cmClientes = (await db.query(`select companero_clientes($1, 'todos', 60, '', 5) as r`, [barberiaId])).rows[0].r;
  ok(Array.isArray(cmClientes) && cmClientes.length >= 1, 'El Compañero lista clientes del local', JSON.stringify(cmClientes?.slice?.(0, 2)));
  const cmBusqueda = (await db.query(`select companero_clientes($1, 'todos', 60, $2, 5) as r`, [barberiaId, cmClientes?.[0]?.nombre ?? 'x'])).rows[0].r;
  ok(Array.isArray(cmBusqueda) && cmBusqueda.length >= 1, 'Y busca por nombre', JSON.stringify(cmBusqueda?.slice?.(0, 1)));

  const cmServicios = (await db.query(`select companero_servicios($1) as r`, [barberiaId])).rows[0].r;
  ok(Array.isArray(cmServicios) && cmServicios.length >= 1, 'El Compañero ve los servicios reales');

  const cmLlaveros = (await db.query(`select companero_llaveros($1) as r`, [barberiaId])).rows[0].r;
  ok(cmLlaveros.total >= 1 && Array.isArray(cmLlaveros.sin_asignar), 'El Compañero cuenta los llaveros');

  const cmPropuesta = (
    await db.query(
      `select companero_proponer('crear_cliente', $1::jsonb, 'Crear ficha de Prueba Compañero', 'bajo', 'test-companero-cliente') as r`,
      [JSON.stringify({ nombre: 'Prueba Compañero', telefono: '699000111', notas: '' })],
    )
  ).rows[0].r;
  ok(cmPropuesta?.id && cmPropuesta.ya_existia === false, 'Crear una propuesta no ejecuta nada', JSON.stringify(cmPropuesta));

  const cmRepetida = (
    await db.query(
      `select companero_proponer('crear_cliente', $1::jsonb, 'Crear ficha de Prueba Compañero', 'bajo', 'test-companero-cliente') as r`,
      [JSON.stringify({ nombre: 'Prueba Compañero', telefono: '699000111', notas: '' })],
    )
  ).rows[0].r;
  ok(cmRepetida.id === cmPropuesta.id && cmRepetida.ya_existia === true, 'La misma propuesta pendiente no se duplica');

  const cmAntes = (await db.query(`select count(*)::int as n from clientes where barberia_id = $1`, [barberiaId])).rows[0].n;
  const cmEjecutada = (await db.query(`select companero_confirmar($1) as r`, [cmPropuesta.id])).rows[0].r;
  ok(cmEjecutada.ok === true && cmEjecutada.resultado?.cliente_id, 'Confirmar ejecuta la propuesta y devuelve el id', JSON.stringify(cmEjecutada));
  const cmDespues = (await db.query(`select count(*)::int as n from clientes where barberia_id = $1`, [barberiaId])).rows[0].n;
  ok(cmDespues === cmAntes + 1, 'La ficha se ha creado exactamente una vez', `${cmAntes} → ${cmDespues}`);

  const cmDosVeces = (await db.query(`select companero_confirmar($1) as r`, [cmPropuesta.id])).rows[0].r;
  ok(cmDosVeces.ok === false && cmDosVeces.error === 'ya_resuelta', 'Confirmar dos veces no duplica la acción', JSON.stringify(cmDosVeces));

  const cmCliente = cmEjecutada.resultado.cliente_id;
  const cmPropuestaola = (
    await db.query(
      `select companero_proponer('anadir_cola', $1::jsonb, 'Añadir a la cola', 'bajo', 'test-companero-cola') as r`,
      [JSON.stringify({ cliente_id: cmCliente, servicio_id: null })],
    )
  ).rows[0].r;
  const cmCola = (await db.query(`select companero_confirmar($1) as r`, [cmPropuestaola.id])).rows[0].r;
  ok(cmCola.ok === true && cmCola.resultado?.cola_id, 'El Compañero puede añadir a la cola tras confirmar', JSON.stringify(cmCola));

  const cmEstado = (await db.query(`select estado from companero_accion where id = $1`, [cmPropuestaola.id])).rows[0].estado;
  ok(cmEstado === 'ejecutada', 'La acción queda registrada como ejecutada');

  /* Aislamiento: otro local no puede pedir datos de este */
  const cmOtra = (await db.query(`select id from barberias where slug = 'barberia-otra'`)).rows[0].id;
  let cmAislamiento = false;
  try {
    await db.query(`select companero_resumen($1)`, [cmOtra]);
  } catch (e) {
    cmAislamiento = /sin_permiso/.test(e.message);
  }
  ok(cmAislamiento, 'El Compañero no deja leer otro local');


  const cmAgenda2 = (await db.query(`select companero_agenda($1, current_date, current_date + 7, '', 10) as r`, [barberiaId])).rows[0].r;
  ok(Array.isArray(cmAgenda2), 'El Compañero lee la agenda');
  const cmEquipo2 = (await db.query(`select companero_equipo($1) as r`, [barberiaId])).rows[0].r;
  ok(Array.isArray(cmEquipo2) && cmEquipo2.length >= 1, 'El Compañero lee el equipo');
  const cmCola2 = (await db.query(`select companero_cola($1) as r`, [barberiaId])).rows[0].r;
  ok(Array.isArray(cmCola2.esperando) && Array.isArray(cmCola2.sillon), 'El Compañero lee la cola');
  const cmSuscripcion2 = (await db.query(`select companero_suscripcion($1) as r`, [barberiaId])).rows[0].r;
  ok(cmSuscripcion2?.cuota === 25 && cmSuscripcion2?.estado_cobro === 'al_dia', 'El Compañero lee la cuota', JSON.stringify(cmSuscripcion2));
  const cmEscaparate2 = (await db.query(`select companero_escaparate($1) as r`, [barberiaId])).rows[0].r;
  ok(typeof cmEscaparate2?.fotos === 'number', 'El Compañero lee el escaparate', JSON.stringify(cmEscaparate2));
  const cmRecepcion2 = (await db.query(`select companero_recepcion($1) as r`, [barberiaId])).rows[0].r;
  ok(cmRecepcion2?.contratada === false, 'El Compañero lee la recepción', JSON.stringify(cmRecepcion2));

  const cmServicio2 = cmServicios[0];
  const cmHuecos2 = (await db.query(`select companero_huecos($1, current_date + 1, $2) as r`, [barberiaId, cmServicio2.minutos])).rows[0].r;
  ok(Array.isArray(cmHuecos2), 'El Compañero consulta huecos reales', JSON.stringify(cmHuecos2?.slice?.(0, 1)));
  if (Array.isArray(cmHuecos2) && cmHuecos2.length > 0) {
    const cmInicio2 = cmHuecos2[0];
    const cmPropuestaCita2 = (
      await db.query(
        `select companero_proponer('crear_cita', $1::jsonb, 'Cita de prueba', 'medio', 'test-companero-cita') as r`,
        [JSON.stringify({ cliente_id: cmCliente, servicio_id: cmServicio2.id, inicio: cmInicio2, nota: '' })],
      )
    ).rows[0].r;
    const cmCita2 = (await db.query(`select companero_confirmar($1) as r`, [cmPropuestaCita2.id])).rows[0].r;
    ok(cmCita2.ok === true && cmCita2.resultado?.cita_id, 'El Compañero crea la cita solo al confirmar', JSON.stringify(cmCita2));

    const cmCancelar2 = (
      await db.query(
        `select companero_proponer('cancelar_cita', $1::jsonb, 'Cancelar la cita de prueba', 'alto', 'test-companero-cancelar') as r`,
        [JSON.stringify({ cita_id: cmCita2.resultado.cita_id, motivo: 'prueba' })],
      )
    ).rows[0].r;
    const cmCancelada2 = (await db.query(`select companero_confirmar($1) as r`, [cmCancelar2.id])).rows[0].r;
    const cmEstadoCita2 = (await db.query(`select estado from citas where id = $1`, [cmCita2.resultado.cita_id])).rows[0].estado;
    ok(cmCancelada2.ok === true && cmEstadoCita2 === 'cancelada', 'El Compañero cancela solo al confirmar', cmEstadoCita2);
  } else {
    ok(true, 'Sin huecos disponibles no se prueba la creación de cita');
  }


  /* El administrador tiene su propio perfil, sin barbería propia */
  const cmAdmin = '33333333-3333-3333-3333-333333333333';
  await db.query(`insert into auth.users (id) values ($1) on conflict do nothing`, [cmAdmin]);
  await db.query(`insert into admins (user_id) values ($1) on conflict do nothing`, [cmAdmin]);
  await db.query(`select set_config('test.uid', $1, false)`, [cmAdmin]);
  const cmPerfilAdmin = (await db.query(`select companero_perfil() as p`)).rows[0].p;
  ok(cmPerfilAdmin?.rol === 'admin' && cmPerfilAdmin?.barberia_id === null, 'El Compañero reconoce al administrador', JSON.stringify(cmPerfilAdmin));
  const cmResumenAdmin = (await db.query(`select companero_resumen($1) as r`, [barberiaId])).rows[0].r;
  ok(cmResumenAdmin && typeof cmResumenAdmin.clientes?.total === 'number', 'El administrador puede consultar un local');
  await db.query(`delete from admins where user_id = $1`, [cmAdmin]);
  await db.query(`select set_config('test.uid', $1, false)`, [dueno]);

  await db.query(`delete from companero_accion where barbero_id = $1`, [dueno]);

  await db.close();
}

try {
  await main();
} catch (e) {
  fallos++;
  console.log(`\n FALLO inesperado: ${e.message}`);
} finally {
  console.log(`\n${total - fallos}/${total} comprobaciones correctas`);
  process.exit(fallos === 0 ? 0 : 1);
}
