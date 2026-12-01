// JULEX · Checkout del alta y la suscripción
//
// Cobra la primera mensualidad (25 €) con los 10 llaveros incluidos y guarda
// la tarjeta para la suscripción, que se crea en el webhook con 30 días de
// prueba: el primer mes ya está pagado aquí.
//
// Reglas de la auditoría:
//   · una sola sesión viva por local (idempotencia + estado en la base);
//   · si ya hay un pago recibido o una suscripción viva, no se vuelve a cobrar;
//   · el cliente de Stripe lleva NIF y dirección fiscal para la factura;
//   · el pedido de llaveros no se crea hasta que el webhook confirma el pago.

import Stripe from 'npm:stripe@16.12.0';
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

const LLAVEROS_INCLUIDOS = 10;

const stripe = new Stripe(Deno.env.get('STRIPE_SECRET_KEY')!, {
  apiVersion: '2024-11-20.acacia',
});

const admin = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
);

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function json(cuerpo: unknown, estado = 200) {
  return new Response(JSON.stringify(cuerpo), {
    status: estado,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  });
}

function direccionDe(local: Record<string, any>) {
  const linea = String(local.direccion_fiscal || local.direccion_envio || '').trim();
  const cp = String(local.cp_fiscal || local.cp_envio || '').trim();
  const ciudad = String(local.ciudad_fiscal || local.ciudad_envio || '').trim();
  if (!linea && !cp && !ciudad) return undefined;
  return {
    line1: linea || undefined,
    postal_code: cp || undefined,
    city: ciudad || undefined,
    country: 'ES',
  };
}

function nifDe(local: Record<string, any>) {
  const limpio = String(local.nif || '').replace(/[\s.-]/g, '').toUpperCase();
  if (!limpio) return null;
  return limpio.startsWith('ES') ? limpio : `ES${limpio}`;
}

/**
 * Crea o actualiza el cliente de Stripe con los datos fiscales.
 * Si el NIF no es válido, Stripe devuelve un error claro y no se cobra.
 */
