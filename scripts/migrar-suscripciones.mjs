/**
 * JULEX · pasa las suscripciones vivas a la cuota de 25 €/mes.
 *
 * Las que nacieron con el precio viejo (1 € por llavero, 15-40 €/mes)
 * siguen cobrando lo viejo hasta que se cambian una a una. Esto las
 * cambia: deja el ítem base a una unidad del precio nuevo, sin prorrateo
 * (el cambio entra en la factura siguiente) y sin tocar el complemento de
 * recepción.
 *
 *   STRIPE_SECRET_KEY=sk_... node scripts/migrar-suscripciones.mjs \
 *     --precio price_... [--recepcion price_...]          # enseña qué haría
 *
 *   ... --aplicar                                          # lo hace
 *
 * Usa la API por HTTP: el proyecto no lleva la librería de Stripe.
 */

const API = 'https://api.stripe.com/v1';
const CLAVE = process.env.STRIPE_SECRET_KEY ?? '';

const args = process.argv.slice(2);
const valor = (nombre) => {
  const i = args.indexOf(nombre);
  return i >= 0 ? args[i + 1] : undefined;
};
const PRECIO = valor('--precio');
const RECEPCION = valor('--recepcion');
const APLICAR = args.includes('--aplicar');

if (!CLAVE) {
  console.error('Falta STRIPE_SECRET_KEY en el entorno.');
  process.exit(1);
}
if (!PRECIO) {
  console.error('Falta --precio price_... (la cuota nueva de 25 €/mes).');
  process.exit(1);
}

/** Una llamada a Stripe, con el cuerpo como formulario. */
async function stripe(metodo, ruta, cuerpo) {
  const opciones = {
    method: metodo,
    headers: { Authorization: `Bearer ${CLAVE}` },
  };
  if (cuerpo) {
    opciones.headers['Content-Type'] = 'application/x-www-form-urlencoded';
    opciones.body = new URLSearchParams(cuerpo).toString();
  }
  const r = await fetch(`${API}${ruta}`, opciones);
  const json = await r.json();
  if (!r.ok) {
    const e = new Error(json?.error?.message ?? `Stripe ${r.status}`);
    e.status = r.status;
    throw e;
  }
  return json;
}

/** Todos los ítems de una suscripción, paginando. */
async function suscripciones() {
  const todas = [];
  let desde;
  for (;;) {
    const query = new URLSearchParams({ limit: '100' });
    if (desde) query.set('starting_after', desde);
    const pagina = await stripe('GET', `/subscriptions?${query}`);
    todas.push(...pagina.data);
    if (!pagina.has_more) return todas;
    desde = pagina.data[pagina.data.length - 1].id;
  }
}

/** El precio nuevo: 25 €/mes, en euros. */
async function comprobarPrecio() {
  const p = await stripe('GET', `/prices/${PRECIO}`);
  const importe = (p.unit_amount ?? 0) / 100;
  if (p.currency !== 'eur' || importe !== 25 || p.recurring?.interval !== 'month') {
    throw new Error(
      `El precio ${PRECIO} no es 25 €/mes en euros (es ${importe} ${p.currency}, ${p.recurring?.interval ?? 'pago único'}).`,
    );
  }
  return p;
}

/** Los ítems que hay que tocar: el base, no el complemento. */
function baseDe(sus) {
  const items = sus.items?.data ?? [];
  const esComplemento = (i) =>
    i.price?.id === RECEPCION ||
    (!RECEPCION && i.price?.recurring?.interval === 'month' && i.price?.unit_amount === 1000);
  const bases = items.filter((i) => !esComplemento(i));
  return bases.length === 1 ? { item: bases[0], ambiguo: false } : { item: null, ambiguo: true };
}

function euros(n) {
  return `${(n / 100).toFixed(2).replace('.', ',')} €`;
}

async function principal() {
  const precio = await comprobarPrecio();
  console.log(`Precio nuevo: ${euros(precio.unit_amount)}/${precio.recurring.interval}\n`);

  const todas = await suscripciones();
  const vivas = todas.filter((s) => ['active', 'trialing', 'past_due', 'unpaid'].includes(s.status));
  console.log(`${todas.length} suscripciones en Stripe, ${vivas.length} vivas.\n`);

  let cambios = 0;
  let saltadas = 0;
  const fallos = [];

  for (const sus of vivas) {
    const { item, ambiguo } = baseDe(sus);
    const etiqueta = sus.metadata?.barberia_id ?? sus.customer;
    if (ambiguo) {
      saltadas++;
      console.log(`  ?  ${sus.id} (${etiqueta}): no sé cuál es el ítem base; revísala a mano.`);
      continue;
    }
    const yaEsta =
      item.price?.id === PRECIO && item.quantity === 1;
    if (yaEsta) {
      console.log(`  ok ${sus.id} (${etiqueta}): ya está a 25 €/mes.`);
      continue;
    }

    const antes = `${euros((item.price?.unit_amount ?? 0) * (item.quantity ?? 1))}/mes x ${item.quantity}`;
    console.log(
      `  -> ${sus.id} (${etiqueta}): ${antes} pasa a ${euros(precio.unit_amount)}/mes x 1`,
    );
    if (!APLICAR) {
      cambios++;
      continue;
    }
    try {
      await stripe('POST', `/subscription_items/${item.id}`, {
        price: PRECIO,
        quantity: '1',
        proration_behavior: 'none',
      });
      cambios++;
    } catch (e) {
      fallos.push(`${sus.id}: ${e.message}`);
      console.log(`  !! ${sus.id}: ${e.message}`);
    }
  }

  console.log(
    `\n${APLICAR ? 'Cambiadas' : 'Cambiaría'}: ${cambios}. Saltadas: ${saltadas}. Fallos: ${fallos.length}.`,
  );
  if (!APLICAR && cambios > 0) {
    console.log('Nada tocado. Repite con --aplicar para hacerlo.');
  }
  if (fallos.length) {
    console.log('Fallos:\n  ' + fallos.join('\n  '));
    process.exit(1);
  }
}

principal().catch((e) => {
  console.error(`Error: ${e.message}`);
  process.exit(1);
});
