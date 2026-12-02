/**
 * Entre colegas · administración.
 *
 * Todo pasa por RPCs `security definer` que comprueban `soy_admin()`.
 * El navegador del administrador no escribe tablas directamente.
 */
import { haySupabase, supabase } from './supabase';

export interface AdminConfigEntreColegas {
  activo: boolean;
  llaveros_por_recomendacion: number;
  dias_validacion: number;
  coste_unitario: number;
  actualizado_en: string;
}

export interface AdminMetricasEntreColegas {
  total: number;
  pendientes: number;
  convertidas: number;
  en_validacion: number;
  disponibles: number;
  reservadas: number;
  canjeadas: number;
  invalidadas: number;
  recomendadores: number;
  incidencias: number;
  llaveros_generados: number;
  llaveros_disponibles: number;
  llaveros_reservados: number;
  llaveros_canjeados: number;
  locales_activos: number;
  recomendados_activos: number;
  mrr_recomendados: number;
  llaveros_entregados: number;
  llaveros_pendientes: number;
  coste_estimado: number;
}

export interface AdminRecomendacion {
  id: string;
  recomendador_id: string;
  recomendador: string;
  recomendado: string;
  codigo: string;
  origen: 'recomendacion' | 'ajuste';
  estado: string;
  llaveros: number;
  creada_en: string;
  pago_confirmado_en: string | null;
  disponible_en: string | null;
  canjeada_en: string | null;
  invalidada_en: string | null;
  motivo: string;
  revisar: boolean;
  revisar_motivo: string;
  pedido_id: string | null;
}

export interface AdminPedidoRecompensa {
  id: string;
  barberia: string;
  cantidad: number;
  recompensa: number;
  pagados: number;
  importe: number;
  estado: string;
  creado_en: string;
  enviado_en: string | null;
  entregado_en: string | null;
}

export interface AdminMovimientoRecompensa {
  id: number;
  barberia: string;
  tipo: string;
  cantidad: number;
  nota: string;
  creado_en: string;
}

export interface DatosAdminEntreColegas {
  config: AdminConfigEntreColegas;
  metricas: AdminMetricasEntreColegas;
  recomendaciones: AdminRecomendacion[];
  pedidos: AdminPedidoRecompensa[];
  movimientos: AdminMovimientoRecompensa[];
}

const DEMO: DatosAdminEntreColegas = {
  config: {
    activo: true,
    llaveros_por_recomendacion: 5,
    dias_validacion: 30,
    coste_unitario: 2,
    actualizado_en: new Date().toISOString(),
  },
  metricas: {
    total: 3,
    pendientes: 0,
    convertidas: 2,
    en_validacion: 1,
    disponibles: 2,
    reservadas: 0,
    canjeadas: 1,
    invalidadas: 0,
    recomendadores: 1,
    incidencias: 0,
    llaveros_generados: 15,
    llaveros_disponibles: 10,
    llaveros_reservados: 0,
    llaveros_canjeados: 5,
    locales_activos: 3,
    recomendados_activos: 2,
    mrr_recomendados: 50,
    llaveros_entregados: 5,
    llaveros_pendientes: 0,
    coste_estimado: 30,
  },
  recomendaciones: [
    {
      id: 'demo-1',
      recomendador_id: 'b_pablo',
      recomendador: 'Barbería Pablo',
      recomendado: 'Barbería Luna',
      codigo: 'JX8K42',
      origen: 'recomendacion',
      estado: 'disponible',
      llaveros: 5,
      creada_en: new Date(Date.now() - 40 * 86400000).toISOString(),
      pago_confirmado_en: new Date(Date.now() - 38 * 86400000).toISOString(),
      disponible_en: new Date(Date.now() - 8 * 86400000).toISOString(),
      canjeada_en: null,
      invalidada_en: null,
      motivo: '',
      revisar: false,
      revisar_motivo: '',
      pedido_id: null,
    },
    {
      id: 'demo-2',
      recomendador_id: 'b_pablo',
      recomendador: 'Barbería Pablo',
      recomendado: 'Estética Sur',
      codigo: 'JX8K42',
      origen: 'recomendacion',
      estado: 'en_validacion',
      llaveros: 5,
      creada_en: new Date(Date.now() - 9 * 86400000).toISOString(),
      pago_confirmado_en: new Date(Date.now() - 8 * 86400000).toISOString(),
      disponible_en: new Date(Date.now() + 22 * 86400000).toISOString(),
      canjeada_en: null,
      invalidada_en: null,
      motivo: '',
      revisar: false,
      revisar_motivo: '',
      pedido_id: null,
    },
  ],
  pedidos: [],
  movimientos: [
    {
      id: 1,
      barberia: 'Barbería Pablo',
      tipo: 'disponible',
      cantidad: 5,
      nota: 'Validación superada',
      creado_en: new Date(Date.now() - 8 * 86400000).toISOString(),
    },
  ],
};

