/**
 * Pruebas de extremo a extremo del Compañero, sobre el build demo.
 *
 *   npm run build:demo
 *   npm run preview:demo      (o deja el servidor en 4173)
 *   node tests/companero-e2e.mjs
 *
 * Comprueba lo que el usuario ve y toca: respuestas con datos reales,
 * botones que llevan a la pantalla correcta, filtros aplicados y una cita
 * que se crea solo después de confirmar.
 */
import { chromium } from 'playwright';

const BASE = process.env.BASE ?? 'http://127.0.0.1:4173';
let fallos = 0;
let total = 0;
function ok(condicion, titulo, detalle = '') {
  total++;
  if (!condicion) fallos++;
  console.log(`${condicion ? '  ok  ' : ' FALLO'} ${titulo}${detalle ? ` — ${detalle}` : ''}`);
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

async function visible(locador, ms = 6000) {
  try {
    await locador.first().waitFor({ state: 'visible', timeout: ms });
    return true;
  } catch {
    return false;
  }
}

async function abrir() {
  const boton = page.getByRole('button', { name: /Abrir el Compañero JULEX/ });
  await boton.click();
  await page.getByRole('region', { name: 'Compañero JULEX' }).waitFor({ state: 'visible' });
}

async function preguntar(texto) {
  const caja = page.getByRole('textbox', { name: 'Escribir al Compañero' });
  await caja.fill(texto);
  await caja.press('Enter');
  await page.waitForTimeout(250);
}

try {
  await page.goto(`${BASE}/barbero/login`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Entrar' }).click();
  await page.waitForURL(/\/barbero\/cola/);

  ok(await visible(page.getByRole('button', { name: /Abrir el Compañero JULEX/ })), 'El Compañero está en la pantalla de trabajo');
  await abrir();
  ok(await visible(page.getByRole('region', { name: 'Compañero JULEX' })), 'Se abre el panel del Compañero');
  ok(await visible(page.getByRole('textbox', { name: 'Escribir al Compañero' })), 'Tiene una caja para escribir');

  /* 1. Cifras reales y botón al panel. */
  await page.getByRole('button', { name: '¿Cómo va el negocio?' }).click();
  await page.waitForTimeout(300);
  ok(await visible(page.getByText(/Este mes llevas/)), 'Responde con las cifras del negocio');
  ok(await visible(page.getByRole('button', { name: 'Abrir el panel' })), 'Ofrece un botón real al panel');
  await page.getByRole('button', { name: 'Abrir el panel' }).click();
  await page.waitForURL(/\/barbero\/panel/);
  ok(page.url().includes('/barbero/panel'), 'El botón lleva al panel', page.url());

  /* 2. Clientes perdidos, con filtro aplicado. */
  await abrir();
  await preguntar('¿Qué clientes estoy perdiendo?');
  ok(await visible(page.getByText(/días sin venir/)), 'Lista clientes que llevan tiempo sin venir');
  ok(await visible(page.getByRole('button', { name: 'Ver clientes sin venir' })), 'Ofrece abrir el filtro');
  await page.getByRole('button', { name: 'Ver clientes sin venir' }).click();
  await page.waitForURL(/filtro=inactivos/);
  ok(page.url().includes('/barbero/clientes?filtro=inactivos'), 'El botón aplica el filtro en la URL', page.url());
  ok(await visible(page.getByText('Javier Ortega')), 'El filtro deja a los clientes inactivos');

  /* 3. Navegación a una sección concreta de ajustes. */
  await abrir();
  await preguntar('Llévame a cambiar los precios');
  await page.waitForTimeout(300);
  ok(await visible(page.getByRole('button', { name: 'Servicios y precios' })), 'Encuentra la pantalla de precios');
  await page.getByRole('button', { name: 'Servicios y precios' }).click();
  await page.waitForURL(/ajustes#servicios/);
  ok(page.url().includes('/barbero/ajustes#servicios'), 'Lleva a Servicios y precios', page.url());
  ok(await visible(page.getByText('Servicios', { exact: true })), 'La sección de servicios está en pantalla');

  /* 4. Crear una cita: propone y solo ejecuta al confirmar. */
  const antes = (await db()).citas.length;
  await abrir();
  await preguntar('Cita para Marco mañana a las 17:00');
  await page.waitForTimeout(350);
  ok(await visible(page.getByRole('button', { name: 'Confirmar cita' })), 'Propone la cita y pide confirmación');
  const despuesPropuesta = (await db()).citas.length;
  ok(despuesPropuesta === antes, 'Antes de confirmar no ha creado nada', `${antes} → ${despuesPropuesta}`);

  await page.getByRole('button', { name: 'Confirmar cita' }).click();
  await page.waitForTimeout(350);
  ok(await visible(page.getByText(/^Hecho:/)), 'Confirma y dice que está hecho');
  const despues = (await db()).citas;
  ok(despues.length === antes + 1, 'La cita existe una sola vez', `${antes} → ${despues.length}`);

  const nueva = despues.find((c) => c.clienteId === 'c_p0001' && new Date(c.inicio).getHours() === 17);
  ok(Boolean(nueva), 'La cita es de Marco a las 17:00');

  ok(await visible(page.getByRole('button', { name: 'Ver la agenda' })), 'Ofrece ver la agenda');
  await page.getByRole('button', { name: 'Ver la agenda' }).click();
  await page.waitForURL(/\/barbero\/agenda\?fecha=/);
  ok(page.url().includes('/barbero/agenda?fecha='), 'El botón lleva al día correcto', page.url());
  ok(await visible(page.getByText('Marco Ruiz').first()), 'La cita aparece en la agenda');

  /* 5. La tarjeta del cliente conserva su asistente y sus accesos. */
  await page.goto(`${BASE}/c/c4k9m2x7pq`, { waitUntil: 'networkidle' });
  ok(await visible(page.getByRole('region', { name: 'Asistente del local' })), 'La tarjeta del cliente mantiene su asistente');
  ok(await visible(page.getByRole('button', { name: 'Pedir cita' })), 'Y ofrece pedir cita desde el chat');

  /* 6. El mismo Compañero, con perfil de empleado. */
  const contexto2 = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page2 = await contexto2.newPage();
  await page2.goto(`${BASE}/barbero/login`, { waitUntil: 'networkidle' });
  await page2.getByRole('button', { name: 'Entrar' }).click();
  await page2.waitForURL(/\/barbero\/cola/);
  await page2.evaluate(() => {
    const db = JSON.parse(localStorage.getItem('julex.demo.v1') || '{}');
    db.barberos.push({ id: 'u_emp', barberiaId: db.barberias[0].id, nombre: 'Ana Gil', rol: 'barbero' });
    db.sesion = { barberoId: 'u_emp', barberiaId: db.barberias[0].id };
    localStorage.setItem('julex.demo.v1', JSON.stringify(db));
  });
  await page2.reload({ waitUntil: 'networkidle' });
  ok((await page2.getByRole('button', { name: 'Escaparate' }).count()) === 0, 'El empleado no ve la navegación del dueño');
  await page2.getByRole('button', { name: /Abrir el Compañero JULEX/ }).click();
  ok(await visible(page2.getByText(/equipo/)), 'El Compañero sabe que es un empleado');
  const caja2 = page2.getByRole('textbox', { name: 'Escribir al Compañero' });
  await caja2.fill('Llévame a cambiar los precios');
  await caja2.press('Enter');
  await page2.waitForTimeout(350);
  ok(await visible(page2.getByText(/lo configura el dueño/)), 'Al empleado le dice que los precios los lleva el dueño');
  ok((await page2.getByRole('button', { name: 'Servicios y precios' }).count()) === 0, 'Y no le ofrece un botón que no puede usar');
  await contexto2.close();

  ok(errores.length === 0, 'Sin errores de JavaScript', errores.slice(0, 2).join(' | '));
} finally {
  await browser.close();
}

console.log(`\n${total - fallos}/${total} comprobaciones correctas`);
if (fallos) process.exitCode = 1;
