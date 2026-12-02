// JULEX · Webhook de Stripe
//
// Es la única pieza que habla con la base como servicio. Recibe los avisos,
// verifica la firma y deja el estado en `suscripciones` y `barberias`:
//
//   checkout.session.completed  → marca el pago, crea la suscripción y el pedido
//   customer.subscription.*     → estado, cantidad y fin de periodo
//   invoice.paid / failed       → al día o impagada (y la escalera del local)
//
// Reglas de la auditoría:
//   · el pago se marca antes de crear la suscripción: si algo falla, el
//     local queda "pago recibido" y no se le ofrece pagar otra vez;
//   · el pedido de llaveros nace aquí, nunca en el alta;
//   · cada error queda en la tabla `errores` para poder verlo en el panel.

import Stripe from 'npm:stripe@16.12.0';
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

const stripe = new Stripe(Deno.env.get('STRIPE_SECRET_KEY')!, {
  apiVersion: '2024-11-20.acacia',
});

const admin = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
);

function fecha(ts: number | null | undefined): string | null {
  return ts ? new Date(ts * 1000).toISOString() : null;
}

async function registrarError(origen: string, mensaje: string, contexto: Record<string, unknown> = {}) {
  try {
    await admin.from('errores').insert({
      origen,
      mensaje: mensaje.slice(0, 500),
      contexto,
    });
  } catch {
    // La tabla puede no existir en una instalación antigua.
  }
}

/** Deja el estado del local en función de la suscripción. */
async function estadoLocal(barberiaId: string, estado: string) {
  const map: Record<string, string> = {
    active: 'al_dia',
    trialing: 'al_dia',
    past_due: 'pendiente',
    paused: 'pendiente',
    unpaid: 'lectura',
    canceled: 'suspendido',
    incomplete_expired: 'suspendido',
  };
  const cobro = map[estado] ?? 'pendiente';
  const activo = cobro !== 'suspendido';

  await admin
    .from('barberias')
    .update({ estado_cobro: cobro, activo })
    .eq('id', barberiaId);
}

/** El precio del complemento: del entorno o de los ajustes guardados. */
async function precioRecepcion(): Promise<string> {
  const delEntorno = Deno.env.get('STRIPE_PRICE_RECEPCION');
  if (delEntorno) return delEntorno;
  const { data } = await admin
    .from('config_secreta')
    .select('valor')
    .eq('clave', 'stripe_price_recepcion')
    .maybeSingle();
  return data?.valor ?? '';
}

/** El precio de Escaparate, igual que el de recepción. */
async function precioEscaparate(): Promise<string> {
  const delEntorno = Deno.env.get('STRIPE_PRICE_ESCAPARATE');
  if (delEntorno) return delEntorno;
  const { data } = await admin
    .from('config_secreta')
    .select('valor')
    .eq('clave', 'stripe_price_escaparate')
    .maybeSingle();
  return data?.valor ?? '';
}

async function marcarPago(barberiaId: string, sesionId: string | null, estado: string) {
  await admin
    .from('suscripciones')
    .upsert({
      barberia_id: barberiaId,
      checkout_session_id: sesionId,
      pago_estado: estado,
      pago_recibido_en: estado === 'pagado' ? new Date().toISOString() : null,
    }, { onConflict: 'barberia_id' });
}

/**
 * El pedido físico nace solo cuando el pago está confirmado.
 * Es idempotente: un reintento de Stripe no duplica el pedido.
 */
async function asegurarPedido(barberiaId: string) {
  const { data: pedido } = await admin
    .from('pedidos_llavero')
    .select('id')
    .eq('barberia_id', barberiaId)
    .eq('origen', 'alta')
    .maybeSingle();
  if (pedido) return;

  const { count } = await admin
    .from('llaveros')
    .select('id', { count: 'exact', head: true })
    .eq('barberia_id', barberiaId)
    .eq('lote', 'alta');

  const cantidad = Math.max(10, count ?? 10);
  await admin.from('pedidos_llavero').insert({
    barberia_id: barberiaId,
    cantidad,
    nota: `Alta: ${cantidad} llaveros`,
    origen: 'alta',
  });
}

