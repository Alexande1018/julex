/**
 * JULEX · Entre colegas (lado del propietario).
 *
 * En modo real todo vive en Postgres: el panel se lee con
 * `entre_colegas_panel()` y el canje con `entre_colegas_solicitar()`. En la
 * demo se mantiene un estado en memoria con la misma forma para poder
 * recorrer la pantalla sin Supabase.
 */
import { barberiaActiva } from './derive';
import { store } from './store';
import { haySupabase, supabase } from './supabase';

export type EstadoEntreColegas =
  | 'pendiente'
  | 'pago_confirmado'
  | 'en_validacion'
  | 'disponible'
  | 'reservada'
  | 'canjeada'
  | 'invalidada';

export interface RecomendacionPanel {
  id: string;
  nombre: string;
  estado: EstadoEntreColegas;
  origen: 'recomendacion' | 'ajuste';
  llaveros: number;
  creada_en: string;
  disponible_en: string | null;
  canjeada_en: string | null;
  motivo: string;
}

export interface PedidoRecompensa {
  id: string;
  cantidad: number;
  llaveros_recompensa: number;
  llaveros_pagados: number;
  importe_material: number;
  estado: string;
  creado_en: string;
}

export interface ResumenEntreColegas {
  incorporados: number;
  pendientes: number;
  en_validacion: number;
  ganados: number;
  disponibles: number;
  reservados: number;
  canjeados: number;
  invalidados: number;
}

export interface PanelEntreColegas {
  activo: boolean;
  codigo: string;
  llaveros_por_recomendacion: number;
  dias_validacion: number;
  resumen: ResumenEntreColegas;
  recomendaciones: RecomendacionPanel[];
  pedidos: PedidoRecompensa[];
}

const MENSAJE_BASE =
  '¡Buenas! Estoy usando JULEX en mi negocio y creo que también te puede venir bien. ' +
  'Te ayuda a organizar las citas, gestionar tus clientes y conseguir que vuelvan. ' +
  'Échale un vistazo aquí: ';

export function enlaceInvitacion(codigo: string): string {
  const origen =
    typeof window !== 'undefined' && window.location.origin
      ? window.location.origin
      : 'https://julex.app';
  return `${origen}/?ref=${encodeURIComponent(codigo)}`;
}

export function mensajeInvitacion(codigo: string): string {
  return `${MENSAJE_BASE}${enlaceInvitacion(codigo)}`;
}

export function textoEstado(estado: EstadoEntreColegas, llaveros = 5): {
  etiqueta: string;
  tono: 'neutral' | 'ok' | 'warn' | 'danger' | 'brand';
  texto: string;
} {
  switch (estado) {
    case 'pendiente':
      return {
        etiqueta: 'Pendiente',
        tono: 'warn',
        texto: 'Tu colega todavía no ha completado el alta.',
      };
    case 'pago_confirmado':
    case 'en_validacion':
      return {
        etiqueta: 'En validación',
        tono: 'warn',
        texto: 'Tus llaveros estarán disponibles próximamente.',
      };
    case 'disponible':
      return {
        etiqueta: 'Disponible',
        tono: 'ok',
        texto: `¡Has ganado ${llaveros} llaveros!`,
      };
    case 'reservada':
      return {
        etiqueta: 'En preparación',
        tono: 'ok',
        texto: 'Tus llaveros están siendo preparados.',
      };
    case 'canjeada':
      return {
        etiqueta: 'Entregada',
        tono: 'neutral',
        texto: 'Llaveros entregados.',
      };
    case 'invalidada':
      return {
        etiqueta: 'No válida',
        tono: 'danger',
        texto: 'Esta recomendación no ha podido validarse.',
      };
  }
}

/* ------------------------------------------------------------------ */
/* Demo                                                               */
/* ------------------------------------------------------------------ */

const demoEstado = {
  disponibles: 10,
  reservados: 0,
  canjeados: 5,
  recomendaciones: [
    {
      id: 'demo-colega-1',
      nombre: 'Barbería Luna',
      estado: 'disponible' as EstadoEntreColegas,
      origen: 'recomendacion' as const,
      llaveros: 5,
      creada_en: new Date(Date.now() - 40 * 86400000).toISOString(),
      disponible_en: new Date(Date.now() - 8 * 86400000).toISOString(),
      canjeada_en: null,
      motivo: '',
    },
    {
      id: 'demo-colega-2',
      nombre: 'Peluquería Norte',
      estado: 'disponible' as EstadoEntreColegas,
      origen: 'recomendacion' as const,
      llaveros: 5,
      creada_en: new Date(Date.now() - 25 * 86400000).toISOString(),
      disponible_en: new Date(Date.now() - 2 * 86400000).toISOString(),
      canjeada_en: null,
      motivo: '',
    },
    {
      id: 'demo-colega-3',
      nombre: 'Estética Sur',
      estado: 'en_validacion' as EstadoEntreColegas,
      origen: 'recomendacion' as const,
      llaveros: 5,
      creada_en: new Date(Date.now() - 9 * 86400000).toISOString(),
      disponible_en: new Date(Date.now() + 20 * 86400000).toISOString(),
      canjeada_en: null,
      motivo: '',
    },
    {
      id: 'demo-colega-4',
      nombre: 'Barbería Centro',
      estado: 'canjeada' as EstadoEntreColegas,
      origen: 'recomendacion' as const,
      llaveros: 5,
      creada_en: new Date(Date.now() - 90 * 86400000).toISOString(),
      disponible_en: new Date(Date.now() - 60 * 86400000).toISOString(),
      canjeada_en: new Date(Date.now() - 50 * 86400000).toISOString(),
      motivo: '',
    },
  ] as RecomendacionPanel[],
};

