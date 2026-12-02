// JULEX · herramientas del Compañero
//
// El modelo no toca la base de datos. Pide operaciones; el servidor las
// valida y, si son de escritura, crea una PROPUESTA que el usuario tiene
// que confirmar. Así una frase mal interpretada no cambia la agenda.
//
// Cada herramienta declara qué permiso necesita. Si el perfil no lo tiene,
// no se le ofrece al modelo: no hay forma de que la invente.

import type { Herramienta, Json } from '../asistente/engine.ts';
import type { AccionUI } from './types.ts';
import {
  CUOTA,
  PLAN,
  buscarFunciones,
  permisosDe,
  resolverDestino,
  type Funcion,
  type Perfil,
} from './catalogo.ts';
import {
  claveLocal,
  diaEnZona,
  etiquetaCita,
  etiquetaDia,
  hoyEnZona,
  instanteEnZona,
  sumarDias,
} from './fechas.ts';

/* ------------------------------------------------------------------ */
/* Esquemas                                                           */
/* ------------------------------------------------------------------ */

const VACIO: Json = { type: 'object', properties: {}, additionalProperties: false };

const TEXTO = (max = 120) => ({ type: 'string', maxLength: max });
const FECHA = { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$', maxLength: 10 };
const INSTANTE = {
  type: 'string',
  pattern: '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}$',
  maxLength: 16,
};

export const ESQUEMAS = {
  resumen_negocio: VACIO,
  clientes: {
    type: 'object',
    properties: {
      filtro: { type: 'string', enum: ['todos', 'activos', 'inactivos'] },
      q: { type: 'string', maxLength: 80 },
      dias: { type: 'integer', minimum: 7, maximum: 365 },
      limite: { type: 'integer', minimum: 1, maximum: 40 },
    },
    additionalProperties: false,
  },
  agenda: {
    type: 'object',
    properties: {
      desde: FECHA,
      dias: { type: 'integer', minimum: 1, maximum: 30 },
      q: { type: 'string', maxLength: 80 },
    },
    additionalProperties: false,
  },
  huecos: {
    type: 'object',
    properties: {
      fecha: FECHA,
      servicio: TEXTO(80),
    },
    required: ['fecha'],
    additionalProperties: false,
  },
  servicios: VACIO,
  equipo: VACIO,
  llaveros: {
    type: 'object',
    properties: { estado: { type: 'string', enum: ['todos', 'sin_asignar', 'activo', 'retirado'] } },
    additionalProperties: false,
  },
  cola: VACIO,
  suscripcion: VACIO,
  escaparate_estado: VACIO,
  recepcion_estado: VACIO,
  buscar_funcion: {
    type: 'object',
    properties: { consulta: { type: 'string', minLength: 1, maxLength: 120 } },
    required: ['consulta'],
    additionalProperties: false,
  },
  navegar: {
    type: 'object',
    properties: {
      destino: { type: 'string', maxLength: 60 },
      cliente_id: { type: 'string', maxLength: 60 },
      fecha: FECHA,
    },
    required: ['destino'],
    additionalProperties: false,
  },
  crear_cita: {
    type: 'object',
    properties: {
      cliente: TEXTO(80),
      servicio: TEXTO(80),
      inicio: INSTANTE,
      nota: TEXTO(300),
    },
    required: ['cliente', 'servicio', 'inicio'],
    additionalProperties: false,
  },
  mover_cita: {
    type: 'object',
    properties: {
      cita: TEXTO(120),
      inicio: INSTANTE,
    },
    required: ['cita', 'inicio'],
    additionalProperties: false,
  },
  cancelar_cita: {
    type: 'object',
    properties: {
      cita: TEXTO(120),
      motivo: TEXTO(200),
    },
    required: ['cita'],
    additionalProperties: false,
  },
  marcar_cita: {
    type: 'object',
    properties: {
      cita: TEXTO(120),
      estado: { type: 'string', enum: ['confirmada', 'atendida', 'no_vino', 'cancelada'] },
    },
    required: ['cita', 'estado'],
    additionalProperties: false,
  },
  crear_cliente: {
    type: 'object',
    properties: {
      nombre: { type: 'string', minLength: 2, maxLength: 80 },
      telefono: TEXTO(20),
      notas: TEXTO(300),
    },
    required: ['nombre'],
    additionalProperties: false,
  },
  anadir_cola: {
    type: 'object',
    properties: {
      cliente: TEXTO(80),
      servicio: TEXTO(80),
    },
    required: ['cliente'],
    additionalProperties: false,
  },
  preparar_mensaje: {
    type: 'object',
    properties: {
      cliente: TEXTO(80),
      motivo: { type: 'string', enum: ['reactivacion', 'recordatorio', 'resena', 'hueco'] },
      inicio: INSTANTE,
      texto: TEXTO(600),
    },
    required: ['cliente', 'motivo'],
    additionalProperties: false,
  },
  aplicar_recompensa: {
    type: 'object',
    properties: { cliente: TEXTO(80) },
    required: ['cliente'],
    additionalProperties: false,
  },
  vincular_llavero: {
    type: 'object',
    properties: {
      llavero: TEXTO(40),
      cliente: TEXTO(80),
    },
    required: ['llavero', 'cliente'],
    additionalProperties: false,
  },
} satisfies Record<string, Json>;

/* ------------------------------------------------------------------ */
/* Contexto                                                           */
/* ------------------------------------------------------------------ */

export interface RespuestaRpc {
  data: unknown;
  error: { message: string } | null;
}

export interface PropuestaEntrada {
  herramienta: string;
  argumentos: Json;
  resumen: string;
  riesgo: 'bajo' | 'medio' | 'alto';
  clave: string;
}

export interface PropuestaCreada {
  id: string;
  yaExistia?: boolean;
}

export interface Contexto {
  perfil: Perfil;
  barberiaId: string;
  barberoId: string;
  nombreUsuario: string;
  local: {
    nombre: string;
    slug: string;
    zona?: string;
    estadoCobro?: string;
    telefono?: string;
    direccion?: string;
    googleResenaUrl?: string;
  };
  rpc: (funcion: string, argumentos: Json) => Promise<RespuestaRpc>;
  proponer: (p: PropuestaEntrada) => Promise<PropuestaCreada>;
  /** El canal recoge los botones que devuelve la respuesta. */
  acciones: AccionUI[];
  ahora?: Date;
}

interface HerramientaConPermiso extends Herramienta {
  requiere?: keyof ReturnType<typeof permisosDe>;
  /** Las de escritura no se ofrecen si la cuenta está bloqueada. */
  escribe?: boolean;
}

function zona(contexto: Contexto): string {
  return contexto.local.zona || 'Europe/Madrid';
}

function ahora(contexto: Contexto): Date {
  return contexto.ahora ?? new Date();
}

function data<T>(r: RespuestaRpc): T | null {
  if (r.error) return null;
  return (r.data ?? null) as T | null;
}

function errorRpc(r: RespuestaRpc, contexto: string): { error: string } {
  return { error: `${contexto}: ${r.error?.message ?? 'error desconocido'}` };
}

function normalizar(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function agregarAccion(contexto: Contexto, accion: AccionUI): void {
  const clave = (a: AccionUI) =>
    a.tipo === 'navegar'
      ? `${a.tipo}:${a.ruta}`
      : a.tipo === 'confirmar'
        ? `${a.tipo}:${a.propuestaId}`
        : a.tipo === 'whatsapp'
          ? `${a.tipo}:${a.telefono}:${a.texto.slice(0, 40)}`
          : `${a.tipo}:${'texto' in a ? a.texto.slice(0, 40) : a.etiqueta}`;
  if (contexto.acciones.some((x) => clave(x) === clave(accion))) return;
  contexto.acciones.push(accion);
}

function navegar(
  contexto: Contexto,
  destino: string,
  extra: { clienteId?: string | null; fecha?: string | null } = {},
): { ok: boolean; ruta?: string; error?: string } {
  const r = resolverDestino(destino, {
    perfil: contexto.perfil,
    barberiaId: contexto.barberiaId,
    slug: contexto.local.slug,
    clienteId: extra.clienteId ?? null,
    fecha: extra.fecha ?? null,
  });
  if (!r.ok) return { ok: false, error: r.error };
  agregarAccion(contexto, { tipo: 'navegar', etiqueta: r.etiqueta, ruta: r.ruta });
  return { ok: true, ruta: r.ruta };
}

interface ClienteFila {
  id: string;
  nombre: string;
  telefono: string;
  ultima_visita?: string | null;
  dias?: number | null;
  citas_futuras?: number;
  consentimiento?: boolean;
  llavero?: boolean;
}

interface CitaFila {
  id: string;
  inicio: string;
  estado: string;
  cliente: string;
  cliente_id: string;
  servicio: string;
  servicio_id: string;
  minutos: number;
  precio: number;
  barbero?: string | null;
  barbero_id?: string | null;
  silla_id?: string | null;
}

interface ServicioFila {
  id: string;
  nombre: string;
  precio: number;
  minutos: number;
}

async function buscarClientes(
  contexto: Contexto,
  consulta: string,
  limite = 8,
): Promise<ClienteFila[]> {
  const r = await contexto.rpc('companero_clientes', {
    p_barberia: contexto.barberiaId,
    p_filtro: 'todos',
    p_dias: 60,
    p_q: consulta,
    p_limite: limite,
  });
  return data<ClienteFila[]>(r) ?? [];
}

/** Devuelve un cliente o una lista corta si hay ambigüedad. */
async function resolverCliente(
  contexto: Contexto,
  consulta: string,
): Promise<
  | { ok: true; cliente: ClienteFila }
  | { ok: false; error: string; opciones?: { id: string; nombre: string; telefono: string }[] }
> {
  const filas = await buscarClientes(contexto, consulta, 10);
  if (!filas.length) return { ok: false, error: 'cliente_no_encontrado' };

  const q = normalizar(consulta);
  const exacto = filas.filter(
    (c) =>
      normalizar(c.nombre) === q ||
      c.id === consulta ||
      c.telefono.replace(/\D/g, '') === consulta.replace(/\D/g, ''),
  );
  const elegido = exacto[0] ?? (filas.length === 1 ? filas[0] : null);
  if (elegido) return { ok: true, cliente: elegido };

  return {
    ok: false,
    error: 'varios_clientes',
    opciones: filas.slice(0, 5).map((c) => ({ id: c.id, nombre: c.nombre, telefono: c.telefono })),
  };
}

async function serviciosDe(contexto: Contexto): Promise<ServicioFila[]> {
  const r = await contexto.rpc('companero_servicios', { p_barberia: contexto.barberiaId });
  return data<ServicioFila[]>(r) ?? [];
}

async function resolverServicio(
  contexto: Contexto,
  consulta: string,
): Promise<{ ok: true; servicio: ServicioFila } | { ok: false; error: string }> {
  const servicios = await serviciosDe(contexto);
  const q = normalizar(consulta);
  const exacto = servicios.find((s) => normalizar(s.nombre) === q || s.id === consulta);
  if (exacto) return { ok: true, servicio: exacto };
  const parciales = servicios.filter((s) => normalizar(s.nombre).includes(q));
  if (parciales.length === 1) return { ok: true, servicio: parciales[0] };
  return {
    ok: false,
    error:
      parciales.length > 1
        ? `varios_servicios: ${parciales.map((s) => s.nombre).join(', ')}`
        : `servicio_desconocido: ${servicios.map((s) => s.nombre).join(', ')}`,
  };
}

/** Horas libres de un día, ya en clave local AAAA-MM-DDTHH:mm. */
async function horasLibres(
  contexto: Contexto,
  fecha: string,
  minutos: number,
): Promise<string[]> {
  const r = await contexto.rpc('companero_huecos', {
    p_barberia: contexto.barberiaId,
    p_fecha: fecha,
    p_minutos: minutos,
  });
  const instantes = data<string[]>(r) ?? [];
  return instantes.map((iso) => claveLocal(iso, zona(contexto)));
}

async function citasEntre(
  contexto: Contexto,
  desde: string,
  hasta: string,
  q = '',
): Promise<CitaFila[]> {
  const r = await contexto.rpc('companero_agenda', {
    p_barberia: contexto.barberiaId,
    p_desde: desde,
    p_hasta: hasta,
    p_q: q,
    p_limite: 60,
  });
  return data<CitaFila[]>(r) ?? [];
}

async function resolverCita(
  contexto: Contexto,
  consulta: string,
): Promise<
  | { ok: true; cita: CitaFila }
  | { ok: false; error: string; opciones?: { id: string; inicio: string; cliente: string; servicio: string }[] }
> {
  const hoy = hoyEnZona(zona(contexto), ahora(contexto));
  const filas = (await citasEntre(contexto, sumarDias(hoy, -1), sumarDias(hoy, 60), consulta)).filter(
    (c) => c.estado === 'pendiente' || c.estado === 'confirmada',
  );
  const q = normalizar(consulta);
  const exacta = filas.find((c) => c.id === consulta);
  if (exacta) return { ok: true, cita: exacta };

  const porTexto = filas.filter(
    (c) => normalizar(c.cliente).includes(q) || claveLocal(c.inicio, zona(contexto)) === consulta,
  );
  if (porTexto.length === 1) return { ok: true, cita: porTexto[0] };
  if (porTexto.length > 1) {
    return {
      ok: false,
      error: 'varias_citas',
      opciones: porTexto.slice(0, 6).map((c) => ({
        id: c.id,
        inicio: c.inicio,
        cliente: c.cliente,
        servicio: c.servicio,
      })),
    };
  }
  return { ok: false, error: 'cita_no_encontrada' };
}

function telefonoWa(telefono: string): string {
  const n = telefono.replace(/\D/g, '');
  if (!n) return '';
  return n.startsWith('34') ? n : `34${n}`;
}

function textoMensaje(
  contexto: Contexto,
  motivo: string,
  nombre: string,
  inicio: string | null,
): string {
  const local = contexto.local.nombre;
  const primer = nombre.trim().split(/\s+/)[0] ?? nombre;
  if (motivo === 'recordatorio') {
    return `Hola, ${primer}. Te recuerdo tu cita${inicio ? ` de ${etiquetaCita(inicio, zona(contexto))}` : ''} en ${local}. Si no puedes, avísame y lo movemos.`;
  }
  if (motivo === 'resena') {
    const enlace = contexto.local.googleResenaUrl ?? '';
    return `Hola, ${primer}. Gracias por tu visita a ${local}. Si te ha gustado, ¿nos dejas una reseña?${enlace ? ` ${enlace}` : ''}`;
  }
  if (motivo === 'hueco') {
    return `Hola, ${primer}. Se ha liberado un hueco${inicio ? ` ${etiquetaCita(inicio, zona(contexto))}` : ''} en ${local}. ¿Te lo guardo?`;
  }
  return `Hola, ${primer}. Hace tiempo que no te vemos por ${local} y me acuerdo de ti. ¿Te guardo un hueco esta semana?`;
}

/* ------------------------------------------------------------------ */
/* Fábrica                                                            */
/* ------------------------------------------------------------------ */

export function crearHerramientas(contexto: Contexto): Herramienta[] {
  const permisos = permisosDe(contexto.perfil, contexto.local.estadoCobro ?? 'al_dia');

  const todas: HerramientaConPermiso[] = [
    {
      nombre: 'resumen_negocio',
      descripcion:
        'Devuelve las cifras reales del negocio: citas de hoy y mañana, ingresos del mes, clientes activos e inactivos, llaveros, cola y servicio más pedido. Úsala antes de responder «cómo va».',
      parametros: ESQUEMAS.resumen_negocio,
      requiere: 'verPanel',
      async ejecutar() {
        const r = await contexto.rpc('companero_resumen', { p_barberia: contexto.barberiaId });
        if (r.error) return errorRpc(r, 'resumen');
        navegar(contexto, 'panel');
        return r.data;
      },
    },

    {
      nombre: 'clientes',
      descripcion:
        'Busca clientes por nombre, teléfono o código. Con filtro «inactivos» devuelve quién lleva más días sin venir. Úsala para listas y para resolver un nombre antes de crear una cita.',
      parametros: ESQUEMAS.clientes,
      requiere: 'verClientes',
      async ejecutar(argumentos) {
        const filtro = String(argumentos.filtro ?? 'todos');
        const r = await contexto.rpc('companero_clientes', {
          p_barberia: contexto.barberiaId,
          p_filtro: filtro,
          p_dias: Number(argumentos.dias ?? 60),
          p_q: String(argumentos.q ?? ''),
          p_limite: Math.min(Number(argumentos.limite ?? 12), 40),
        });
        if (r.error) return errorRpc(r, 'clientes');
        if (filtro === 'inactivos') navegar(contexto, 'clientes_inactivos');
        else navegar(contexto, 'clientes');
        return { filtro, clientes: r.data };
      },
    },

    {
      nombre: 'agenda',
      descripcion:
        'Devuelve las citas reales entre dos fechas, con cliente, servicio, hora y estado. Úsala para «cómo tengo el día», para buscar una cita concreta o para ver la semana.',
      parametros: ESQUEMAS.agenda,
      requiere: 'verAgenda',
      async ejecutar(argumentos) {
        const zonaLocal = zona(contexto);
        const hoy = hoyEnZona(zonaLocal, ahora(contexto));
        const desde = String(argumentos.desde ?? hoy);
        const dias = Math.min(Number(argumentos.dias ?? 1), 30);
        const hasta = sumarDias(desde, dias - 1);
        const q = String(argumentos.q ?? '');
        const r = await contexto.rpc('companero_agenda', {
          p_barberia: contexto.barberiaId,
          p_desde: desde,
          p_hasta: hasta,
          p_q: q,
          p_limite: 80,
        });
        if (r.error) return errorRpc(r, 'agenda');
        navegar(contexto, 'agenda', { fecha: desde });
        return { desde, hasta, citas: r.data };
      },
    },

    {
      nombre: 'huecos',
      descripcion:
        'Devuelve las horas libres reales de un día para un servicio. Úsala SIEMPRE antes de proponer una cita. Si no das servicio, usa el más habitual y dilo.',
      parametros: ESQUEMAS.huecos,
      requiere: 'verAgenda',
      async ejecutar(argumentos) {
        const fecha = String(argumentos.fecha);
        const consulta = String(argumentos.servicio ?? '').trim();
        let servicio: ServicioFila | null = null;
        if (consulta) {
          const resuelto = await resolverServicio(contexto, consulta);
          if (!resuelto.ok) return { error: resuelto.error };
          servicio = resuelto.servicio;
        } else {
          const servicios = await serviciosDe(contexto);
          servicio = servicios[0] ?? null;
        }
        if (!servicio) return { error: 'sin_servicios' };

        const horas = await horasLibres(contexto, fecha, servicio.minutos);
        navegar(contexto, 'agenda_nueva');
        return {
          fecha,
          servicio: servicio.nombre,
          minutos: servicio.minutos,
          horas: horas.map((h) => h.slice(11)),
          horas_completas: horas,
        };
      },
    },

    {
      nombre: 'servicios',
      descripcion:
        'Lista los servicios activos con precio y duración. Úsala para responder precios o para resolver el servicio de una cita.',
      parametros: ESQUEMAS.servicios,
      requiere: 'verAgenda',
      async ejecutar() {
        const r = await contexto.rpc('companero_servicios', { p_barberia: contexto.barberiaId });
        if (r.error) return errorRpc(r, 'servicios');
        navegar(contexto, 'ajustes_servicios');
        return { servicios: r.data };
      },
    },

    {
      nombre: 'equipo',
      descripcion:
        'Lista los profesionales del local y sus citas del mes. Úsala para «quién trabaja más» o para asignar una cita.',
      parametros: ESQUEMAS.equipo,
      requiere: 'verPanel',
      async ejecutar() {
        const r = await contexto.rpc('companero_equipo', { p_barberia: contexto.barberiaId });
        if (r.error) return errorRpc(r, 'equipo');
        return { equipo: r.data };
      },
    },

    {
      nombre: 'llaveros',
      descripcion:
        'Cuenta los llaveros del local y lista los que están sin asignar o activos. Úsala para «cuántos llaveros tengo» o para vincular uno.',
      parametros: ESQUEMAS.llaveros,
      requiere: 'verClientes',
      async ejecutar(argumentos) {
        const r = await contexto.rpc('companero_llaveros', {
          p_barberia: contexto.barberiaId,
          p_estado: String(argumentos.estado ?? 'todos'),
        });
        if (r.error) return errorRpc(r, 'llaveros');
        navegar(contexto, 'clientes');
        return r.data;
      },
    },

    {
      nombre: 'cola',
      descripcion:
        'Dice quién está esperando y quién está en el sillón ahora mismo, con el tiempo de espera. Úsala para «cómo va el mostrador» o «quién es el siguiente».',
      parametros: ESQUEMAS.cola,
      requiere: 'gestionarCola',
      async ejecutar() {
        const r = await contexto.rpc('companero_cola', { p_barberia: contexto.barberiaId });
        if (r.error) return errorRpc(r, 'cola');
        navegar(contexto, 'cola');
        return r.data;
      },
    },

    {
      nombre: 'suscripcion',
      descripcion:
        'Explica la cuota real del local: plan, precio, estado de cobro, próximo pago y complementos. Úsala para dudas de facturación o «qué incluye». Solo el dueño.',
      parametros: ESQUEMAS.suscripcion,
      requiere: 'verCuota',
      async ejecutar() {
        const r = await contexto.rpc('companero_suscripcion', { p_barberia: contexto.barberiaId });
        if (r.error) return errorRpc(r, 'suscripcion');
        if (permisos.verCuota) navegar(contexto, 'ajustes_cuota');
        return {
          ...(r.data as Json),
          plan: PLAN.nombre,
          precio: CUOTA.mensual,
          iva: CUOTA.iva,
          incluye: PLAN.incluye,
          complementos: PLAN.complementos,
        };
      },
    },

    {
      nombre: 'escaparate_estado',
      descripcion:
        'Dice si el escaparate está publicado, cuántas fotos tiene y cuántas visitas recibe. Solo el dueño.',
      parametros: ESQUEMAS.escaparate_estado,
      requiere: 'verEscaparate',
      async ejecutar() {
        const r = await contexto.rpc('companero_escaparate', { p_barberia: contexto.barberiaId });
        if (r.error) return errorRpc(r, 'escaparate');
        navegar(contexto, 'escaparate');
        return r.data;
      },
    },

    {
      nombre: 'recepcion_estado',
      descripcion:
        'Dice si la recepción por WhatsApp está conectada, en modo prueba o real, y cuántas conversaciones ha tenido. Solo el dueño.',
      parametros: ESQUEMAS.recepcion_estado,
      requiere: 'verRecepcion',
      async ejecutar() {
        const r = await contexto.rpc('companero_recepcion', { p_barberia: contexto.barberiaId });
        if (r.error) return errorRpc(r, 'recepcion');
        navegar(contexto, 'recepcion');
        return r.data;
      },
    },

    {
      nombre: 'buscar_funcion',
      descripcion:
        'Busca en el catálogo real de JULEX. Devuelve para qué sirve, cómo se usa, dónde está, requisitos y problemas habituales. Úsala para cualquier pregunta de funcionamiento.',
      parametros: ESQUEMAS.buscar_funcion,
      async ejecutar(argumentos) {
        const consulta = String(argumentos.consulta);
        const encontradas = buscarFunciones(consulta, 5, contexto.perfil);
        return {
          consulta,
          funciones: encontradas.map((f) => fichaPublica(f, contexto.perfil, contexto.local.estadoCobro)),
        };
      },
    },

    {
      nombre: 'navegar',
      descripcion:
        'Añade un botón que lleva al usuario a una pantalla real. Usa solo ids del registro: cola, agenda, agenda_nueva, agenda_manana, clientes, clientes_inactivos, cliente, panel, panel_resenas, panel_inactivos, ajustes_local, ajustes_horario, ajustes_servicios, ajustes_puestos, ajustes_equipo, ajustes_cuota, ajustes_avisos, ajustes_privacidad, escaparate, entre_colegas, recepcion, admin, admin_local, funciones, legal.',
      parametros: ESQUEMAS.navegar,
      async ejecutar(argumentos) {
        const destino = String(argumentos.destino);
        const clienteId = argumentos.cliente_id ? String(argumentos.cliente_id) : null;
        let fecha = argumentos.fecha ? String(argumentos.fecha) : null;
        if (!fecha && (destino === 'agenda' || destino === 'agenda_manana')) {
          const hoy = hoyEnZona(zona(contexto), ahora(contexto));
          fecha = destino === 'agenda_manana' ? sumarDias(hoy, 1) : hoy;
        }
        const r = navegar(contexto, destino, { clienteId, fecha });
        if (!r.ok) return { error: r.error };
        return { navegado: true, destino, ruta: r.ruta };
      },
    },

    /* ------------------------- escritura ------------------------- */

    {
      nombre: 'crear_cita',
      descripcion:
        'PROPONE una cita nueva. No la crea: devuelve una propuesta que el usuario confirma con un botón. Antes de llamarla, comprueba el hueco con huecos.',
      parametros: ESQUEMAS.crear_cita,
      requiere: 'crearCitas',
      escribe: true,
      async ejecutar(argumentos) {
        const clienteRes = await resolverCliente(contexto, String(argumentos.cliente));
        if (!clienteRes.ok) return clienteRes;
        const servicioRes = await resolverServicio(contexto, String(argumentos.servicio));
        if (!servicioRes.ok) return { error: servicioRes.error };

        const inicioLocal = String(argumentos.inicio);
        const fecha = inicioLocal.slice(0, 10);
        const servicio = servicioRes.servicio;
        const libres = await horasLibres(contexto, fecha, servicio.minutos);
        if (!libres.includes(inicioLocal)) {
          return {
            error: 'hueco_no_disponible',
            nota: 'Consulta otra vez con huecos y elige una de las horas devueltas.',
            horas: libres.map((h) => h.slice(11)),
          };
        }

        const inicioIso = instanteEnZona(fecha, inicioLocal.slice(11), zona(contexto)).toISOString();
        const resumen = `Cita para ${clienteRes.cliente.nombre}: ${servicio.nombre}, ${etiquetaCita(inicioIso, zona(contexto))}.`;
        const propuesta = await contexto.proponer({
          herramienta: 'crear_cita',
          argumentos: {
            cliente_id: clienteRes.cliente.id,
            servicio_id: servicio.id,
            inicio: inicioIso,
            nota: String(argumentos.nota ?? ''),
          },
          resumen,
          riesgo: 'medio',
          clave: `crear_cita:${clienteRes.cliente.id}:${inicioIso}`,
        });
        agregarAccion(contexto, {
          tipo: 'confirmar',
          etiqueta: 'Confirmar cita',
          propuestaId: propuesta.id,
          resumen,
          riesgo: 'medio',
        });
        return {
          propuesta: true,
          requiere_confirmacion: true,
          propuesta_id: propuesta.id,
          resumen,
          nota: 'El usuario tiene que pulsar el botón para crearla.',
        };
      },
    },

    {
      nombre: 'mover_cita',
      descripcion:
        'PROPONE mover una cita a otra hora. No la mueve: crea una propuesta. Identifica la cita por id, por nombre del cliente o por su fecha y hora.',
      parametros: ESQUEMAS.mover_cita,
      requiere: 'editarCitas',
      escribe: true,
      async ejecutar(argumentos) {
        const citaRes = await resolverCita(contexto, String(argumentos.cita));
        if (!citaRes.ok) return citaRes;

        const inicioLocal = String(argumentos.inicio);
        const fecha = inicioLocal.slice(0, 10);
        const servicio = (await serviciosDe(contexto)).find((s) => s.id === citaRes.cita.servicio_id);
        if (!servicio) return { error: 'servicio_no_encontrado' };

        const libres = await horasLibres(contexto, fecha, servicio.minutos);
        if (!libres.includes(inicioLocal)) {
          return { error: 'hueco_no_disponible', horas: libres.map((h) => h.slice(11)) };
        }
        const inicioIso = instanteEnZona(fecha, inicioLocal.slice(11), zona(contexto)).toISOString();
        const resumen = `Mover la cita de ${citaRes.cita.cliente} (${citaRes.cita.servicio}) de ${etiquetaCita(citaRes.cita.inicio, zona(contexto))} a ${etiquetaCita(inicioIso, zona(contexto))}.`;
        const propuesta = await contexto.proponer({
          herramienta: 'mover_cita',
          argumentos: {
            cita_id: citaRes.cita.id,
            inicio: inicioIso,
            servicio_id: citaRes.cita.servicio_id,
          },
          resumen,
          riesgo: 'medio',
          clave: `mover_cita:${citaRes.cita.id}:${inicioIso}`,
        });
        agregarAccion(contexto, {
          tipo: 'confirmar',
          etiqueta: 'Confirmar cambio',
          propuestaId: propuesta.id,
          resumen,
          riesgo: 'medio',
        });
        return { propuesta: true, requiere_confirmacion: true, propuesta_id: propuesta.id, resumen };
      },
    },

    {
      nombre: 'cancelar_cita',
      descripcion:
        'PROPONE cancelar una cita. No la cancela: crea una propuesta. Si hay varias citas con ese nombre, devuelve las opciones.',
      parametros: ESQUEMAS.cancelar_cita,
      requiere: 'cancelarCitas',
      escribe: true,
      async ejecutar(argumentos) {
        const citaRes = await resolverCita(contexto, String(argumentos.cita));
        if (!citaRes.ok) return citaRes;
        const resumen = `Cancelar la cita de ${citaRes.cita.cliente} (${citaRes.cita.servicio}) del ${etiquetaCita(citaRes.cita.inicio, zona(contexto))}.`;
        const propuesta = await contexto.proponer({
          herramienta: 'cancelar_cita',
          argumentos: {
            cita_id: citaRes.cita.id,
            motivo: String(argumentos.motivo ?? ''),
          },
          resumen,
          riesgo: 'alto',
          clave: `cancelar_cita:${citaRes.cita.id}`,
        });
        agregarAccion(contexto, {
          tipo: 'confirmar',
          etiqueta: 'Confirmar cancelación',
          propuestaId: propuesta.id,
          resumen,
          riesgo: 'alto',
        });
        return {
          propuesta: true,
          requiere_confirmacion: true,
          propuesta_id: propuesta.id,
          resumen,
          nota: 'Cancela solo tras confirmación expresa.',
        };
      },
    },

    {
      nombre: 'marcar_cita',
      descripcion:
        'PROPONE cambiar el estado de una cita (confirmada, atendida, no vino o cancelada). No lo aplica solo.',
      parametros: ESQUEMAS.marcar_cita,
      requiere: 'editarCitas',
      escribe: true,
      async ejecutar(argumentos) {
        const citaRes = await resolverCita(contexto, String(argumentos.cita));
        if (!citaRes.ok) return citaRes;
        const estado = String(argumentos.estado);
        const resumen = `Marcar como ${estado} la cita de ${citaRes.cita.cliente} del ${etiquetaCita(citaRes.cita.inicio, zona(contexto))}.`;
        const propuesta = await contexto.proponer({
          herramienta: 'marcar_cita',
          argumentos: { cita_id: citaRes.cita.id, estado },
          resumen,
          riesgo: estado === 'cancelada' ? 'alto' : 'bajo',
          clave: `marcar_cita:${citaRes.cita.id}:${estado}`,
        });
        agregarAccion(contexto, {
          tipo: 'confirmar',
          etiqueta: 'Confirmar cambio',
          propuestaId: propuesta.id,
          resumen,
          riesgo: estado === 'cancelada' ? 'alto' : 'bajo',
        });
        return { propuesta: true, requiere_confirmacion: true, propuesta_id: propuesta.id, resumen };
      },
    },

    {
      nombre: 'crear_cliente',
      descripcion:
        'PROPONE crear una ficha de cliente con nombre y teléfono. No la crea hasta que el usuario confirma.',
      parametros: ESQUEMAS.crear_cliente,
      requiere: 'editarClientes',
      escribe: true,
      async ejecutar(argumentos) {
        const nombre = String(argumentos.nombre).trim();
        const telefono = String(argumentos.telefono ?? '').trim();
        if (telefono) {
          const existentes = await buscarClientes(contexto, telefono, 3);
          if (existentes.length) {
            return {
              error: 'cliente_ya_existe',
              cliente: existentes[0],
              nota: 'Usa la ficha existente; no crees un duplicado.',
            };
          }
        }
        const resumen = `Crear la ficha de ${nombre}${telefono ? ` (${telefono})` : ' sin teléfono'}.`;
        const propuesta = await contexto.proponer({
          herramienta: 'crear_cliente',
          argumentos: {
            nombre,
            telefono,
            notas: String(argumentos.notas ?? ''),
          },
          resumen,
          riesgo: 'bajo',
          clave: `crear_cliente:${normalizar(nombre)}:${telefono.replace(/\D/g, '')}`,
        });
        agregarAccion(contexto, {
          tipo: 'confirmar',
          etiqueta: 'Crear ficha',
          propuestaId: propuesta.id,
          resumen,
          riesgo: 'bajo',
        });
        return { propuesta: true, requiere_confirmacion: true, propuesta_id: propuesta.id, resumen };
      },
    },

    {
      nombre: 'anadir_cola',
      descripcion:
        'PROPONE añadir a un cliente a la cola del mostrador. No lo añade hasta que el usuario confirma.',
      parametros: ESQUEMAS.anadir_cola,
      requiere: 'gestionarCola',
      escribe: true,
      async ejecutar(argumentos) {
        const clienteRes = await resolverCliente(contexto, String(argumentos.cliente));
        if (!clienteRes.ok) return clienteRes;
        let servicioId: string | null = null;
        let servicioNombre = '';
        if (argumentos.servicio) {
          const servicioRes = await resolverServicio(contexto, String(argumentos.servicio));
          if (!servicioRes.ok) return { error: servicioRes.error };
          servicioId = servicioRes.servicio.id;
          servicioNombre = servicioRes.servicio.nombre;
        }
        const resumen = `Añadir a ${clienteRes.cliente.nombre} a la cola${servicioNombre ? ` para ${servicioNombre}` : ''}.`;
        const propuesta = await contexto.proponer({
          herramienta: 'anadir_cola',
          argumentos: { cliente_id: clienteRes.cliente.id, servicio_id: servicioId },
          resumen,
          riesgo: 'bajo',
          clave: `anadir_cola:${clienteRes.cliente.id}`,
        });
        agregarAccion(contexto, {
          tipo: 'confirmar',
          etiqueta: 'Añadir a la cola',
          propuestaId: propuesta.id,
          resumen,
          riesgo: 'bajo',
        });
        return { propuesta: true, requiere_confirmacion: true, propuesta_id: propuesta.id, resumen };
      },
    },

    {
      nombre: 'preparar_mensaje',
      descripcion:
        'Prepara un mensaje de WhatsApp para un cliente (reactivación, recordatorio, reseña o hueco). No envía nada: devuelve el texto y el enlace para que el usuario decida.',
      parametros: ESQUEMAS.preparar_mensaje,
      requiere: 'editarClientes',
      escribe: true,
      async ejecutar(argumentos) {
        const clienteRes = await resolverCliente(contexto, String(argumentos.cliente));
        if (!clienteRes.ok) return clienteRes;
        const motivo = String(argumentos.motivo);
        const texto =
          String(argumentos.texto ?? '').trim() ||
          textoMensaje(
            contexto,
            motivo,
            clienteRes.cliente.nombre,
            argumentos.inicio ? String(argumentos.inicio) : null,
          );
        const tel = telefonoWa(clienteRes.cliente.telefono);
        if (!tel) return { error: 'cliente_sin_telefono' };
        const url = `https://wa.me/${tel}?text=${encodeURIComponent(texto)}`;
        agregarAccion(contexto, {
          tipo: 'whatsapp',
          etiqueta: 'Abrir WhatsApp',
          telefono: tel,
          url,
          texto,
        });
        agregarAccion(contexto, { tipo: 'copiar', etiqueta: 'Copiar el texto', texto });
        return {
          preparado: true,
          cliente: clienteRes.cliente.nombre,
          motivo,
          texto,
          nota: 'No se ha enviado nada. El usuario decide si abre WhatsApp.',
        };
      },
    },

    {
      nombre: 'aplicar_recompensa',
      descripcion:
        'PROPONE aplicar el premio de fidelidad disponible de un cliente. No lo aplica solo.',
      parametros: ESQUEMAS.aplicar_recompensa,
      requiere: 'editarClientes',
      escribe: true,
      async ejecutar(argumentos) {
        const clienteRes = await resolverCliente(contexto, String(argumentos.cliente));
        if (!clienteRes.ok) return clienteRes;
        const resumen = `Aplicar el premio de fidelidad a ${clienteRes.cliente.nombre}.`;
        const propuesta = await contexto.proponer({
          herramienta: 'aplicar_recompensa',
          argumentos: { cliente_id: clienteRes.cliente.id },
          resumen,
          riesgo: 'medio',
          clave: `aplicar_recompensa:${clienteRes.cliente.id}`,
        });
        agregarAccion(contexto, {
          tipo: 'confirmar',
          etiqueta: 'Aplicar premio',
          propuestaId: propuesta.id,
          resumen,
          riesgo: 'medio',
        });
        return { propuesta: true, requiere_confirmacion: true, propuesta_id: propuesta.id, resumen };
      },
    },

    {
      nombre: 'vincular_llavero',
      descripcion:
        'PROPONE vincular un llavero sin asignar a un cliente. No lo vincula hasta que el usuario confirma. El vínculo es permanente.',
      parametros: ESQUEMAS.vincular_llavero,
      requiere: 'editarClientes',
      escribe: true,
      async ejecutar(argumentos) {
        const clienteRes = await resolverCliente(contexto, String(argumentos.cliente));
        if (!clienteRes.ok) return clienteRes;
        const llaveros = data<{
          sin_asignar?: { id: string; codigo_corto: string; token: string }[];
        }>(
          await contexto.rpc('companero_llaveros', {
            p_barberia: contexto.barberiaId,
            p_estado: 'sin_asignar',
          }),
        );
        const codigo = normalizar(String(argumentos.llavero));
        const llavero = (llaveros?.sin_asignar ?? []).find(
          (l) => normalizar(l.codigo_corto) === codigo || l.id === argumentos.llavero || l.token === argumentos.llavero,
        );
        if (!llavero) return { error: 'llavero_no_encontrado_o_ya_asignado' };

        const resumen = `Vincular el llavero ${llavero.codigo_corto} a ${clienteRes.cliente.nombre}. Es permanente.`;
        const propuesta = await contexto.proponer({
          herramienta: 'vincular_llavero',
          argumentos: { llavero_id: llavero.id, cliente_id: clienteRes.cliente.id },
          resumen,
          riesgo: 'alto',
          clave: `vincular_llavero:${llavero.id}`,
        });
        agregarAccion(contexto, {
          tipo: 'confirmar',
          etiqueta: 'Vincular llavero',
          propuestaId: propuesta.id,
          resumen,
          riesgo: 'alto',
        });
        return { propuesta: true, requiere_confirmacion: true, propuesta_id: propuesta.id, resumen };
      },
    },
  ];

  const disponibles = todas
    .filter((h) => !h.requiere || permisos[h.requiere])
    .filter((h) => !h.escribe || permisos.escribir);

  return disponibles.map(({ requiere: _r, escribe: _e, ...resto }) => resto);
}

/** Ficha legible para el modelo y para la interfaz. */
export function fichaPublica(
  f: Funcion,
  perfil: Perfil,
  estadoCobro = 'al_dia',
): Record<string, unknown> {
  return {
    id: f.id,
    nombre: f.nombre,
    que_es: f.resumen,
    para_que: f.paraQue,
    como: f.como,
    ruta: f.ruta ?? null,
    destino: f.destino ?? null,
    requisitos: f.requisitos ?? [],
    ventajas: f.ventajas ?? [],
    problemas: f.problemas ?? [],
    incluida: f.incluida,
    complemento: f.complemento ?? null,
    disponible: f.perfiles.includes(perfil),
    estado: estadoCobro,
  };
}

/** Solo para pruebas y para el modo demo: definiciones sin ejecutar. */
export function definiciones(perfil: Perfil = 'dueno', estadoCobro = 'al_dia'): Herramienta[] {
  const contexto: Contexto = {
    perfil,
    barberiaId: '',
    barberoId: '',
    nombreUsuario: '',
    local: { nombre: '', slug: '', estadoCobro },
    rpc: async () => ({ data: null, error: null }),
    proponer: async () => ({ id: 'prueba' }),
    acciones: [],
  };
  return crearHerramientas(contexto);
}
