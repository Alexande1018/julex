// JULEX · el Compañero, visto desde el navegador
//
// Con Supabase habla con la Edge Function `companero`, que resuelve el
// usuario por su JWT. Sin Supabase responde en local con los datos de la
// demo, para que la app se pueda probar sin claves ni servidor.

import { haySupabase, supabase } from './supabase';
import { store } from './store';
import { barberiaActiva } from './derive';
import { responderLocal, confirmarLocal } from './companeroLocal';
import type { AccionUI, RespuestaCompanero } from '../../supabase/functions/companero/types';

export type { AccionUI, RespuestaCompanero };

export interface EntradaCompanero {
  mensaje: string;
  conversacionId: string | null;
  pantalla?: string;
}

function local(entrada: EntradaCompanero): RespuestaCompanero {
  const db = store.read();
  const barberia = barberiaActiva(db);
  const yo = db.barberos.find((b) => b.id === db.sesion?.barberoId);
  return responderLocal({
    db,
    barberiaId: barberia.id,
    nombre: yo?.nombre ?? '',
    mensaje: entrada.mensaje,
    pantalla: entrada.pantalla,
  });
}

export async function hablarCompanero(entrada: EntradaCompanero): Promise<RespuestaCompanero> {
  if (!haySupabase || !supabase) return local(entrada);

  const { data, error } = await supabase.functions.invoke('companero', {
    body: {
      mensaje: entrada.mensaje,
      conversacion_id: entrada.conversacionId,
      pantalla: entrada.pantalla ?? '',
    },
  });

  if (error) throw new Error(error.message);
  return normalizar(data);
}

/** Ejecuta la propuesta que el usuario ha confirmado. */
export async function confirmarCompanero(
  propuestaId: string,
  conversacionId: string | null,
): Promise<RespuestaCompanero> {
  if (!haySupabase || !supabase) return confirmarLocal(propuestaId);

  const { data, error } = await supabase.functions.invoke('companero', {
    body: { confirmar: propuestaId, conversacion_id: conversacionId },
  });
  if (error) throw new Error(error.message);
  return normalizar(data);
}

function normalizar(data: unknown): RespuestaCompanero {
  const r = (data ?? {}) as Partial<RespuestaCompanero>;
  return {
    respuesta: String(r.respuesta ?? ''),
    conversacionId: r.conversacionId ?? null,
    estado: r.estado ?? 'abierta',
    acciones: Array.isArray(r.acciones) ? (r.acciones as AccionUI[]) : [],
    resultado: r.resultado ?? null,
    uso: r.uso,
    coste: r.coste,
  };
}
