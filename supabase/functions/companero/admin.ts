// JULEX · herramientas del administrador
//
// El administrador no tiene barbería propia: no opera la agenda de un
// local como si fuera su dueño. Puede consultar la plataforma, entrar en
// la ficha de un local y usar el catálogo.

import type { Herramienta, Json } from '../asistente/engine.ts';
import { buscarFunciones, resolverDestino, type Perfil } from './catalogo.ts';
import type { AccionUI } from './types.ts';

export interface ContextoAdmin {
  perfil: Perfil;
  rpc: (funcion: string, argumentos: Json) => Promise<{ data: unknown; error: { message: string } | null }>;
  acciones: AccionUI[];
}

const VACIO: Json = { type: 'object', properties: {}, additionalProperties: false };

function agregar(contexto: ContextoAdmin, accion: AccionUI): void {
  if (contexto.acciones.some((a) => a.tipo === 'navegar' && accion.tipo === 'navegar' && a.ruta === accion.ruta)) {
    return;
  }
  contexto.acciones.push(accion);
}

export function crearHerramientasAdmin(contexto: ContextoAdmin): Herramienta[] {
  return [
    {
      nombre: 'buscar_funcion',
      descripcion:
        'Busca en el catálogo real de JULEX: qué hace, cómo se usa, dónde está, requisitos y problemas habituales.',
      parametros: {
        type: 'object',
        properties: { consulta: { type: 'string', minLength: 1, maxLength: 120 } },
        required: ['consulta'],
        additionalProperties: false,
      },
      async ejecutar(argumentos) {
        return {
          funciones: buscarFunciones(String(argumentos.consulta), 5, 'admin').map((f) => ({
            id: f.id,
            nombre: f.nombre,
            que_es: f.resumen,
            para_que: f.paraQue,
            como: f.como,
            ruta: f.ruta ?? null,
            requisitos: f.requisitos ?? [],
            problemas: f.problemas ?? [],
          })),
        };
      },
    },
    {
      nombre: 'admin_locales',
      descripcion:
        'Lista los locales de la plataforma con su estado de cobro y sus llaveros. Úsala para «cuántos locales hay» o para localizar uno.',
      parametros: VACIO,
      async ejecutar() {
        const r = await contexto.rpc('admin_locales', {});
        if (r.error) return { error: r.error.message };
        agregar(contexto, {
          tipo: 'navegar',
          etiqueta: 'Ir al panel de administración',
          ruta: '/admin',
          icono: 'admin',
        });
        return { locales: r.data };
      },
    },
    {
      nombre: 'navegar',
      descripcion:
        'Añade un botón a una pantalla real. Destinos válidos para admin: admin, admin_local, funciones, legal.',
      parametros: {
        type: 'object',
        properties: {
          destino: { type: 'string', maxLength: 60 },
          barberia_id: { type: 'string', maxLength: 60 },
        },
        required: ['destino'],
        additionalProperties: false,
      },
      async ejecutar(argumentos) {
        const destino = String(argumentos.destino);
        const barberiaId = argumentos.barberia_id ? String(argumentos.barberia_id) : null;
        const r = resolverDestino(destino, {
          perfil: 'admin',
          barberiaId,
        });
        if (!r.ok) return { error: r.error };
        agregar(contexto, { tipo: 'navegar', etiqueta: r.etiqueta, ruta: r.ruta });
        return { navegado: true, ruta: r.ruta };
      },
    },
  ];
}
