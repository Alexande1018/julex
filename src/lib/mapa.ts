/**
 * Traducción entre las filas de Postgres y el modelo que usan las pantallas.
 * Todo lo que entra o sale de la base pasa por aquí.
 */
import type {
  Barberia,
  Barbero,
  Silla,
  Cita,
  Cliente,
  ColaItem,
  Db,
  Espera,
  Evento,
  Horario,
  Llavero,
  Mensaje,
  Movimiento,
  OfertaHueco,
  Recompensa,
  Servicio,
  Visita,
} from './types';

type Fila = Record<string, any>;

const n = (v: unknown, def = 0): number => (v === null || v === undefined ? def : Number(v));
const s = (v: unknown, def = ''): string => (v === null || v === undefined ? def : String(v));

/** `time` de Postgres llega como 09:30:00; aquí se queda en 09:30. */
const hora = (v: unknown): string => (v ? s(v).slice(0, 5).padStart(5, '0') : '');

export function aBarberia(r: Fila): Barberia {
  return {
    id: s(r.id),
    nombre: s(r.nombre),
    slug: s(r.slug),
    color: s(r.color, '#3E4A35'),
    telefono: s(r.telefono),
    direccion: s(r.direccion),
    logo: r.logo_url ? s(r.logo_url) : null,
    fidelidadMeta: n(r.fidelidad_meta, 10),
    tipo: (s(r.tipo, 'barberia') as Barberia['tipo']) ?? 'barberia',
    domicilioLegal: s(r.domicilio_legal),
    correoLegal: s(r.correo_legal),
    nif: s(r.nif),
    razonSocial: s(r.razon_social),
    direccionFiscal: s(r.direccion_fiscal),
    cpFiscal: s(r.cp_fiscal),
    ciudadFiscal: s(r.ciudad_fiscal),
    zona: s(r.zona, 'Europe/Madrid') || 'Europe/Madrid',
    estadoCobro: (s(r.estado_cobro, 'al_dia') as Barberia['estadoCobro']) ?? 'al_dia',
    proximoPago: s(r.proximo_pago) || null,
    notaCobro: s(r.nota_cobro),
    googleResenaUrl: s(r.google_resena_url),
    codigoRecomendacion: s(r.codigo_recomendacion),
    altaEn: s(r.creado_en),
  };
}

export function aBarbero(r: Fila): Barbero {
  return {
    id: s(r.id),
    barberiaId: s(r.barberia_id),
    nombre: s(r.nombre),
    rol: r.rol === 'dueno' ? 'dueno' : 'barbero',
  };
}

export function aSilla(r: Fila): Silla {
  return {
    id: s(r.id),
    barberiaId: s(r.barberia_id),
    nombre: s(r.nombre),
    orden: Number(r.orden ?? 1),
    activa: r.activa !== false,
  };
}

export function aHorario(r: Fila): Horario {
  return {
    id: s(r.id),
    barberiaId: s(r.barberia_id),
    dia: n(r.dia_semana),
    abre: hora(r.abre),
    cierra: hora(r.cierra),
    descansoDesde: r.descanso_desde ? hora(r.descanso_desde) : null,
    descansoHasta: r.descanso_hasta ? hora(r.descanso_hasta) : null,
  };
}

export function aServicio(r: Fila): Servicio {
  return {
    id: s(r.id),
    barberiaId: s(r.barberia_id),
    nombre: s(r.nombre),
    precio: n(r.precio),
    minutos: n(r.minutos, 30),
    activo: r.activo !== false,
    orden: n(r.orden, 1),
  };
}

export function aCliente(r: Fila): Cliente {
  return {
    id: s(r.id),
    barberiaId: s(r.barberia_id),
    codigo: s(r.codigo),
    tokenPublico: s(r.token_publico),
    nombre: s(r.nombre),
    telefono: s(r.telefono),
    comoCorta: s(r.como_corta),
    notas: s(r.notas),
    preferencias: s(r.preferencias),
    consentimientos: {
      datos: r.cons_datos !== false,
      avisos: r.cons_avisos === true,
      marketing: r.cons_marketing === true,
      fidelidad: r.cons_fidelidad === true,
      preferencias: r.cons_preferencias === true,
      promociones: r.cons_promociones === true,
    },
    privacidad: (s(r.privacidad, 'activo') as Cliente['privacidad']) ?? 'activo',
    cumple: r.cumple ? s(r.cumple) : null,
    creadoEn: s(r.creado_en),
  };
}

export function aLlavero(r: Fila): Llavero {
  return {
    id: s(r.id),
    barberiaId: s(r.barberia_id),
    token: s(r.token),
    codigoCorto: s(r.codigo_corto),
    lote: s(r.lote),
    estado: r.estado === 'activo' ? 'activo' : r.estado === 'retirado' ? 'retirado' : 'sin_asignar',
    clienteId: r.cliente_id ? s(r.cliente_id) : null,
    creadoEn: s(r.creado_en),
    asignadoEn: r.asignado_en ? s(r.asignado_en) : null,
    retiradoEn: r.retirado_en ? s(r.retirado_en) : null,
  };
}