function demoPanel(): PanelEntreColegas {
  const db = store.read();
  const barberia = barberiaActiva(db);
  return {
    activo: true,
    codigo: barberia.codigoRecomendacion || 'JX8K42',
    llaveros_por_recomendacion: 5,
    dias_validacion: 30,
    resumen: {
      incorporados: 3,
      pendientes: 0,
      en_validacion: 1,
      ganados: demoEstado.disponibles + demoEstado.reservados + demoEstado.canjeados,
      disponibles: demoEstado.disponibles,
      reservados: demoEstado.reservados,
      canjeados: demoEstado.canjeados,
      invalidados: 0,
    },
    recomendaciones: structuredClone(demoEstado.recomendaciones),
    pedidos: demoEstado.reservados
      ? [
          {
            id: 'demo-pedido',
            cantidad: demoEstado.reservados,
            llaveros_recompensa: demoEstado.reservados,
            llaveros_pagados: 0,
            importe_material: 0,
            estado: 'pedido',
            creado_en: new Date().toISOString(),
          },
        ]
      : [],
  };
}

/* ------------------------------------------------------------------ */
/* Lectura y acciones                                                  */
/* ------------------------------------------------------------------ */

export async function cargarEntreColegas(): Promise<PanelEntreColegas> {
  if (!haySupabase || !supabase) return demoPanel();

  const { data, error } = await supabase.rpc('entre_colegas_panel');
  if (error) throw new Error(error.message);
  if (!data) throw new Error('No se pudo cargar Entre colegas.');
  return data as PanelEntreColegas;
}

export interface SolicitudLlaveros {
  pedido_id: string;
  cantidad: number;
  recompensa: number;
  pagados: number;
  importe_material: number;
}

export async function solicitarLlaveros(
  recompensa: number,
  pagados: number,
): Promise<SolicitudLlaveros> {
  if (!haySupabase || !supabase) {
    if (recompensa > demoEstado.disponibles) {
      throw new Error('No te quedan llaveros suficientes para ese pedido.');
    }
    let restante = recompensa;
    for (const r of demoEstado.recomendaciones) {
      if (restante <= 0) break;
      if (r.estado !== 'disponible') continue;
      if (r.llaveros > restante) {
        throw new Error('Esa cantidad no encaja con los bloques que tienes.');
      }
      r.estado = 'reservada';
      restante -= r.llaveros;
    }
    demoEstado.disponibles -= recompensa;
    demoEstado.reservados += recompensa;
    return {
      pedido_id: 'demo-pedido',
      cantidad: recompensa + pagados,
      recompensa,
      pagados,
      importe_material: pagados * 2,
    };
  }

  const { data, error } = await supabase.rpc('entre_colegas_solicitar', {
    p_recompensa: recompensa,
    p_pagados: pagados,
  });
  if (error) {
    const mapa: [RegExp, string][] = [
      [/minimo_cinco/, 'El pedido mínimo es de 5 llaveros.'],
      [/recompensa_insuficiente/, 'No te quedan llaveros suficientes para ese pedido.'],
      [/recompensa_no_divisible/, 'Esa cantidad no encaja con los bloques que tienes. Pide el total disponible.'],
      [/demasiados_llaveros/, 'Ese pedido es demasiado grande.'],
      [/solo_dueno/, 'Solo el propietario puede solicitar los llaveros.'],
    ];
    throw new Error(mapa.find(([p]) => p.test(error.message))?.[1] ?? error.message);
  }
  return data as SolicitudLlaveros;
}

/* ------------------------------------------------------------------ */
/* Atribución en la navegación                                        */
/* ------------------------------------------------------------------ */

const REF_KEY = 'julex.ref';

export function recordarRef(codigo: string | null): void {
  if (!codigo) return;
  const limpio = codigo.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  if (limpio.length < 4) return;
  try {
    localStorage.setItem(
      REF_KEY,
      JSON.stringify({ codigo: limpio, hasta: Date.now() + 30 * 86_400_000 }),
    );
  } catch {
    /* sin almacenamiento: el enlace de la URL sigue valiendo en esa visita */
  }
}

export function leerRef(): string {
  try {
    const raw = localStorage.getItem(REF_KEY);
    if (!raw) return '';
    const dato = JSON.parse(raw) as { codigo?: string; hasta?: number };
    if (!dato?.codigo || !dato?.hasta || dato.hasta < Date.now()) {
      localStorage.removeItem(REF_KEY);
      return '';
    }
    return dato.codigo;
  } catch {
    return '';
  }
}

export function olvidarRef(): void {
  try {
    localStorage.removeItem(REF_KEY);
  } catch {
    /* nada */
  }
}
