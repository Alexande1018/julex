/**
 * Pruebas de humo de JULEX contra el build de producción.
 *
 *   npm run build
 *   npm run preview          (en otra terminal, o deja que el script arranque)
 *   npm run test:e2e
 *
 * Usa el Chrome del sistema (`channel: 'chrome'`), así que no descarga nada.
 * Cada ejecución arranca un navegador limpio: sin sesión y sin datos previos.
 */
import { chromium } from 'playwright';

const BASE = process.env.BASE ?? 'http://127.0.0.1:4173';

const resultados = [];
let fallos = 0;

function ok(condicion, titulo, detalle = '') {
  resultados.push({ ok: Boolean(condicion), titulo, detalle });
  if (!condicion) fallos++;
  const marca = condicion ? '  ok  ' : ' FALLO';
  console.log(`${marca} ${titulo}${detalle ? ` — ${detalle}` : ''}`);
}

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const contexto = await browser.newContext({ viewport: { width: 390, height: 844 } });
const page = await contexto.newPage();

const errores = [];
page.on('pageerror', (e) => errores.push(`pageerror: ${e.message}`));
page.on('console', (m) => {
  if (m.type() === 'error') errores.push(`console: ${m.text()}`);
});

const db = () => page.evaluate(() => JSON.parse(localStorage.getItem('julex.demo.v1') || '{}'));

/** Espera a que un elemento sea visible de verdad (isVisible no espera). */
async function visible(locador, ms = 6000) {
  try {
    await locador.first().waitFor({ state: 'visible', timeout: ms });
    return true;
  } catch {
    return false;
  }
}

/** Espera a que el estado cumpla una condición, en vez de dormir a ciegas. */
async function esperarEstado(condicion, ms = 4000) {
  const inicio = Date.now();
  while (Date.now() - inicio < ms) {
    if (condicion(await db())) return true;
    await page.waitForTimeout(80);
  }
  return false;
}