/** Copia mutable solo para la demo visual; no toca ninguna base. */
let demo = structuredClone(DEMO);

export async function cargarAdminEntreColegas(): Promise<DatosAdminEntreColegas> {
  if (!haySupabase || !supabase) return structuredClone(demo);

  const { data, error } = await supabase.rpc('entre_colegas_admin');
  if (error) throw new Error(error.message);
  return data as DatosAdminEntreColegas;
}

export async function guardarConfigEntreColegas(cambios: {
  activo: boolean;
  llaveros: number;
  dias: number;
  coste: number;
}): Promise<void> {
  if (!haySupabase || !supabase) {
    demo.config = {
      ...demo.config,
      activo: cambios.activo,
      llaveros_por_recomendacion: cambios.llaveros,
      dias_validacion: cambios.dias,
      coste_unitario: cambios.coste,
      actualizado_en: new Date().toISOString(),
    };
    return;
  }

  const { error } = await supabase.rpc('entre_colegas_guardar_config', {
    p_activo: cambios.activo,
    p_llaveros: cambios.llaveros,
    p_dias: cambios.dias,
    p_coste: cambios.coste,
  });
  if (error) throw new Error(error.message);
}

export async function invalidarRecomendacion(id: string, motivo: string): Promise<void> {
  if (!haySupabase || !supabase) {
    const r = demo.recomendaciones.find((x) => x.id === id);
    if (r) r.estado = 'invalidada';
    return;
  }
  const { error } = await supabase.rpc('entre_colegas_invalidar', {
    p_recomendacion: id,
    p_motivo: motivo,
  });
  if (error) throw new Error(error.message);
}

export async function aprobarRecomendacion(id: string): Promise<void> {
  if (!haySupabase || !supabase) {
    const r = demo.recomendaciones.find((x) => x.id === id);
    if (r && (r.estado === 'en_validacion' || r.estado === 'pago_confirmado')) {
      r.estado = 'disponible';
      r.revisar = false;
    }
    return;
  }
  const { error } = await supabase.rpc('entre_colegas_aprobar', { p_recomendacion: id });
  if (error) throw new Error(error.message);
}

export async function ajustarLlaveros(
  barberiaId: string,
  llaveros: number,
  motivo: string,
): Promise<void> {
  if (!haySupabase || !supabase) return;
  const { error } = await supabase.rpc('entre_colegas_ajuste', {
    p_barberia: barberiaId,
    p_llaveros: llaveros,
    p_motivo: motivo,
  });
  if (error) throw new Error(error.message);
}

export async function moverPedidoRecompensa(
  id: string,
  estado: 'enviado' | 'entregado' | 'cancelado',
): Promise<void> {
  if (!haySupabase || !supabase) {
    const p = demo.pedidos.find((x) => x.id === id);
    if (p) p.estado = estado;
    return;
  }
  const { error } = await supabase.rpc('mover_pedido', { p_id: id, p_estado: estado });
  if (error) throw new Error(error.message);
}