async function clienteFiscal(
  existente: string | undefined,
  local: Record<string, any>,
  email: string | undefined,
  barberiaId: string,
): Promise<string> {
  const nif = nifDe(local);
  const nombre = String(local.razon_social || local.nombre || 'JULEX').trim();
  const direccion = direccionDe(local);

  if (!existente) {
    const params: Stripe.CustomerCreateParams = {
      name: nombre,
      email: local.correo_legal || email || undefined,
      address: direccion,
      metadata: { barberia_id: barberiaId },
    };
    if (nif) params.tax_id_data = [{ type: 'eu_vat', value: nif }];
    const creado = await stripe.customers.create(params);
    return creado.id;
  }

  await stripe.customers.update(existente, {
    name: nombre,
    email: local.correo_legal || email || undefined,
    address: direccion,
  });

  if (nif) {
    const actuales = await stripe.customers.listTaxIds(existente, { limit: 10 });
    if (!actuales.data.some((t) => t.value?.toUpperCase() === nif)) {
      await stripe.customers.createTaxId(existente, { type: 'eu_vat', value: nif });
    }
  }

  return existente;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });

  try {
    let cuerpo: { origen?: string } = {};
    try {
      cuerpo = await req.json();
    } catch {
      /* sin cuerpo */
    }
    const desdeAlta = cuerpo.origen === 'alta';

    const token = req.headers.get('Authorization')?.replace('Bearer ', '');
    if (!token) return json({ error: 'sin_sesion' }, 401);

    const comoUsuario = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_ANON_KEY')!,
      { global: { headers: { Authorization: `Bearer ${token}` } } },
    );
    const { data: { user } } = await comoUsuario.auth.getUser();
    if (!user) return json({ error: 'sin_sesion' }, 401);

    const { data: barbero } = await admin
      .from('barberos')
      .select('barberia_id, rol')
      .eq('id', user.id)
      .maybeSingle();
    if (!barbero) return json({ error: 'sin_local' }, 403);
    if (barbero.rol !== 'dueno') return json({ error: 'solo_dueno' }, 403);

    const barberiaId = barbero.barberia_id as string;

    const { data: local } = await admin
      .from('barberias')
      .select('nombre, razon_social, nif, correo_legal, tipo, direccion_envio, cp_envio, ciudad_envio, direccion_fiscal, cp_fiscal, ciudad_fiscal')
      .eq('id', barberiaId)
      .single();

    const { data: sus } = await admin
      .from('suscripciones')
      .select('stripe_customer_id, stripe_subscription_id, estado, pago_estado, pago_recibido_en, checkout_session_id')
      .eq('barberia_id', barberiaId)
      .maybeSingle();

    // 1. ¿Ya hay una suscripción viva? No se cobra otra vez.
    if (sus?.stripe_subscription_id && sus.estado !== 'cancelada') {
      return json({ error: 'suscripcion_activa', estado: sus.estado ?? 'activa' }, 409);
    }

    // 2. ¿Ya se recibió el pago y el webhook está trabajando?
    if (sus?.pago_recibido_en || sus?.pago_estado === 'procesando') {
      return json({ estado: 'procesando' });
    }

    // 3. ¿Hay una sesión abierta? Se reutiliza; si ya se completó, no se
    //    crea otra: el webhook la está procesando.
    if (sus?.checkout_session_id) {
      try {
        const previa = await stripe.checkout.sessions.retrieve(sus.checkout_session_id);
        if (previa.status === 'open' && previa.url) {
          return json({ url: previa.url, reutilizada: true });
        }
        if (previa.status === 'complete') {
          await admin
            .from('suscripciones')
            .update({ pago_estado: 'procesando' })
            .eq('barberia_id', barberiaId);
          return json({ estado: 'procesando' });
        }
      } catch {
        // Sesión borrada o caducada: se sigue y se crea una nueva.
      }
    }

    // 4. Si la suscripción anterior se canceló, se limpia para poder crear otra.
    if (sus?.estado === 'cancelada') {
      await admin
        .from('suscripciones')
        .update({
          stripe_subscription_id: null,
          estado: 'sin_activar',
          pago_estado: 'sin_pago',
          pago_recibido_en: null,
        })
        .eq('barberia_id', barberiaId);
    }

    // 5. Llaveros de más en el alta (el material se cobra una vez).
    let extras = 0;
    if (desdeAlta) {
      const { count } = await admin
        .from('llaveros')
        .select('id', { count: 'exact', head: true })
        .eq('barberia_id', barberiaId)
        .eq('lote', 'alta')
        .neq('estado', 'retirado');
      extras = Math.max(0, (count ?? 0) - LLAVEROS_INCLUIDOS);
    }

    // Sin NIF no se emite una factura válida: no se cobra.
    if (!nifDe(local ?? {})) {
      return json({ error: 'nif_requerido' }, 400);
    }

    const cliente = await clienteFiscal(
      sus?.stripe_customer_id as string | undefined,
      local ?? {},
      user.email ?? undefined,
      barberiaId,
    );

    const origen = Deno.env.get('SITIO_URL') ?? req.headers.get('origin') ?? 'https://julex.app';

    const sesion = await stripe.checkout.sessions.create({
      mode: 'payment',
      customer: cliente,
      line_items: [
        {
          price: Deno.env.get('STRIPE_PRICE_ALTA')!,
          quantity: 1,
          tax_rates: [Deno.env.get('STRIPE_TAX_IVA')!],
        },
        ...(extras > 0
          ? [
              {
                price: Deno.env.get('STRIPE_PRICE_LLAVERO')!,
                quantity: extras,
                tax_rates: [Deno.env.get('STRIPE_TAX_IVA')!],
              },
            ]
          : []),
      ],
      payment_intent_data: {
        setup_future_usage: 'off_session',
        metadata: { barberia_id: barberiaId },
      },
      invoice_creation: {
        enabled: true,
        invoice_data: {
          description: `Primera mensualidad JULEX con ${LLAVEROS_INCLUIDOS} llaveros incluidos`,
          metadata: { barberia_id: barberiaId },
        },
      },
      metadata: {
        barberia_id: barberiaId,
        tipo: 'alta',
        cantidad: String(LLAVEROS_INCLUIDOS + extras),
        extras: String(extras),
      },
      success_url: `${origen}/barbero/ajustes?pago=ok&sesion={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origen}/barbero/ajustes?pago=cancelado`,
    }, {
      // Dos clics seguidos no crean dos sesiones. Si hay reintento, la
      // comprobación de la sesión anterior es la que manda.
      idempotencyKey: sus?.checkout_session_id
        ? `alta_${barberiaId}_retry_${Date.now()}`
        : `alta_${barberiaId}_inicial`,
    });

    await admin.from('suscripciones').upsert({
      barberia_id: barberiaId,
      stripe_customer_id: cliente,
      checkout_session_id: sesion.id,
      pago_estado: 'procesando',
      estado: 'sin_activar',
      cantidad: 1,
    }, { onConflict: 'barberia_id' });

    return json({ url: sesion.url });
  } catch (e) {
    const mensaje = String((e as Error)?.message ?? e);
    try {
      await admin.from('errores').insert({
        origen: 'stripe-checkout',
        mensaje: mensaje.slice(0, 500),
        contexto: { ruta: 'stripe-checkout' },
      });
    } catch {
      /* la tabla puede no existir todavía */
    }
    // Un NIF inválido no debe cobrar con una factura rota.
    if (/tax id|tax_id|vat/i.test(mensaje)) {
      return json({ error: 'nif_invalido', detalle: mensaje }, 400);
    }
    return json({ error: mensaje }, 400);
  }
});
