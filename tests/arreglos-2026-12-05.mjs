/**
 * Comprobaciones de los arreglos del 2026-12-05 (rama arreglos/backend).
 * PGlite en memoria, mismas migraciones que producción.
 *
 *   node tests/arreglos-2026-12-05.mjs
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

const DIR = 'supabase/migrations';
const db = new PGlite({ extensions: { pgcrypto } });
let total = 0;
let fallos = 0;
function ok(condicion, titulo, detalle = '') {
  total++;
  if (condicion) console.log(`  ok  ${titulo}`);
  else { fallos++; console.log(`  FALLO  ${titulo}${detalle ? ' — ' + detalle : ''}`); }
}
async function lanza(fn) {
  try { await fn(); return null; } catch (e) { return String(e.message || e); }
}

async function preparar() {
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth;
    create table auth.users (id uuid primary key, email text, encrypted_password text,
      email_confirmed_at timestamptz, banned_until timestamptz, updated_at timestamptz,
      instance_id uuid, aud text, role text, created_at timestamptz,
      raw_app_meta_data jsonb, raw_user_meta_data jsonb, is_sso_user boolean,
      is_anonymous boolean, confirmation_token text, recovery_token text, email_change text,
      email_change_token_new text, email_change_token_current text, phone_change text,
      phone_change_token text, reauthentication_token text);
    create table auth.identities (id uuid primary key, user_id uuid, identity_data jsonb,
      provider text, provider_id text, last_sign_in_at timestamptz, created_at timestamptz, updated_at timestamptz);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('test.uid', true), '')::uuid; $$;
    create schema extensions;
    create extension pgcrypto schema extensions;
    create schema storage;
    create table storage.buckets (id text primary key, name text, public boolean default false,
      file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
    create function storage.foldername(name text) returns text[] language sql immutable as $$
      select string_to_array(name, '/') $$;
  `);
}

async function migraciones() {
  for (const f of readdirSync(DIR).filter((x) => x.endsWith('.sql')).sort()) {
    let sql = readFileSync(join(DIR, f), 'utf8')
      .replace(/create extension if not exists pgcrypto;/i, '');
    await db.exec(sql);
  }
}

async function main() {
  await preparar();
  await migraciones();

  const A = 'aaaaaaaa-0000-0000-0000-000000000001';
  const B = 'bbbbbbbb-0000-0000-0000-000000000002';
  const uA = '11111111-0000-0000-0000-000000000001';
  const uB = '22222222-0000-0000-0000-000000000002';
  const cA = 'cccccccc-0000-0000-0000-000000000001';
  const cB = 'cccccccc-0000-0000-0000-000000000002';

  await db.exec(`
    insert into auth.users (id) values ('${uA}'), ('${uB}');
    insert into barberias (id, nombre, slug, zona) values
      ('${A}', 'Local A', 'local-a', 'Europe/Madrid'),
      ('${B}', 'Local B', 'local-b', 'Europe/Madrid');
    insert into barberos (id, barberia_id, nombre, rol) values
      ('${uA}', '${A}', 'Dueña A', 'dueno'),
      ('${uB}', '${B}', 'Dueño B', 'dueno');
    insert into clientes (id, barberia_id, codigo, nombre) values
      ('${cA}', '${A}', 'P-0001', 'Cliente A'),
      ('${cB}', '${B}', 'P-0001', 'Cliente B');
    insert into llaveros (barberia_id, token, codigo_corto) values ('${A}', 'tok-a-000000000001', 'A-001');
    insert into servicios (id, barberia_id, nombre, precio, minutos, orden) values
      ('dddddddd-0000-0000-0000-000000000001', '${A}', 'Corte', 15, 30, 1);
    insert into horarios (barberia_id, dia_semana, abre, cierra)
      select '${A}', d, '10:00', '20:00' from generate_series(0, 6) d;
    insert into sillas (barberia_id, nombre, orden) values ('${A}', 'Silla 1', 1);
  `);

  /* 8) Una sola cifra */
  ok((await db.query(`select public.llaveros_incluidos_alta() as n`)).rows[0].n === 10,
    'La cifra de llaveros incluidos es 10');

  /* 4) Llavero y cliente del mismo local */
  await db.query(`select set_config('test.uid', $1, false)`, [uA]);
  const errorCruzado = await lanza(() => db.query(`select public.vincular_llavero('tok-a-000000000001', $1)`, [cB]));
  ok(errorCruzado && errorCruzado.includes('cliente_de_otro_local'),
    'No se puede vincular un llavero a un cliente de otro local', errorCruzado || 'no lanzó');
  const okLlavero = await db.query(`select public.vincular_llavero('tok-a-000000000001', $1) as id`, [cA]);
  const llavero = (await db.query(`select estado, cliente_id from public.llaveros where token = 'tok-a-000000000001'`)).rows[0];
  ok(okLlavero.rows[0].id && llavero.estado === 'activo' && llavero.cliente_id === cA,
    'El llavero y el cliente del mismo local se vinculan', JSON.stringify(llavero));

  /* 2) Consentimiento con versión */
  const cons = await db.query(`select public.registrar_consentimiento('local-a', $1, 'datos', '2026-12-05', true) as id`, [cA]);
  const fila = (await db.query(`select tipo, version, aceptado from public.clientes_consentimiento where id = $1`, [cons.rows[0].id])).rows[0];
  ok(fila && fila.tipo === 'datos' && fila.version === '2026-12-05' && fila.aceptado === true,
    'El consentimiento queda registrado con versión y fecha', JSON.stringify(fila));
  const malTipo = await lanza(() => db.query(`select public.registrar_consentimiento('local-a', $1, 'otro', 'v1', true)`, [cA]));
  ok(malTipo && malTipo.includes('tipo_no_valido'), 'Un tipo de consentimiento inválido se rechaza', malTipo || 'no lanzó');

  /* 5) Auditoría de suscripciones, llaveros y acciones automáticas */
  await db.query(`select set_config('test.uid', '', false)`);
  await db.query(`update public.barberias set estado_cobro = 'lectura' where id = $1`, [A]);
  await db.query(`insert into public.suscripciones (barberia_id, estado) values ($1, 'activa') on conflict (barberia_id) do nothing`, [A]);
  await db.query(`update public.suscripciones set estado = 'pausada' where barberia_id = $1`, [A]);
  await db.query(`update public.llaveros set estado = 'retirado', retirado_en = now() where token = 'tok-a-000000000001'`);
  const audit = (await db.query(`select accion, count(*)::int as n from public.admin_auditoria group by accion`)).rows;
  const acciones = new Map(audit.map((r) => [r.accion, r.n]));
  ok((acciones.get('barberia') || 0) >= 1, 'La acción automática sobre barberias queda auditada');
  ok((acciones.get('suscripciones') || 0) >= 1, 'Las suscripciones quedan auditadas');
  ok((acciones.get('llaveros') || 0) >= 1, 'Los llaveros quedan auditados');

  /* 7) Códigos de recomendación */
  const codigos = [];
  for (let i = 0; i < 10; i++) {
    codigos.push((await db.query(`select public.entre_colegas_codigo_nuevo() as c`)).rows[0].c);
  }
  ok(codigos.every((c) => /^[A-Z2-9]{6}$/.test(c)), 'Los códigos tienen 6 caracteres del alfabeto', codigos.join(','));
  ok(new Set(codigos).size === codigos.length, 'Los códigos generados no se repiten');

  /* 9) Horario de verano e invierno */
  await db.query(`update public.barberias set estado_cobro = 'al_dia' where id = $1`, [A]);
  await db.query(`select set_config('test.uid', $1, false)`, [uA]);
  const verano = await db.query(`insert into public.citas (barberia_id, cliente_id, servicio_id, inicio, estado)
    values ($1, $2, 'dddddddd-0000-0000-0000-000000000001', '2027-07-15 08:00:00+00', 'confirmada')`, [A, cA]);
  const invierno = await db.query(`insert into public.citas (barberia_id, cliente_id, servicio_id, inicio, estado)
    values ($1, $2, 'dddddddd-0000-0000-0000-000000000001', '2027-01-15 09:00:00+00', 'confirmada')`, [A, cA]);
  const hVerano = (await db.query(`select public.huecos_publicos('local-a', '2027-07-15', 30, 30, 'Europe/Madrid') as h`)).rows[0].h;
  const hInvierno = (await db.query(`select public.huecos_publicos('local-a', '2027-01-15', 30, 30, 'Europe/Madrid') as h`)).rows[0].h;
  ok(Array.isArray(hVerano) && !hVerano.includes('10:00') && hVerano.includes('11:00'),
    'En verano, el hueco de las 10:00 ocupado no se ofrece (y las 11:00 sí)', JSON.stringify(hVerano));
  ok(Array.isArray(hInvierno) && !hInvierno.includes('10:00') && hInvierno.includes('11:00'),
    'En invierno, el hueco de las 10:00 ocupado no se ofrece (y las 11:00 sí)', JSON.stringify(hInvierno));
  ok(verano.rowCount === 1 && invierno.rowCount === 1, 'Las citas de prueba se crean');


  /* 1) Alta sin confirmar: local inactivo hasta confirmar el correo */
  const alta = (await db.query(`select public.crear_alta_publica(
      'Local Nuevo', 'local-nuevo', 'nuevo@example.com', 'contrasena-larga',
      'barberia', 'Calle 1', 'nuevo@example.com', 'Calle 1, 1', '03001', 'Alicante',
      'Alicante', '600000000', 10) as r`)).rows[0].r;
  const nacido = (await db.query(`select activo from public.barberias where id = $1`, [alta.barberia_id])).rows[0];
  const usuario = (await db.query(`select email_confirmed_at from auth.users where email = 'nuevo@example.com'`)).rows[0];
  ok(nacido.activo === false, 'El alta nace inactiva', JSON.stringify(nacido));
  ok(usuario.email_confirmed_at === null, 'El alta no da el correo por confirmado', String(usuario.email_confirmed_at));
  await db.query(`update auth.users set email_confirmed_at = now() where email = 'nuevo@example.com'`);
  const activado = (await db.query(`select activo from public.barberias where id = $1`, [alta.barberia_id])).rows[0];
  ok(activado.activo === true, 'Al confirmar el correo se activa el local', JSON.stringify(activado));

  /* 2) Consentimiento de cita por id */
  const citaId = 'eeeeeeee-0000-0000-0000-000000000001';
  await db.query(`insert into public.citas (id, barberia_id, cliente_id, servicio_id, inicio, estado)
    values ($1, $2, $3, 'dddddddd-0000-0000-0000-000000000001', now() + interval '10 days', 'pendiente')`,
    [citaId, A, cA]);
  const cc = await db.query(`select public.registrar_consentimiento_cita($1, '2026-12-05') as id`, [citaId]);
  const filaCita = (await db.query(`select tipo, version from public.clientes_consentimiento where id = $1`, [cc.rows[0].id])).rows[0];
  ok(filaCita.tipo === 'datos' && filaCita.version === '2026-12-05', 'La cita deja su consentimiento', JSON.stringify(filaCita));

  /* 3) Lista de espera: casilla explícita */
  const espera = await db.query(`insert into public.lista_espera (barberia_id, nombre, telefono, desde)
    values ($1, 'Espera', '600111222', current_date) returning id`, [A]);
  const ce = await db.query(`select public.registrar_consentimiento_espera($1, '2026-12-05') as id`, [espera.rows[0].id]);
  const filaEspera = (await db.query(`select cons_avisos from public.lista_espera where id = $1`, [espera.rows[0].id])).rows[0];
  const consEspera = (await db.query(`select tipo from public.clientes_consentimiento where id = $1`, [ce.rows[0].id])).rows[0];
  ok(filaEspera.cons_avisos === true && consEspera.tipo === 'avisos',
    'La espera guarda el consentimiento de avisos', JSON.stringify(filaEspera));

  /* 6) Sesión del Escaparate: sin secreto no rompe; con secreto firma */
  const sesionSin = (await db.query(`select public.escaparate_sesion() as s`)).rows[0].s;
  ok(/^[0-9a-f]{32}$/.test(sesionSin), 'Sin secreto también emite testigo de servidor', sesionSin);
  await db.query(`select set_config('app.escaparate_secret', 'secreto-de-prueba-1234', false)`);
  const sesionCon = (await db.query(`select public.escaparate_sesion() as s`)).rows[0].s;
  ok(/^[0-9a-f]{32}$/.test(sesionCon), 'Con secreto emite testigo de servidor', sesionCon);


  /* 2) Cita + consentimiento en una transacción */
  const citaAtomica = await db.query(`select public.solicitar_cita_con_consentimiento(
      'local-a', 'dddddddd-0000-0000-0000-000000000001',
      now() + interval '20 days', 'Cliente Atómico', '600999888',
      null, 'web', null, null, '2026-12-05') as id`);
  const cid = citaAtomica.rows[0].id;
  const filaAtomica = (await db.query(`select count(*)::int as n from public.clientes_consentimiento
      where cliente_id = (select cliente_id from public.citas where id = $1) and tipo = 'datos'`, [cid])).rows[0];
  ok(!!cid && filaAtomica.n >= 1, 'La cita y el consentimiento se guardan juntos', JSON.stringify(filaAtomica));

  /* 4) Sesión del Escaparate emitida y validada */
  const sesion = (await db.query(`select public.escaparate_sesion() as s`)).rows[0].s;
  ok(/^[0-9a-f]{32}$/.test(sesion), 'El servidor emite una sesión de 32 hex', sesion);
  const evento = await db.query(`insert into public.escaparate_eventos (barberia_id, tipo, sesion)
      values ($1, 'visita', $2) returning sesion`, [A, sesion]);
  ok(evento.rows[0].sesion === sesion, 'La sesión emitida se acepta', evento.rows[0].sesion);
  const eventoFalso = await db.query(`insert into public.escaparate_eventos (barberia_id, tipo, sesion)
      values ($1, 'visita', 'sesion-inventada') returning sesion`, [A]);
  ok(eventoFalso.rows[0].sesion === '', 'Una sesión inventada se descarta', JSON.stringify(eventoFalso.rows[0]));


  /* 7) Autorreferencia: misma identidad -> revisar, no premio automatico */
  await db.query(`update public.barberias set nif = '12345678Z' where id = $1`, [A]);
  await db.query(`update public.barberias set nif = '12345678Z' where id = $1`, [B]);
  const rec = await db.query(`insert into public.entre_colegas_recomendaciones
      (recomendador_id, recomendado_id, recomendado_nombre, codigo, estado)
      values ($1, $2, 'Local B', 'ABCDEF', 'pendiente') returning revisar, revisar_motivo`, [A, B]);
  ok(rec.rows[0].revisar === true && rec.rows[0].revisar_motivo.includes('NIF'),
    'La autorreferencia por NIF se marca para revisión', JSON.stringify(rec.rows[0]));

  /* 5) Resumen de administración: solo admin */
  const sinAdmin = await lanza(() => db.query(`select public.admin_resumen() as r`));
  ok(sinAdmin && sinAdmin.includes('solo_admin'), 'El resumen exige administrador', sinAdmin || 'no lanzó');


  /* 6) citas_mes: solo el mes en curso y sin canceladas */
  const adm = 'ffffffff-0000-0000-0000-000000000009';
  await db.query(`insert into auth.users (id) values ($1) on conflict do nothing`, [adm]);
  await db.query(`insert into admins (user_id) values ($1) on conflict do nothing`, [adm]);
  await db.query(`select set_config('test.uid', $1, false)`, [adm]);
  const antes = (await db.query(`select public.admin_resumen() as r`)).rows[0].r.citas_mes;
  await db.query(`insert into public.citas (barberia_id, cliente_id, servicio_id, inicio, estado) values
    ($1, $2, 'dddddddd-0000-0000-0000-000000000001', date_trunc('month', now()) + interval '2 days', 'confirmada'),
    ($1, $2, 'dddddddd-0000-0000-0000-000000000001', date_trunc('month', now()) + interval '2 days', 'cancelada'),
    ($1, $2, 'dddddddd-0000-0000-0000-000000000001', date_trunc('month', now()) + interval '1 month' + interval '2 days', 'confirmada')`,
    [A, cA]);
  const despues = (await db.query(`select public.admin_resumen() as r`)).rows[0].r.citas_mes;
  ok(despues === antes + 1, 'citas_mes cuenta solo el mes en curso y no las canceladas', `${antes} -> ${despues}`);


  /* 3) Espera atomica: sin version no hay espera; con version, consentimiento */
  const sinConsent = await lanza(() => db.query(`select public.pedir_espera_con_consentimiento(
      'local-a', null, current_date, current_date + 7, 'Sin consentimiento', '600123123')`));
  ok(sinConsent && sinConsent.includes('consentimiento_requerido'),
    'La espera sin consentimiento se rechaza', sinConsent || 'no lanzó');
  const esperaAtomica = await db.query(`select public.pedir_espera_con_consentimiento(
      'local-a', null, current_date, current_date + 7, 'Con consentimiento', '600123124',
      'cualquiera', null, '2026-12-05') as r`);
  const eid = esperaAtomica.rows[0].r.espera_id;
  const filaEsperaAtomica = (await db.query(`select cons_avisos from public.lista_espera where id = $1`, [eid])).rows[0];
  const consEsperaAtomica = (await db.query(`select count(*)::int as n from public.clientes_consentimiento where tipo='avisos'`)).rows[0];
  ok(filaEsperaAtomica.cons_avisos === true && consEsperaAtomica.n >= 1,
    'La espera y su consentimiento se guardan juntos', JSON.stringify(filaEsperaAtomica));

  /* 3) El consentimiento suelto ya no es ejecutable por anon */
  const puedeAnon = (await db.query(`select has_function_privilege('anon',
      'public.registrar_consentimiento_espera(uuid,text)', 'EXECUTE') as p`)).rows[0].p;
  ok(puedeAnon === false, 'anon ya no puede firmar consentimientos sueltos', String(puedeAnon));

  /* 3) Ofertas WA: fail-closed sin telefono verificado */
  await db.query(`insert into public.wa_linea (barberia_id, estado, modo) values ($1, 'activa', 'real')
      on conflict (barberia_id) do update set estado = 'activa', modo = 'real'`, [A]);
  await db.query(`insert into public.lista_espera_oferta (barberia_id, espera_id, inicio, caduca)
      values ($1, $2, now() + interval '2 days', now() + interval '45 minutes')`, [A, eid]);
  const ofertas = (await db.query(`select public.wa_ofertas_reclamar(20) as r`)).rows[0].r;
  ok(Array.isArray(ofertas) && ofertas.length === 0,
    'No se reclama ninguna oferta para un telefono sin verificar', JSON.stringify(ofertas));


  /* 6) Permisos minimos (0062) */
  const acl = async (rol, firma) => (await db.query(
    `select has_function_privilege($1, $2, 'EXECUTE') as p`, [rol, firma])).rows[0].p;
  ok((await acl('anon', 'public.registrar_consentimiento(text,uuid,text,text,boolean)')) === false,
    'anon no puede firmar consentimientos sueltos');
  ok((await acl('anon', 'public.registrar_consentimiento_cita(uuid,text)')) === false,
    'anon no puede firmar el consentimiento de una cita suelto');
  ok((await acl('anon', 'public.admin_resumen()')) === false, 'anon no ejecuta admin_resumen');
  ok((await acl('authenticated', 'public.admin_resumen()')) === true,
    'authenticated sí ejecuta admin_resumen (con soy_admin en el cuerpo)');
  ok((await acl('anon', 'public.vincular_llavero(text,uuid)')) === false,
    'anon no ejecuta vincular_llavero');
  for (const fn of ['activar_local_al_confirmar()', 'auditar_barberia()', 'auditar_cambio()',
                    'marcar_autorreferencia()', 'validar_sesion_escaparate()']) {
    ok((await acl('anon', 'public.' + fn)) === false, `anon no ejecuta ${fn}`);
  }

  await db.close();
}

try { await main(); }
catch (e) { fallos++; console.log(`\n FALLO inesperado: ${e.message}`); }
finally {
  console.log(`\n${total - fallos}/${total} comprobaciones correctas`);
  process.exit(fallos === 0 ? 0 : 1);
}