export function aCita(r: Fila): Cita {
  return {
    id: s(r.id),
    barberiaId: s(r.barberia_id),
    clienteId: s(r.cliente_id),
    servicioId: s(r.servicio_id),
    sillaId: r.silla_id ? s(r.silla_id) : null,
    barberoId: r.barbero_id ? s(r.barbero_id) : null,
    inicio: s(r.inicio),
    estado: (r.estado ?? 'pendiente') as Cita['estado'],
    origen: (r.origen ?? 'manual') as Cita['origen'],
    nota: s(r.nota),
    serieId: r.serie_id ? s(r.serie_id) : null,
    serieCadaSemanas: r.serie_cada_semanas ? n(r.serie_cada_semanas) : null,
  };
}

export function aEspera(r: Fila): Espera {
  return {
    id: s(r.id),
    barberiaId: s(r.barberia_id),
    clienteId: r.cliente_id ? s(r.cliente_id) : null,
    nombre: s(r.nombre),
    telefono: s(r.telefono),
    servicioId: r.servicio_id ? s(r.servicio_id) : null,
    desde: s(r.desde),
    hasta: r.hasta ? s(r.hasta) : null,
    preferencia: (r.preferencia ?? 'cualquiera') as Espera['preferencia'],
    estado: (r.estado ?? 'esperando') as Espera['estado'],
    creadoEn: s(r.creado_en),
    resueltoEn: r.resuelto_en ? s(r.resuelto_en) : null,
    oferta: null,
  };
}

export function aOfertaHueco(r: Fila): OfertaHueco {
  return {
    id: s(r.id),
    esperaId: s(r.espera_id),
    inicio: s(r.inicio),
    estado: (r.estado ?? 'pendiente') as OfertaHueco['estado'],
    caduca: s(r.caduca),
  };
}

export function aCola(r: Fila): ColaItem {
  return {
    id: s(r.id),
    barberiaId: s(r.barberia_id),
    clienteId: s(r.cliente_id),
    sillaId: r.silla_id ? s(r.silla_id) : null,
    servicioId: r.servicio_id ? s(r.servicio_id) : null,
    estado: (r.estado ?? 'esperando') as ColaItem['estado'],
    llegadaEn: s(r.llegada_en),
    inicioEn: r.inicio_en ? s(r.inicio_en) : null,
    finEn: r.fin_en ? s(r.fin_en) : null,
    origen: (r.origen ?? 'mostrador') as ColaItem['origen'],
  };
}

export function aVisita(r: Fila): Visita {
  return {
    id: s(r.id),
    barberiaId: s(r.barberia_id),
    clienteId: s(r.cliente_id),
    servicioId: s(r.servicio_id),
    fecha: s(r.fecha),
    precio: n(r.precio),
    pagado: r.pagado === true,
    metodo: (r.metodo ?? null) as Visita['metodo'],
  };
}

export function aMovimiento(r: Fila): Movimiento {
  return {
    id: s(r.id),
    barberiaId: s(r.barberia_id),
    clienteId: s(r.cliente_id),
    tipo: (r.tipo ?? 'corte') as Movimiento['tipo'],
    fecha: s(r.fecha),
    nota: s(r.nota),
  };
}

export function aRecompensa(r: Fila): Recompensa {
  return {
    id: s(r.id),
    barberiaId: s(r.barberia_id),
    clienteId: s(r.cliente_id),
    estado: r.estado === 'aplicada' ? 'aplicada' : 'disponible',
    creadaEn: s(r.creada_en),
    aplicadaEn: r.aplicada_en ? s(r.aplicada_en) : null,
  };
}

export function aMensaje(r: Fila): Mensaje {
  return {
    id: s(r.id),
    barberiaId: s(r.barberia_id),
    clienteId: s(r.cliente_id),
    tipo: (r.tipo ?? 'confirmacion') as Mensaje['tipo'],
    canal: (r.canal ?? 'whatsapp') as Mensaje['canal'],
    estado: 'simulado',
    fecha: s(r.fecha),
    texto: s(r.texto),
    motivo: r.motivo ? s(r.motivo) : null,
    inicio: r.inicio ? s(r.inicio) : null,
  };
}

export function aEvento(r: Fila): Evento {
  return {
    id: s(r.id),
    barberiaId: s(r.barberia_id),
    clienteId: r.cliente_id ? s(r.cliente_id) : undefined,
    tipo: s(r.tipo) as Evento['tipo'],
    fecha: s(r.fecha),
    meta: (r.meta ?? {}) as Evento['meta'],
  };
}

/** Cuerpo de un `Db` vacío, para mientras carga o cuando el local no tiene nada. */
export function dbVacio(barberia: Barberia): Db {
  return {
    version: 0,
    barberias: [barberia],
    barberos: [],
    sillas: [],
    horarios: [],
    servicios: [],
    clientes: [],
    llaveros: [],
    citas: [],
    cola: [],
    visitas: [],
    movimientos: [],
    recompensas: [],
    mensajes: [],
    eventos: [],
    esperas: [],
    sesion: null,
  };
}
