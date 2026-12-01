/**
 * JULEX · los precios, en un solo sitio.
 *
 * Los mismos números viven en la migración `0043_precios_25.sql` y en los
 * precios de Stripe. Si cambia uno, cambian los tres. El README lo recuerda.
 */

/** Cuota mensual plana, en euros, sin IVA. No sube con los llaveros. */
export const CUOTA_MENSUAL = 25;

/** Llaveros que van incluidos en el alta, sin cobrar su material. */
export const LLAVEROS_INCLUIDOS = 10;

/** Material de cada llavero por encima de los incluidos, una sola vez. */
export const PRECIO_LLAVERO = 2;

/** Pedido mínimo de llaveros adicionales. */
export const MINIMO_PEDIDO = 5;

/** IVA general español. */
export const IVA = 0.21;

/** Llaveros de un alta que se cobran como material. */
export function llaverosDeMaterial(total: number): number {
  return Math.max(0, total - LLAVEROS_INCLUIDOS);
}

/** Material de un alta de `total` llaveros, sin IVA. */
export function materialDeAlta(total: number): number {
  return llaverosDeMaterial(total) * PRECIO_LLAVERO;
}

/** Lo que se paga hoy al darse de alta: primera mensualidad más material, sin IVA. */
export function importeAlta(total: number): number {
  return CUOTA_MENSUAL + materialDeAlta(total);
}