async function guardarSuscripcion(sus: any) {
  const barberiaId = sus.metadata?.barberia_id ?? null;
  if (!barberiaId) return;

  const item = sus.items?.data?.[0];
  const cantidad = item?.quantity ?? null;
  // El fin de periodo vive en la línea de la suscripción desde la API 2024.
  const fin = item?.current_period_end ?? sus.current_period_end ?? null;

  await admin.from('suscripciones').upsert({
    barberia_id: barberiaId,
    stripe_subscription_id: sus.id,
    stripe_customer_id: sus.customer,
    estado:
      sus.status === 'active' || sus.status === 'trialing'
        ? 'activa'
        : sus.status === 'past_due'
          ? 'impagada'
          : sus.status === 'paused'
            ? 'pausada'
            : sus.status === 'canceled'
              ? 'cancelada'
              : 'sin_activar',
    cantidad: cantidad ?? 0,
    periodo_fin: fecha(fin),
    actualizado_en: new Date().toISOString(),
  }, { onConflict: 'barberia_id' });

  // El complemento de recepción vive como un ítem de la misma suscripción.
  // Si está, se paga; si lo quitan (aquí o desde el panel de Stripe), se apaga.
  const precio = await precioRecepcion();
  const tieneRecepcion =
    Boolean(precio) && (sus.items?.data ?? []).some((i: any) => i.price?.id === precio);
  await admin.rpc('wa_recepcion_pagada', {
    p_barberia: barberiaId,
    p_activa: tieneRecepcion,
  });

  // Escaparate: un ítem de la misma suscripción. Si lo quitan, la columna
  // se apaga; la configuración se conserva y la página deja de publicarse.
  const precioEsc = await precioEscaparate();
  const tieneEscaparate =
    Boolean(precioEsc) && (sus.items?.data ?? []).some((i: any) => i.price?.id === precioEsc);
  await admin.rpc('wa_escaparate_pagado', {
    p_barberia: barberiaId,
    p_activa: tieneEscaparate,
  });

  await estadoLocal(barberiaId, sus.status);

  // Entre colegas: una cancelación o impago antes de la validación retira el
  // premio; si ya estaba disponible, se marca para revisión humana.
  await admin.rpc('entre_colegas_suscripcion', {
    p_barberia: barberiaId,
    p_estado: sus.status,
  });

  // La fecha de pago manda en el barrido diario: si la suscripción está
  // viva, el local no puede volver a caer en solo lectura por un alta
  // antigua. Se toma el fin del periodo que manda Stripe.
  if ((sus.status === 'active' || sus.status === 'trialing') && fin) {
    await admin
      .from('barberias')
      .update({ proximo_pago: new Date(fin * 1000).toISOString().slice(0, 10) })
      .eq('id', barberiaId);
  }
}

async function crearSuscripcionDeAlta(sesion: any) {
  const barberiaId = sesion.metadata?.barberia_id;
  if (!barberiaId) return;

  // El pago ya está recibido: si la creación de la suscripción falla,
  // Stripe reintenta y la interfaz no ofrece pagar otra vez.
  await marcarPago(barberiaId, sesion.id, 'pagado');

  const { data: existente } = await admin
    .from('suscripciones')
    .select('stripe_subscription_id, estado')
    .eq('barberia_id', barberiaId)
    .maybeSingle();

  if (existente?.stripe_subscription_id && existente.estado !== 'cancelada') {
    await asegurarPedido(barberiaId);
    await admin.rpc('entre_colegas_pago_confirmado', { p_barberia: barberiaId });
    return;
  }

  const metodo = sesion.payment_intent
    ? (await stripe.paymentIntents.retrieve(sesion.payment_intent)).payment_method
    : null;

  const sus = await stripe.subscriptions.create({
    customer: sesion.customer as string,
    items: [
      {
        // Cuota plana de 25 €/mes: una sola unidad, no una por llavero.
        price: Deno.env.get('STRIPE_PRICE_CUOTA')!,
        quantity: 1,
      },
    ],
    default_payment_method: metodo ?? undefined,
    // El primer mes se cobró en el checkout: la cuota empieza al día 31.
    trial_period_days: 30,
    metadata: { barberia_id: barberiaId },
    default_tax_rates: [Deno.env.get('STRIPE_TAX_IVA')!],
  }, { idempotencyKey: `alta_${sesion.id}` });

  await guardarSuscripcion(sus);
  await asegurarPedido(barberiaId);

  // El pago del alta es el primer pago efectivo del negocio invitado.
  await admin.rpc('entre_colegas_pago_confirmado', { p_barberia: barberiaId });
}