try {
  /* 1. Portada */
  await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  ok((await page.title()).includes('JULEX'), 'La portada carga con su título');
  ok(await visible(page.getByRole('heading', { level: 1 })), 'Hay un titular visible');

  /* 1b. La portada despliega las tres puertas */
  await page.getByText('Entrar', { exact: true }).click();
  ok(await visible(page.getByRole('link', { name: /soy negocio/i })), 'La portada despliega «Soy negocio»');
  ok(await visible(page.getByRole('link', { name: /^admin/i })), 'Y «Admin»');
  ok(
    (await page.getByRole('link', { name: /soy cliente/i }).count()) === 0,
    'Y no hay puerta de cliente: su tarjeta llega por el llavero o el enlace',
  );
  ok(
    (await page.locator('img[src="/img/portada.webp"]').count()) === 1 &&
      (await page.locator('img[src="/img/manos.webp"]').count()) === 1,
    'La portada carga sus imágenes propias',
  );

  /* 1c. Textos legales */
  await page.goto(`${BASE}/legal`, { waitUntil: 'networkidle' });
  ok(await visible(page.getByText('Aviso legal')), 'La página legal lista los documentos');
  await page.goto(`${BASE}/aviso-legal`, { waitUntil: 'networkidle' });
  ok(await visible(page.getByText('18508170R')), 'El aviso legal identifica al titular');
  await page.goto(`${BASE}/local/barberia-pablo/privacidad`, { waitUntil: 'networkidle' });
  ok(
    await visible(page.getByRole('heading', { name: /Cómo trata Barbería Pablo tus datos/i })),
    'Cada local tiene su página de privacidad',
  );

  /* 2. Ruta protegida y acceso */
  await page.goto(`${BASE}/barbero/cola`, { waitUntil: 'networkidle' });
  ok(page.url().includes('/barbero/login'), 'Sin sesión, la cola redirige al acceso');
  await page.getByRole('button', { name: /entrar/i }).first().click();
  await page.waitForURL('**/barbero/cola');
  ok(page.url().includes('/barbero/cola'), 'Tras entrar se vuelve a la cola');
  ok(await visible(page.getByText('La cola')), 'La cola se pinta');

  /* 2b. El tipo de negocio cambia el vocabulario, no los datos */
  await page.goto(`${BASE}/barbero/ajustes`, { waitUntil: 'networkidle' });
  const selectorTipo = page.locator('select').filter({ hasText: 'Salón de uñas' }).first();
  await selectorTipo.selectOption('unas');
  ok(
    await visible(page.getByRole('button', { name: 'Citas', exact: true }).first()),
    'Con «salón de uñas» la pestaña pasa a Citas',
  );
  await page.goto(`${BASE}/barbero/cola`, { waitUntil: 'networkidle' });
  ok(await visible(page.getByRole('heading', { name: 'Citas' })), 'Y la pantalla se llama Citas');
  await page.goto(`${BASE}/barbero/ajustes`, { waitUntil: 'networkidle' });
  await page.locator('select').filter({ hasText: 'Salón de uñas' }).first().selectOption('barberia');
  await page.goto(`${BASE}/barbero/cola`, { waitUntil: 'networkidle' });
  ok(await visible(page.getByText('La cola')), 'Y vuelve a ser una barbería');

  /* 2c. El QR ya no está en el panel del local: solo lo ve el administrador */
  await page.goto(`${BASE}/barbero/ajustes`, { waitUntil: 'networkidle' });
  ok(
    (await page.getByText('QR de reservas').count()) === 0,
    'El panel del local ya no ofrece el QR de reservas',
  );
  ok(
    (await page.getByText('Administración').count()) === 0,
    'Ni la sección de administración',
  );

  /* 2d. El horario se edita desde Ajustes y se queda guardado */
  await page.goto(`${BASE}/barbero/ajustes`, { waitUntil: 'networkidle' });
  ok(
    await visible(page.getByRole('button', { name: 'Guardar horario' })),
    'Ajustes ofrece el horario del local',
  );
  const cerrarDomingo = page.getByRole('button', { name: 'Cerrar domingo' });
  ok((await cerrarDomingo.count()) === 1, 'El domingo empieza abierto');
  await cerrarDomingo.click();
  ok(await visible(page.getByText('sin guardar')), 'Al tocarlo avisa de que no está guardado');
  await page.getByRole('button', { name: 'Guardar horario' }).click();
  const cerrado = await esperarEstado(
    (d) => Array.isArray(d.horarios) && d.horarios.length === 6 && d.horarios.every((h) => h.dia !== 0),
  );
  ok(cerrado, 'Guardar horario cierra el domingo en el almacén');
  await page.reload({ waitUntil: 'networkidle' });
  ok(
    await visible(page.getByRole('button', { name: 'Abrir domingo' })),
    'El horario sigue cerrado al recargar',
  );
  await page.goto(`${BASE}/barbero/cola`, { waitUntil: 'networkidle' });

  /* 3. Cerrar un servicio */
  const antes = (await db()).visitas.length;
  const terminar = page.getByRole('button', { name: /^Terminar$/i });
  if (await terminar.count()) {
    await terminar.first().click();
    const subio = await esperarEstado((d) => d.visitas.length === antes + 1);
    const despues = (await db()).visitas.length;
    ok(subio, 'Terminar registra la visita', `${antes} → ${despues}`);
    ok((await db()).cola.every((q) => q.estado !== 'sillon'), 'El sillón queda libre');
  } else {
    ok(false, 'Terminar: no hay nadie en el sillón para probar');
  }

  /* 4. Alta rápida */
  await page.goto(`${BASE}/barbero/alta`, { waitUntil: 'networkidle' });
  await page.locator('input[placeholder="Pablo Martínez"]').fill('Prueba Automática');
  await page
    .locator('textarea[placeholder^="Degradado bajo"]')
    .fill('Degradado medio, laterales a 1. Prueba automática de la suite.');
  await page.getByRole('checkbox', { name: /He entregado al cliente la información de privacidad/i }).check();
  await page.getByRole('button', { name: /crear cliente/i }).click();
  const creadoOk = await esperarEstado((d) => (d.clientes ?? []).some((c) => c.nombre === 'Prueba Automática'));
  ok(creadoOk && (await visible(page.getByText('ya está en la barbería'))), 'El alta confirma la creación');
  const creado = (await db()).clientes.find((c) => c.nombre === 'Prueba Automática');
  ok(!!creado && /^P-\d{4}$/.test(creado.codigo), 'El cliente recibe código', creado?.codigo);
  ok(/^[a-z0-9]{8,}$/.test(creado?.tokenPublico ?? ''), 'Y un token público aleatorio');

  /* 5. Tarjeta del cliente por token */
  const pablo = (await db()).clientes.find((c) => c.codigo === 'P-0004');
  await page.goto(`${BASE}/c/${pablo.tokenPublico}`, { waitUntil: 'networkidle' });
  ok(await visible(page.getByText('Hola, Pablo.')), 'La tarjeta saluda al cliente');
  ok(await visible(page.getByText('P-0004')), 'Enseña su código interno');

  /* 5a. El asistente del llavero, simulado en la demo */
  ok(await visible(page.getByText(/asistente virtual/i)), 'La tarjeta trae el asistente');
  await page.getByRole('button', { name: 'Pedir cita', exact: true }).click();
  ok(await visible(page.getByText(/En la demo/i)), 'El asistente responde al pedir cita');
  await page.getByRole('button', { name: 'Cerrar el asistente' }).click();
  ok(!(await visible(page.getByText(/asistente virtual/i), 1200)), 'El asistente se puede cerrar');

  /* 5b. El cliente edita sus datos desde la tarjeta */
  await page.getByRole('button', { name: /mis datos/i }).click();
  await page.locator('input[inputmode="tel"]').first().fill('699111222');
  await page.getByRole('button', { name: /guardar cambios/i }).click();
  const editado = await esperarEstado(
    (d) => (d.clientes ?? []).find((c) => c.codigo === 'P-0004')?.telefono === '699111222',
  );
  ok(editado, 'El cliente edita su teléfono');

  /* 5c. Y cancela su cita */
  const antesCancelar = (await db()).citas.filter((c) => c.estado === 'cancelada').length;
  await page.getByRole('button', { name: /cancelar esta cita/i }).click();
  await page.getByRole('button', { name: /sí, cancelar/i }).click();
  const cancelada = await esperarEstado(
    (d) => (d.citas ?? []).filter((c) => c.estado === 'cancelada').length === antesCancelar + 1,
  );
  ok(cancelada, 'El cliente cancela su cita');

  /* 5d. El cliente protege su tarjeta con un PIN */
  await page.getByRole('button', { name: /mis datos/i }).click();
  await page.getByRole('button', { name: /poner un pin/i }).click();
  const hojaPin = page.getByRole('dialog', { name: 'Poner un PIN' });
  ok(await visible(hojaPin), 'La tarjeta ofrece poner un PIN');
  const camposPin = hojaPin.locator('input');
  await camposPin.nth(0).fill('4821');
  await camposPin.nth(1).fill('4821');
  await hojaPin.getByRole('button', { name: /guardar pin/i }).click();
  const guardado = await esperarEstado((d) => d.clientes.find((c) => c.codigo === 'P-0004')?.pin === '4821');
  ok(guardado, 'El PIN queda guardado en la tarjeta');

  /* Sin el PIN en la pestaña, la tarjeta se cierra */
  await page.evaluate(() => sessionStorage.clear());
  await page.reload({ waitUntil: 'networkidle' });
  ok(await visible(page.getByText('Tarjeta protegida')), 'Con PIN, la tarjeta pide el PIN');

  const campoCandado = page.getByLabel('PIN de la tarjeta');
  await campoCandado.fill('0000');
  await page.getByRole('button', { name: /abrir tarjeta/i }).click();
  ok(await visible(page.getByText('Ese PIN no es.')), 'Un PIN equivocado no abre la tarjeta');
  ok(!(await visible(page.getByText('Hola, Pablo.'), 1200)), 'Y no se cuela ningún dato del cliente');

  await campoCandado.fill('4821');
  await page.getByRole('button', { name: /abrir tarjeta/i }).click();
  ok(await visible(page.getByText('Hola, Pablo.')), 'El PIN correcto abre la tarjeta');

  /* Y se puede quitar para dejarla como estaba */
  await page.getByRole('button', { name: /mis datos/i }).click();
  await page.getByRole('button', { name: /quitar el pin/i }).click();
  const sinPin = await esperarEstado((d) => !d.clientes.find((c) => c.codigo === 'P-0004')?.pin);
  ok(sinPin, 'El cliente puede quitar el PIN');
  await page.getByRole('button', { name: /cerrar/i }).first().click().catch(() => undefined);
  await page.evaluate(() => sessionStorage.clear());
  await page.reload({ waitUntil: 'networkidle' });
  ok(await visible(page.getByText('Hola, Pablo.')), 'Sin PIN vuelve a abrirse con el enlace');

  /* 6. El código enumerable ya no abre la tarjeta */
  await page.goto(`${BASE}/c/P-0004`, { waitUntil: 'networkidle' });
  ok(
    await visible(page.getByText('Esta tarjeta no existe')),
    'El código interno no sirve como enlace público',
  );

  /* 7. Reserva */
  await page.goto(`${BASE}/c/${pablo.tokenPublico}/cita`, { waitUntil: 'networkidle' });
  const hueco = page.getByRole('button', { name: /^\d{2}:\d{2}$/ }).first();
  ok((await hueco.count()) > 0, 'Hay huecos disponibles');
  await hueco.click();
  const citasAntes = (await db()).citas.length;
  await page.getByRole('button', { name: /reservar cita/i }).click();
  const reservada = await esperarEstado((d) => (d.citas ?? []).length === citasAntes + 1);
  ok(reservada && (await visible(page.getByText('Cita confirmada.'))), 'La reserva se confirma');
  ok(await visible(page.getByText('DÓNDE')), 'El resumen enseña dónde es');

  /* 7b. Reserva de un cliente nuevo, por el enlace del local */
  await page.goto(`${BASE}/cita/barberia-pablo`, { waitUntil: 'networkidle' });
  ok(await visible(page.getByText('Barbería Pablo')), 'La reserva pública por slug carga');
  ok(
    (await page.getByRole('button', { name: /^\d{2}:\d{2}$/ }).count()) > 0,
    'Y ofrece huecos sin conocer al cliente',
  );

  /* 7c. Editar una cita desde la agenda */
  await page.goto(`${BASE}/barbero/agenda`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Día siguiente' }).click();
  const editables = page.getByRole('button', { name: 'Editar' });
  ok((await editables.count()) > 0, 'La agenda ofrece editar una cita');

  const manana = new Date();
  manana.setDate(manana.getDate() + 1);
  const abiertasManana = (await db()).citas
    .filter(
      (c) =>
        (c.estado === 'pendiente' || c.estado === 'confirmada') &&
        new Date(c.inicio).toDateString() === manana.toDateString(),
    )
    .sort((a, b) => new Date(a.inicio).getTime() - new Date(b.inicio).getTime());
  const primerObjetivo = abiertasManana[0];
  await editables.first().click();
  const hojaEditar = page.getByRole('dialog', { name: 'Editar cita' });
  ok(await visible(hojaEditar), 'Se abre la hoja de edición');
  ok(
    (await hojaEditar.getByRole('combobox', { name: 'Servicio*' }).count()) === 1 &&
      (await hojaEditar.getByRole('combobox', { name: 'Puesto' }).count()) === 1,
    'La hoja deja cambiar servicio y puesto',
  );
  await hojaEditar.locator('input[type="time"]').fill('13:15');
  await hojaEditar.getByRole('button', { name: 'Guardar cambios' }).click();
  const movida = await esperarEstado((d) => {
    const c = (d.citas ?? []).find((x) => x.id === primerObjetivo.id);
    if (!c) return false;
    const f = new Date(c.inicio);
    return f.getHours() === 13 && f.getMinutes() === 15;
  });
  ok(movida, 'La cita cambia de hora sin salir de la agenda');

  /* 7d. Serie recurrente: misma hora cada dos semanas */
  await page.getByRole('button', { name: 'Nueva cita' }).click();
  const hojaNueva = page.getByRole('dialog', { name: 'Nueva cita' });
  await hojaNueva.getByRole('combobox', { name: 'Cliente*' }).selectOption({ label: 'Pablo Martínez' });
  await hojaNueva.getByRole('combobox', { name: 'Servicio*' }).selectOption({ label: 'Corte' });
  await hojaNueva.locator('input[type="time"]').fill('15:00');
  await hojaNueva.getByRole('combobox', { name: 'Repetir' }).selectOption({ label: 'Cada 2 semanas' });
  await hojaNueva.getByRole('combobox', { name: 'Cuántas citas en total' }).selectOption('3');
  await hojaNueva.getByRole('button', { name: 'Crear serie' }).click();
  const serieCreada = await esperarEstado((d) => (d.citas ?? []).filter((c) => c.serieId).length === 3);
  const deLaSerie = (await db()).citas.filter((c) => c.serieId);
  const mismaSerie =
    new Set(deLaSerie.map((c) => c.serieId)).size === 1 &&
    deLaSerie.every((c) => c.serieCadaSemanas === 2) &&
    new Set(deLaSerie.map((c) => c.sillaId)).size === 1;
  const dias = deLaSerie
    .map((c) => new Date(c.inicio).getTime())
    .sort((a, b) => a - b)
    .map((t, i, a) => (i === 0 ? 0 : (t - a[i - 1]) / 86_400_000));
  ok(
    serieCreada && mismaSerie && dias.join(',') === '0,14,14',
    'La serie guarda cada dos semanas, mismo puesto y profesional',
    dias.join(','),
  );

  /* Cancelar la serie entera desde la edición de una de sus citas */
  await page.locator("li:has-text('cada 2 sem')").first().getByRole('button', { name: 'Editar' }).click();
  await page.getByRole('button', { name: 'Cancelar toda la serie' }).click();
  const dialogoSerie = page.getByRole('dialog', { name: 'Cancelar la serie' });
  await dialogoSerie.getByRole('button', { name: 'Cancelar la serie' }).click();
  const serieCancelada = await esperarEstado(
    (d) => (d.citas ?? []).filter((c) => c.serieId).every((c) => c.estado === 'cancelada'),
  );
  ok(serieCancelada, 'Cancelar la serie cierra todas sus citas');

  /* 7e. «Avísame si queda un hueco» en la reserva pública */
  await page.evaluate(() => {
    const d = JSON.parse(localStorage.getItem('julex.demo.v1'));
    localStorage.setItem('e2e.horarios', JSON.stringify(d.horarios));
    d.horarios = [];
    localStorage.setItem('julex.demo.v1', JSON.stringify(d));
  });
  await page.goto(`${BASE}/cita/barberia-pablo`, { waitUntil: 'networkidle' });
  ok(await visible(page.getByText('No quedan huecos para este servicio ese día.')), 'Sin huecos, la reserva no se queda muerta');
  await page.getByRole('button', { name: 'Avísame si queda un hueco' }).click();
  await page.getByPlaceholder('Nombre y apellidos').fill('Espera E2E');
  await page.getByPlaceholder('Teléfono').fill('677888999');
  await page.getByRole('combobox', { name: 'Franja' }).selectOption('tarde');
  await page.getByRole('button', { name: 'Apuntarme a la lista' }).click();
  ok(await visible(page.getByText(/Estás en la lista/)), 'El cliente queda apuntado a la lista de espera');
  const espera = (await db()).esperas?.find((e) => e.nombre === 'Espera E2E');
  ok(!!espera && espera.estado === 'esperando' && espera.preferencia === 'tarde', 'La espera guarda franja y teléfono');

  await page.evaluate(() => {
    const d = JSON.parse(localStorage.getItem('julex.demo.v1'));
    d.horarios = JSON.parse(localStorage.getItem('e2e.horarios'));
    localStorage.removeItem('e2e.horarios');
    localStorage.setItem('julex.demo.v1', JSON.stringify(d));
  });

  /* El profesional la ve en la agenda y le da cita desde ahí */
  await page.goto(`${BASE}/barbero/agenda`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Día siguiente' }).click();
  ok(await visible(page.getByText('Lista de espera')), 'La agenda enseña la lista de espera del día');
  ok(await visible(page.getByText('Espera E2E')), 'Con el nombre del cliente');
  await page.getByRole('button', { name: 'Dar cita' }).click();
  const hojaDar = page.getByRole('dialog', { name: 'Dar cita' });
  ok(await visible(hojaDar), 'Se abre «Dar cita» con los datos de la espera');
  await page.waitForFunction(
    () => {
      const sels = Array.from(document.querySelectorAll('[role="dialog"] select'));
      return sels.some((s) => Array.from(s.options).some((o) => /^\d{2}:\d{2}$/.test(o.value)));
    },
    null,
    { timeout: 6000 },
  );
  const citasAntesEspera = (await db()).citas.length;
  await hojaDar.getByRole('button', { name: 'Crear cita' }).click();
  const convertida = await esperarEstado(
    (d) =>
      (d.citas ?? []).length === citasAntesEspera + 1 &&
      (d.esperas ?? []).every((e) => e.id !== espera?.id || e.estado === 'resuelto'),
  );
  ok(convertida, 'La espera se convierte en cita y sale de la lista');

  /* 7f. Entre colegas: tarjeta, panel, enlace y solicitud */
  await page.goto(`${BASE}/barbero/panel`, { waitUntil: 'networkidle' });
  ok(await visible(page.getByText('JULEX Entre Colegas')), 'El panel enseña la tarjeta Entre Colegas');
  ok(await visible(page.getByText(/Tienes 10 llaveros esperando/)), 'La tarjeta muestra los llaveros ganados');
  await page.getByRole('link', { name: /Solicitar mis llaveros/ }).click();
  await page.waitForURL('**/barbero/entre-colegas?solicitar=1');
  ok(await visible(page.getByRole('heading', { name: /Los buenos negocios se recomiendan/ })), 'La sección Entre Colegas abre');
  ok(await visible(page.getByText(/\?ref=JX8K42/)), 'El enlace personal lleva el código');
  ok(await visible(page.getByRole('button', { name: 'WhatsApp' })), 'Se puede compartir por WhatsApp');
  ok(await visible(page.getByRole('button', { name: /Copiar enlace/ })), 'Y copiar el enlace');
  await page.getByRole('button', { name: /Solicitar 10 llaveros/ }).click();
  ok(await visible(page.getByText(/Pedido creado: 10 llaveros/)), 'La solicitud de recompensa se registra');
  ok(await visible(page.getByText('Tus pedidos de recompensa')), 'El pedido aparece en la sección');

  /* 7g. El código viaja del enlace al alta */
  await page.goto(`${BASE}/?ref=JX8K42`, { waitUntil: 'networkidle' });
  await page.goto(`${BASE}/alta`, { waitUntil: 'networkidle' });
  ok(
    (await page.locator('input[placeholder="JX8K42"]').first().inputValue()) === 'JX8K42',
    'El código de la invitación llega al alta',
  );

  /* 7h. La administración tiene su sección */
  await page.goto(`${BASE}/admin`, { waitUntil: 'networkidle' });
  ok(await visible(page.getByText('Recomendaciones y llaveros')), 'El administrador ve Entre colegas');
  ok(await visible(page.getByText('Configuración')), 'Y puede configurar el programa');

  /* 8. PWA */
  const pwa = await page.evaluate(async () => {
    const registros = await navigator.serviceWorker.getRegistrations();
    const manifest = await fetch('/manifest.webmanifest').then((r) => (r.ok ? r.json() : null));
    return { registros: registros.length, manifest: manifest?.display ?? null, iconos: manifest?.icons?.length ?? 0 };
  });
  ok(pwa.registros > 0, 'El service worker está registrado');
  ok(pwa.manifest === 'standalone', 'El manifest es instalable', pwa.manifest ?? '' );
  ok(pwa.iconos >= 2, 'El manifest trae iconos', `${pwa.iconos} iconos`);

  /* 8b. Salir desde la ventana del local: pide permiso, cierra sesión y vuelve al inicio */
  await page.goto(`${BASE}/barbero/cola`, { waitUntil: 'networkidle' });
  const salirMovil = page.getByRole('button', { name: 'Salir' }).filter({ visible: true });
  await salirMovil.first().click();
  const hojaSalir = page.getByRole('dialog', { name: '¿Salir?' });
  ok(await visible(hojaSalir), 'Salir pide confirmación antes de cerrar');
  await hojaSalir.getByRole('button', { name: 'Salir' }).click();
  const volvioAlInicio = await page
    .waitForFunction(() => location.pathname === '/', null, { timeout: 6000 })
    .then(() => true)
    .catch(() => false);
  ok(volvioAlInicio, 'Salir vuelve al inicio');
  ok(await esperarEstado((d) => !d.sesion), 'Salir cierra la sesión del local');

  await page.goto(`${BASE}/barbero/cola`, { waitUntil: 'networkidle' });
  ok(page.url().includes('/barbero/login'), 'Después de salir, la cola vuelve a pedir acceso');

  /* 8c. La tarjeta del cliente sale sin desconectar el navegador del barbero */
  await page.getByRole('button', { name: /entrar/i }).first().click();
  await page.waitForURL('**/barbero/cola');
  await page.goto(`${BASE}/c/${pablo.tokenPublico}`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Cerrar', exact: true }).filter({ visible: true }).first().click();
  const salioDeLaTarjeta = await page
    .waitForFunction(() => location.pathname === '/', null, { timeout: 6000 })
    .then(() => true)
    .catch(() => false);
  ok(salioDeLaTarjeta && Boolean((await db()).sesion), 'La tarjeta sale sin cerrar la sesión');

  /* 8d. El mismo llavero, en el móvil del cliente sin sesión, abre su tarjeta */
  await page.evaluate(() => {
    const d = JSON.parse(localStorage.getItem('julex.demo.v1'));
    d.sesion = null;
    localStorage.setItem('julex.demo.v1', JSON.stringify(d));
  });
  const tagToken = (await db()).llaveros.find((l) => l.clienteId === pablo.id)?.token;
  await page.goto(`${BASE}/nfc/${tagToken}`, { waitUntil: 'networkidle' });
  ok(
    page.url().includes(`/c/${pablo.tokenPublico}`),
    'El llavero abre la tarjeta del cliente sin sesión',
    page.url().replace(BASE, ''),
  );
  ok(await visible(page.getByText('Hola, Pablo.')), 'Y el cliente ve su tarjeta al tocarlo');

  /* 9. Consola limpia */
  ok(errores.length === 0, 'Sin errores en consola', errores.slice(0, 3).join(' | '));
} catch (e) {
  fallos++;
  console.log(`\n FALLO inesperado: ${e.message}`);
} finally {
  await browser.close();
}

const total = resultados.length;
console.log(`\n${total - fallos}/${total} comprobaciones correctas`);
process.exit(fallos === 0 ? 0 : 1);