async function barberiaDeFactura(factura: any): Promise<string | null> {
  // Formato 2024 y formato 2025/2026 (parent.subscription_details).
  const directo =
    factura.subscription_details?.metadata?.barberia_id ??
    factura.parent?.subscription_details?.metadata?.barberia_id;
  if (directo) return directo;

  const subId =
    (typeof factura.subscription === 'string' ? factura.subscription : null) ??
    (typeof factura.parent?.subscription_details?.subscription === 'string'
      ? factura.parent.subscription_details.subscription
      : null);
  if (!subId) return null;

  try {
    const sub = await stripe.subscriptions.retrieve(subId);
    return sub.metadata?.barberia_id ?? null;
  } catch {
    return null;
  }
}

async function barberiaDeCargo(cargo: any): Promise<string | null> {
  const directo = cargo?.metadata?.barberia_id;
  if (directo) return directo;

  const piId = typeof cargo?.payment_intent === 'string' ? cargo.payment_intent : null;
  if (!piId) return null;
  try {
    const pi = await stripe.paymentIntents.retrieve(piId);
    return pi.metadata?.barberia_id ?? null;
  } catch {
    return null;
  }
}

Deno.serve(async (req) => {
  const firma = req.headers.get('stripe-signature');
  const cuerpo = await req.text();

  let evento: Stripe.Event;
  try {
    evento = await stripe.webhooks.constructEventAsync(
      cuerpo,
      firma!,
      Deno.env.get('STRIPE_WEBHOOK_SECRET')!,
    );
  } catch (e) {
    return new Response(`firma inválida: ${(e as Error).message}`, { status: 400 });
  }

  // Stripe reintenta: si este evento ya se procesó, se responde y se sale.
  try {
    const { data: previo } = await admin
      .from('stripe_eventos')
      .select('procesado')
      .eq('id', evento.id)
      .maybeSingle();

    if (previo?.procesado) {
      return new Response(JSON.stringify({ recibido: evento.type, duplicado: true }), {
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (!previo) {
      const { error } = await admin
        .from('stripe_eventos')
        .insert({ id: evento.id, tipo: evento.type });
      if (error && error.code !== '23505') console.error('stripe_eventos', error);
    }
  } catch (e) {
    console.error('stripe_eventos', e);
  }

  try {
    switch (evento.type) {
      case 'checkout.session.completed': {
        const sesion = evento.data.object as any;
        if (sesion.metadata?.tipo === 'alta') await crearSuscripcionDeAlta(sesion);
        break;
      }
      case 'customer.subscription.created':
      case 'customer.subscription.updated':
      case 'customer.subscription.deleted':
      case 'customer.subscription.paused':
      case 'customer.subscription.resumed': {
        await guardarSuscripcion(evento.data.object as any);
        break;
      }
      case 'invoice.paid': {
        const factura = evento.data.object as any;
        const barberiaId = await barberiaDeFactura(factura);
        if (barberiaId) {
          await marcarPago(barberiaId, null, 'pagado');
          const subId =
            (typeof factura.subscription === 'string' ? factura.subscription : null) ??
            (typeof factura.parent?.subscription_details?.subscription === 'string'
              ? factura.parent.subscription_details.subscription
              : null);
          if (subId) {
            const sub = await stripe.subscriptions.retrieve(subId);
            await guardarSuscripcion(sub);
          } else {
            await estadoLocal(barberiaId, 'active');
          }
        }
        break;
      }
      case 'invoice.payment_failed': {
        const factura = evento.data.object as any;
        const barberiaId = await barberiaDeFactura(factura);
        if (barberiaId) {
          await marcarPago(barberiaId, null, 'fallido');
          await estadoLocal(barberiaId, 'past_due');
          await admin.rpc('entre_colegas_suscripcion', {
            p_barberia: barberiaId,
            p_estado: 'past_due',
          });
        }
        break;
      }
      case 'charge.refunded': {
        const barberiaId = await barberiaDeCargo(evento.data.object as any);
        if (barberiaId) {
          await admin.rpc('entre_colegas_reembolso', { p_barberia: barberiaId });
        }
        break;
      }
      default:
        break;
    }
  } catch (e) {
    const mensaje = String((e as Error).message);
    await registrarError('stripe-webhook', mensaje, { evento: evento.type, id: evento.id });
    // No se marca: Stripe lo reintentará.
    return new Response(`error: ${mensaje}`, { status: 500 });
  }

  await admin.from('stripe_eventos').update({ procesado: true }).eq('id', evento.id);

  return new Response(JSON.stringify({ recibido: evento.type }), {
    headers: { 'Content-Type': 'application/json' },
  });
});
