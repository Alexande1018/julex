// JULEX · el Compañero en modo demo
//
// Sin Supabase no hay modelo ni servidor. Este módulo mantiene la misma
// promesa: responde con los datos reales que hay en el navegador, lleva a
// las pantallas de verdad y, si la acción es de escritura, propone y pide
// confirmación. No es el cerebro de producción: es el mismo contrato con
// un motor determinista para que la demo se pueda probar entera.

import type { Cita, Cliente, Db, ID, Servicio } from './types';
import { addDays, fmtEuros, fmtHora, normaliza, primerNombre, startOfDay } from './format';
import { horarioDelDia, minutosDe, pisaDescanso } from './horario';
import { sillasDe, serviciosDe } from './derive';
import {
  CUOTA,
  PLAN,
  buscarFunciones,
  permisosDe,
  resolverDestino,
  type Perfil,
} from '../../supabase/functions/companero/catalogo';
import {
  agendaEntre,
  clientesQueDeberianVolver,
  clientesSinVenir,
  resumenNegocio,
  type DatosNegocio,
} from '../../supabase/functions/companero/consultas';
import type { AccionUI, RespuestaCompanero } from '../../supabase/functions/companero/types';
import {
  anadirACola,
  aplicarRecompensa,
  cambiarEstadoCita,
  crearCita,
  crearCliente,
  editarCita,
  registrarMensaje,
  asignarLlavero,
} from './actions';

const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const NUMEROS: Record<string, number> = {
  una: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6,
  siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12,
  trece: 13, catorce: 14, quince: 15, dieciséis: 16, dieciseis: 16,
  diecisiete: 17, dieciocho: 18, diecinueve: 19, veinte: 20,
};

interface PropuestaLocal {
  id: string;
  herramienta: string;
  resumen: string;
  payload: Record<string, unknown>;
  creada: number;
}

const propuestas = new Map<string, PropuestaLocal>();
let contador = 0;

function nuevaPropuesta(
  herramienta: string,
  resumen: string,
  payload: Record<string, unknown>,
): PropuestaLocal {
  contador++;
  const p = { id: `demo-${Date.now()}-${contador}`, herramienta, resumen, payload, creada: Date.now() };
  propuestas.set(p.id, p);
  return p;
}

function datosDe(db: Db, barberiaId: ID): DatosNegocio {
  return {
    zona: db.barberias.find((b) => b.id === barberiaId)?.zona ?? 'Europe/Madrid',
    clientes: db.clientes
      .filter((c) => c.barberiaId === barberiaId)
      .map((c) => ({
        id: c.id,
        nombre: c.nombre,
        telefono: c.telefono,
        creadoEn: c.creadoEn,
        cumple: c.cumple,
        consentimientos: c.consentimientos,
      })),
    citas: db.citas
      .filter((c) => c.barberiaId === barberiaId)
      .map((c) => ({
        id: c.id,
        clienteId: c.clienteId,
        servicioId: c.servicioId,
        inicio: c.inicio,
        estado: c.estado,
        barberoId: c.barberoId,
        sillaId: c.sillaId,
        origen: c.origen,
      })),
    servicios: db.servicios
      .filter((s) => s.barberiaId === barberiaId)
      .map((s) => ({ id: s.id, nombre: s.nombre, precio: s.precio, minutos: s.minutos, activo: s.activo })),
    visitas: db.visitas
      .filter((v) => v.barberiaId === barberiaId)
      .map((v) => ({ id: v.id, clienteId: v.clienteId, servicioId: v.servicioId, fecha: v.fecha, precio: v.precio })),
    llaveros: db.llaveros.filter((l) => l.barberiaId === barberiaId),
    cola: db.cola.filter((q) => q.barberiaId === barberiaId),
    esperas: db.esperas.filter((e) => e.barberiaId === barberiaId),
    barberos: db.barberos.filter((b) => b.barberiaId === barberiaId),
  };
}

function perfilDe(db: Db, barberiaId: ID): Perfil {
  const yo = db.barberos.find((b) => b.id === db.sesion?.barberoId);
  return yo?.rol === 'dueno' ? 'dueno' : 'empleado';
}

export interface EntradaLocal {
  db: Db;
  barberiaId: ID;
  nombre: string;
  mensaje: string;
  pantalla?: string;
}

function accion(
  db: Db,
  barberiaId: ID,
  perfil: Perfil,
  destino: string,
  extra: { clienteId?: string; fecha?: string } = {},
): AccionUI | null {
  const barberia = db.barberias.find((b) => b.id === barberiaId);
  const r = resolverDestino(destino, {
    perfil,
    barberiaId,
    slug: barberia?.slug ?? null,
    clienteId: extra.clienteId ?? null,
    fecha: extra.fecha ?? null,
  });
  return r.ok ? { tipo: 'navegar', etiqueta: r.etiqueta, ruta: r.ruta } : null;
}

function navegar(
  db: Db,
  barberiaId: ID,
  perfil: Perfil,
  destino: string,
  extra: { clienteId?: string; fecha?: string } = {},
): AccionUI[] {
  const a = accion(db, barberiaId, perfil, destino, extra);
  return a ? [a] : [];
}

function sugerencias(perfil: Perfil): AccionUI[] {
  const mensajes =
    perfil === 'empleado'
      ? ['¿Cómo tengo el día?', '¿Quién está esperando?', '¿Qué clientes llevan sin venir?', '¿Cómo apunto a alguien en la cola?']
      : ['¿Cómo va el negocio?', '¿Qué clientes estoy perdiendo?', '¿Cómo tengo el día?', '¿Qué funciones no aprovecho?'];
  return mensajes.map((m) => ({ tipo: 'sugerencia', etiqueta: m, mensaje: m }));
}

function fechaDeTexto(texto: string, ahora: Date): string {
  const n = normaliza(texto);
  if (n.includes('pasado manana')) {
    const d = addDays(ahora, 2);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  if (n.includes('manana')) {
    const d = addDays(ahora, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  const idx = DIAS.findIndex((d) => n.includes(d));
  if (idx >= 0) {
    const hoy = startOfDay(ahora);
    const delta = (idx - hoy.getDay() + 7) % 7 || 7;
    const d = addDays(hoy, delta);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  const d = ahora;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function horaDeTexto(texto: string): string | null {
  const n = normaliza(texto);
  const conMinutos = n.match(/a las?\s+(\d{1,2})(?::(\d{2}))?/);
  if (conMinutos) {
    const h = Number(conMinutos[1]);
    const m = Number(conMinutos[2] ?? 0);
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    }
  }
  const enPalabras = n.match(/a las?\s+([a-záéíóúñ]+)(?:\s+y\s+(media|cuarto))?/);
  if (enPalabras) {
    const h = NUMEROS[enPalabras[1]];
    if (h) {
      const m = enPalabras[2] === 'media' ? 30 : enPalabras[2] === 'cuarto' ? 15 : 0;
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    }
  }
  return null;
}

function clienteMencionado(db: Db, barberiaId: ID, texto: string): Cliente | null {
  const n = normaliza(texto);
  const candidatos = db.clientes.filter((c) => {
    if (c.barberiaId !== barberiaId) return false;
    const nombre = normaliza(c.nombre);
    const primero = normaliza(primerNombre(c.nombre));
    return n.includes(nombre) || (primero.length > 2 && n.includes(primero));
  });
  if (candidatos.length === 1) return candidatos[0];
  return null;
}

function servicioMencionado(db: Db, barberiaId: ID, texto: string): Servicio | null {
  const n = normaliza(texto);
  const activos = serviciosDe(db, barberiaId);
  const exactos = activos.filter((s) => n.includes(normaliza(s.nombre)));
  if (exactos.length) return exactos.sort((a, b) => b.nombre.length - a.nombre.length)[0];
  return null;
}

/** Huecos de un día en la demo, con capacidad real de sillas. */
function huecosLocales(db: Db, barberiaId: ID, dia: string, minutos: number): string[] {
  const [y, m, d] = dia.split('-').map(Number);
  const fecha = new Date(y, (m ?? 1) - 1, d ?? 1);
  const h = horarioDelDia(db, barberiaId, fecha.getDay());
  if (!h) return [];
  const sillas = sillasDe(db, barberiaId).filter((s) => s.activa).length || 1;
  const abre = minutosDe(h.abre);
  const cierra = minutosDe(h.cierra);
  const salida: string[] = [];

  for (let min = abre; min + minutos <= cierra; min += 30) {
    const etiqueta = `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
    const ini = new Date(y, (m ?? 1) - 1, d ?? 1, Math.floor(min / 60), min % 60, 0, 0);
    const fin = new Date(ini.getTime() + minutos * 60_000);
    if (ini.getTime() < Date.now() + 30 * 60_000) continue;
    if (pisaDescanso(h, etiqueta, minutos)) continue;

    const ocupadas = db.citas.filter((c) => {
      if (c.barberiaId !== barberiaId) return false;
      if (c.estado === 'cancelada' || c.estado === 'no_vino') return false;
      const cIni = new Date(c.inicio).getTime();
      const servicio = db.servicios.find((s) => s.id === c.servicioId);
      const cFin = cIni + (servicio?.minutos ?? 30) * 60_000;
      return cIni < fin.getTime() && cFin > ini.getTime();
    }).length;

    if (ocupadas < sillas) salida.push(etiqueta);
  }
  return salida;
}

function textoResumen(db: Db, barberiaId: ID, datos: DatosNegocio): string {
  const r = resumenNegocio(datos);
  const lineas = [
    `Este mes llevas ${fmtEuros(r.mes.ingresos)} a tarifa, con ${r.mes.citas} citas y ${r.mes.nuevosClientes} clientes nuevos.`,
    `Hoy: ${r.hoy.citas} citas (${r.hoy.pendientes} pendientes, ${r.hoy.atendidas} atendidas). Mañana: ${r.manana.citas}.`,
    `Clientes: ${r.clientes.total}; ${r.clientes.activos30} activos en 30 días y ${r.clientes.inactivos60} sin venir más de 60.`,
  ];
  if (r.clientes.deberianVolver > 0) lineas.push(`A ${r.clientes.deberianVolver} ya les toca volver.`);
  if (r.topServicio) lineas.push(`El servicio más pedido es ${r.topServicio.nombre}, con ${r.topServicio.veces} citas.`);
  if (r.cola.esperando > 0) lineas.push(`Ahora hay ${r.cola.esperando} esperando en la cola.`);
  if (r.resenasPendientes > 0) lineas.push(`Tienes ${r.resenasPendientes} reseñas pendientes de pedir.`);
  lineas.push('Los ingresos son a precio de tarifa: la caja real todavía no se registra en JULEX.');
  return lineas.join('\n');
}

function textoAgenda(db: Db, barberiaId: ID, dia: string, titulo: string): string {
  const datos = datosDe(db, barberiaId);
  const citas = agendaEntre(datos, dia, dia, 40);
  if (!citas.length) {
    return `${titulo}: no hay ninguna cita. Es un buen hueco para recuperar clientes o revisar la semana.`;
  }
  const lineas = citas.map(
    (c) => `- ${fmtHora(c.inicio)} · ${c.cliente} · ${c.servicio} (${c.estado})`,
  );
  return `${titulo}: ${citas.length} ${citas.length === 1 ? 'cita' : 'citas'}.\n${lineas.join('\n')}`;
}

/* ------------------------------------------------------------------ */
/* Respuesta                                                           */
/* ------------------------------------------------------------------ */

export function responderLocal(entrada: EntradaLocal): RespuestaCompanero {
  const { db, barberiaId, nombre, mensaje } = entrada;
  const perfil = perfilDe(db, barberiaId);
  const barberia = db.barberias.find((b) => b.id === barberiaId)!;
  const n = normaliza(mensaje);
  const datos = datosDe(db, barberiaId);
  const ahora = new Date();

  const responder = (texto: string, acciones: AccionUI[] = []): RespuestaCompanero => ({
    respuesta: texto,
    conversacionId: null,
    estado: 'abierta',
    acciones,
  });

  if (!mensaje.trim()) return responder('Dime qué necesitas y lo miro.');

  if (/^(hola|buenas|buenos dias|buenas tardes|hey)\b/.test(n) || /que puedes hacer|qué puedes hacer|ayuda|como funcionas|cómo funcionas/.test(n)) {
    return responder(
      `Hola, ${primerNombre(nombre)}. Soy tu Compañero: puedo mirar cómo va el negocio, decirte quién está esperando, preparar una cita o llevarte a cualquier pantalla. ¿Por dónde empezamos?`,
      sugerencias(perfil),
    );
  }

  /* ------------------------- negocio ------------------------- */
  if (/como va|como ha ido|cómo va|cómo ha ido|esta semana|este mes|ingresos|balance|numeros|números/.test(n)) {
    return responder(textoResumen(db, barberiaId, datos), navegar(db, barberiaId, perfil, 'panel'));
  }

  if (/que deberia hacer hoy|qué debería hacer hoy|que hago hoy|qué hago hoy|prioridad|pendiente/.test(n)) {
    const r = resumenNegocio(datos);
    const lineas: string[] = [];
    if (r.cola.esperando) lineas.push(`Atiende la cola: hay ${r.cola.esperando} esperando.`);
    if (r.clientes.deberianVolver) lineas.push(`Recupera a ${r.clientes.deberianVolver} clientes a los que ya toca volver.`);
    if (r.manana.citas === 0) lineas.push('Mañana está vacío: llena la agenda con la lista de espera o con clientes de siempre.');
    if (r.llaveros.sinAsignar) lineas.push(`Tienes ${r.llaveros.sinAsignar} llaveros sin asignar.`);
    if (!lineas.length) lineas.push('Hoy no hay nada urgente. Revisa el panel y prepara la semana.');
    return responder(lineas.join('\n'), [
      ...navegar(db, barberiaId, perfil, 'cola'),
      ...navegar(db, barberiaId, perfil, 'panel'),
    ]);
  }

  /* ------------------------- clientes ------------------------- */
  if (/perdiendo|perdidos|sin venir|no vienen|deberia volver|debería volver|recuperar|reactivar|vuelvan/.test(n)) {
    const lista = /mas de 60|más de 60|perdidos/.test(n)
      ? clientesSinVenir(datos, 60, 8)
      : clientesQueDeberianVolver(datos, 21, 8);

    if (!lista.length) {
      return responder('Ahora mismo no hay nadie a quien ya toque volver. Buena señal.', navegar(db, barberiaId, perfil, 'clientes'));
    }

    const lineas = lista.map((c) => `- ${c.nombre}: ${c.dias} días sin venir${c.consentimiento ? '' : ' (sin permiso de promociones)'}`);
    return responder(
      `Estos son los que más tiempo llevan sin venir:\n${lineas.join('\n')}`,
      [
        ...navegar(db, barberiaId, perfil, 'clientes_inactivos'),
        ...(lista[0] ? navegar(db, barberiaId, perfil, 'cliente', { clienteId: lista[0].id }) : []),
      ],
    );
  }

  if (/cuantos clientes|cuántos clientes|fichas|directorio/.test(n)) {
    const r = resumenNegocio(datos);
    return responder(
      `Tienes ${r.clientes.total} clientes. ${r.clientes.activos30} han venido en los últimos 30 días y ${r.clientes.inactivos60} llevan más de 60 sin aparecer.`,
      navegar(db, barberiaId, perfil, 'clientes'),
    );
  }

  /* ------------------------- crear cita ------------------------- */
  const quiereCrear =
    /(crear|nueva|meter|mete|apunta|apuntar|reservar|ponme|poner|dame)/.test(n) ||
    /cita\s+(para|a)\s+/.test(n);
  if (quiereCrear && /cita|reservar|hueco/.test(n)) {
    const cliente = clienteMencionado(db, barberiaId, mensaje);
    const servicio = servicioMencionado(db, barberiaId, mensaje) ?? serviciosDe(db, barberiaId)[0];
    const dia = fechaDeTexto(n, ahora);
    const hora = horaDeTexto(mensaje);

    if (!cliente) {
      return responder(
        'Necesito saber para quién es la cita. Dime el nombre del cliente y la hora, por ejemplo: «cita para Marco mañana a las 17:00».',
        navegar(db, barberiaId, perfil, 'clientes'),
      );
    }
    if (!hora) {
      return responder(`¿A qué hora quieres la cita de ${primerNombre(cliente.nombre)}?`);
    }
    if (!servicio) return responder('No hay servicios activos. Añádelos en Ajustes → Servicios.');

    const horas = huecosLocales(db, barberiaId, dia, servicio.minutos);
    if (!horas.includes(hora)) {
      return responder(
        `Ese hueco no está libre. Para ${servicio.nombre} ese día quedan: ${horas.slice(0, 8).join(', ') || 'ninguno'}.`,
        navegar(db, barberiaId, perfil, 'agenda', { fecha: dia }),
      );
    }

    const [y, m, d] = dia.split('-').map(Number);
    const [h, min] = hora.split(':').map(Number);
    const inicio = new Date(y, (m ?? 1) - 1, d ?? 1, h, min).toISOString();
    const propuesta = nuevaPropuesta('crear_cita', `Cita para ${cliente.nombre}: ${servicio.nombre}, ${dia.split('-').reverse().join('/')} a las ${hora}.`, {
      clienteId: cliente.id,
      servicioId: servicio.id,
      inicio,
    });

    const acciones: AccionUI[] = [
      {
        tipo: 'confirmar',
        etiqueta: 'Confirmar cita',
        propuestaId: propuesta.id,
        resumen: propuesta.resumen,
        riesgo: 'medio',
      },
    ];
    return responder(`${propuesta.resumen}\nPulsa el botón y la creo.`, acciones);
  }

  /* ------------------------- agenda ------------------------- */
  if (/\bhoy\b|mi dia|mi día|agenda de hoy|que tengo hoy|qué tengo hoy|citas de hoy/.test(n)) {
    const dia = fechaDeTexto('hoy', ahora);
    return responder(textoAgenda(db, barberiaId, dia, 'Hoy'), [
      ...navegar(db, barberiaId, perfil, 'agenda', { fecha: dia }),
      ...navegar(db, barberiaId, perfil, 'agenda_nueva'),
    ]);
  }

  if (/mañana|manana/.test(n)) {
    const dia = fechaDeTexto('mañana', ahora);
    return responder(textoAgenda(db, barberiaId, dia, 'Mañana'), [
      ...navegar(db, barberiaId, perfil, 'agenda_manana', { fecha: dia }),
    ]);
  }

  if (/hueco|huecos|disponibilidad|disponible|esta tarde|esta mañana|libre/.test(n)) {
    const dia = fechaDeTexto(n, ahora);
    const servicio = servicioMencionado(db, barberiaId, n) ?? serviciosDe(db, barberiaId)[0];
    if (!servicio) return responder('No hay servicios cargados. Añádelos en Ajustes → Servicios.');
    const horas = huecosLocales(db, barberiaId, dia, servicio.minutos);
    if (!horas.length) {
      return responder(
        `No quedan huecos de ${servicio.nombre} ese día. Puedo apuntar al cliente en la lista de espera o mirar otro día.`,
        navegar(db, barberiaId, perfil, 'agenda', { fecha: dia }),
      );
    }
    return responder(
      `Huecos de ${servicio.nombre} (${servicio.minutos} min): ${horas.slice(0, 10).join(', ')}${horas.length > 10 ? '…' : ''}.`,
      navegar(db, barberiaId, perfil, 'agenda_nueva'),
    );
  }

  /* ------------------------- cola ------------------------- */
  if (/cola|siguiente|sillon|sillón|esperando|mostrador/.test(n)) {
    const esperando = db.cola
      .filter((q) => q.barberiaId === barberiaId && q.estado === 'esperando')
      .sort((a, b) => new Date(a.llegadaEn).getTime() - new Date(b.llegadaEn).getTime());
    if (!esperando.length) return responder('No hay nadie esperando ahora mismo.', navegar(db, barberiaId, perfil, 'cola'));
    const siguiente = esperando[0];
    const cliente = db.clientes.find((c) => c.id === siguiente.clienteId);
    return responder(
      `El siguiente es ${cliente?.nombre ?? 'un cliente'}. Hay ${esperando.length} esperando. Pásalo al sillón desde Cola.`,
      navegar(db, barberiaId, perfil, 'cola'),
    );
  }

  /* ------------------------- llaveros ------------------------- */
  if (/llavero|llaveros|nfc/.test(n)) {
    const propios = db.llaveros.filter((l) => l.barberiaId === barberiaId);
    const activos = propios.filter((l) => l.estado === 'activo').length;
    const libres = propios.filter((l) => l.estado === 'sin_asignar').length;
    return responder(
      `Tienes ${propios.length} llaveros: ${activos} activos y ${libres} sin asignar. Cada llavero se vincula una sola vez; si se pierde, se retira y se da otro.`,
      navegar(db, barberiaId, perfil, 'clientes'),
    );
  }

  /* ------------------------- plan ------------------------- */
  if (/cuota|suscripcion|suscripción|factura|incluye|que pago|qué pago|cuanto cuesta|cuánto cuesta|cuesta al mes/.test(n)) {
    if (perfil === 'empleado') {
      return responder('La cuota, las facturas y los complementos los lleva el dueño. Yo puedo ayudarte con la agenda, la cola y los clientes.', navegar(db, barberiaId, perfil, 'panel'));
    }
    return responder(
      `${PLAN.nombre}: ${fmtEuros(CUOTA.mensual)}/mes + IVA. Incluye ${PLAN.incluye.join('; ')}.\nComplementos: ${PLAN.complementos.join('; ')}.`,
      navegar(db, barberiaId, perfil, 'ajustes_cuota'),
    );
  }

  /* ------------------------- funciones ------------------------- */
  if (/que funciones|qué funciones|no aprovecho|aprovechar|mejoras|recomiend|qué puedo mejorar|que puedo mejorar/.test(n)) {
    if (perfil === 'empleado') {
      const r = resumenNegocio(datos);
      const ideas = [
        r.cola.esperando ? `Ahora hay ${r.cola.esperando} esperando: revisa la cola.` : 'La cola está al día.',
        r.clientes.deberianVolver ? `${r.clientes.deberianVolver} clientes ya deberían volver.` : 'No hay clientes perdidos ahora mismo.',
        'Puedes cerrar servicios desde la cola: el sello y la visita se registran solos.',
      ];
      return responder(ideas.join('\n'), navegar(db, barberiaId, perfil, 'cola'));
    }
    const ideas: string[] = [];
    const acciones: AccionUI[] = [];
    if (!barberia.googleResenaUrl) {
      ideas.push('Guarda el enlace de Google para pedir reseñas una hora después de cada visita.');
      acciones.push(...navegar(db, barberiaId, perfil, 'ajustes_avisos'));
    }
    if (!(barberia as unknown as { escaparateActivo?: boolean }).escaparateActivo) {
      ideas.push('El Escaparate (5 €/mes) te da una página pública con fotos y promociones.');
      acciones.push(...navegar(db, barberiaId, perfil, 'escaparate'));
    }
    if (!(barberia as unknown as { recepcionActiva?: boolean }).recepcionActiva) {
      ideas.push('La Recepción por WhatsApp (10 €/mes) contesta y reserva mientras trabajas.');
      acciones.push(...navegar(db, barberiaId, perfil, 'recepcion'));
    }
    const esperas = db.esperas.filter((e) => e.barberiaId === barberiaId && e.estado === 'esperando').length;
    if (esperas) ideas.push(`Hay ${esperas} personas en lista de espera: avísales si se libera un hueco.`);
    if (!ideas.length) ideas.push('Estás usando lo importante. Lo siguiente sería revisar los clientes que no vuelven.');
    return responder(ideas.join('\n'), acciones.length ? acciones : navegar(db, barberiaId, perfil, 'panel'));
  }

  /* ------------------------- navegación ------------------------- */
  if (/llevame|lleva me|llévame|abre|donde|dónde|como cambio|cómo cambio|configurar|configuro/.test(n)) {
    if (perfil === 'empleado' && /precio|ajuste|horario|equipo|factura|escaparate|recepcion|recepción/.test(n)) {
      return responder('Eso lo configura el dueño del local. Yo puedo llevarte a la agenda, la cola o los clientes.', navegar(db, barberiaId, perfil, 'panel'));
    }
    const f = buscarFunciones(mensaje, 1, perfil)[0];
    if (f?.destino) {
      return responder(
        `${f.nombre}: ${f.paraQue}\nEstá en ${f.ruta}.`,
        navegar(db, barberiaId, perfil, f.destino),
      );
    }
    if (f) {
      return responder(`${f.nombre}: ${f.paraQue}\nC���mo: ${f.como.join(' ')}`);
    }
    return responder('No encuentro esa pantalla. Dime si es de agenda, clientes, panel o ajustes.');
  }

  /* ------------------------- mensaje preparado ------------------------- */
  if (/mensaje|whatsapp|avisa|recordar|recuperar/.test(n)) {
    const cliente = clienteMencionado(db, barberiaId, mensaje);
    if (!cliente) return responder('¿Para qué cliente preparo el mensaje?');
    const texto = `Hola, ${primerNombre(cliente.nombre)}. Hace tiempo que no te vemos por ${barberia.nombre}. ¿Te guardo un hueco esta semana?`;
    const tel = cliente.telefono.replace(/\D/g, '').replace(/^0/, '34');
    return responder(`He preparado este mensaje para ${cliente.nombre}:\n\n${texto}`, [
      {
        tipo: 'whatsapp',
        etiqueta: 'Abrir WhatsApp',
        telefono: tel,
        url: `https://wa.me/${tel}?text=${encodeURIComponent(texto)}`,
        texto,
      },
      { tipo: 'copiar', etiqueta: 'Copiar el texto', texto },
    ]);
  }

  /* ------------------------- catálogo ------------------------- */
  const encontradas = buscarFunciones(mensaje, 2, perfil);
  if (encontradas.length) {
    const f = encontradas[0];
    const acciones = f.destino ? navegar(db, barberiaId, perfil, f.destino) : [];
    const problemas = f.problemas?.length
      ? `\nSi falla: ${f.problemas.map((p) => `${p.sintoma} ${p.solucion}`).join(' ')}`
      : '';
    return responder(
      `${f.nombre}: ${f.paraQue}\nCómo: ${f.como.join(' ')}${f.ruta ? `\nEstá en ${f.ruta}.` : ''}${problemas}`,
      acciones,
    );
  }

  return responder(
    'No lo tengo claro. Puedo mirar el negocio, la agenda, la cola, los clientes o los llaveros; también puedo llevarte a una pantalla. Dime cuál.',
    sugerencias(perfil),
  );
}

/* ------------------------------------------------------------------ */
/* Confirmación local                                                  */
/* ------------------------------------------------------------------ */

export async function confirmarLocal(id: string): Promise<RespuestaCompanero> {
  const p = propuestas.get(id);
  if (!p || Date.now() - p.creada > 15 * 60_000) {
    return {
      respuesta: 'Esa propuesta caducó. Vuelve a pedírmelo y la preparo otra vez.',
      conversacionId: null,
      estado: 'abierta',
      acciones: [],
    };
  }

  try {
    if (p.herramienta === 'crear_cita') {
      const cita = await crearCita({
        clienteId: String(p.payload.clienteId),
        servicioId: String(p.payload.servicioId),
        inicio: String(p.payload.inicio),
        origen: 'manual',
      });
      propuestas.delete(id);
      return {
        respuesta: `Hecho: ${p.resumen}`,
        conversacionId: null,
        estado: 'abierta',
        acciones: [
          {
            tipo: 'navegar',
            etiqueta: 'Ver la agenda',
            ruta: `/barbero/agenda?fecha=${String(cita.inicio).slice(0, 10)}`,
          },
        ],
        resultado: { cita_id: cita.id },
      };
    }

    if (p.herramienta === 'mover_cita') {
      await editarCita({
        citaId: String(p.payload.citaId),
        inicio: String(p.payload.inicio),
        servicioId: String(p.payload.servicioId),
      });
      propuestas.delete(id);
      return {
        respuesta: `Hecho: ${p.resumen}`,
        conversacionId: null,
        estado: 'abierta',
        acciones: [{ tipo: 'navegar', etiqueta: 'Ver la agenda', ruta: '/barbero/agenda' }],
      };
    }

    if (p.herramienta === 'cancelar_cita') {
      await cambiarEstadoCita(String(p.payload.citaId), 'cancelada');
      propuestas.delete(id);
      return {
        respuesta: `Hecho: ${p.resumen}`,
        conversacionId: null,
        estado: 'abierta',
        acciones: [{ tipo: 'navegar', etiqueta: 'Ver la agenda', ruta: '/barbero/agenda' }],
      };
    }

    if (p.herramienta === 'crear_cliente') {
      const cliente = await crearCliente({
        nombre: String(p.payload.nombre),
        telefono: String(p.payload.telefono ?? ''),
        comoCorta: '',
        notas: String(p.payload.notas ?? ''),
        preferencias: '',
        consentimientos: {
          datos: true,
          avisos: true,
          marketing: false,
          fidelidad: true,
          preferencias: true,
          promociones: false,
        },
      });
      propuestas.delete(id);
      return {
        respuesta: `Hecho: ${p.resumen}`,
        conversacionId: null,
        estado: 'abierta',
        acciones: [
          { tipo: 'navegar', etiqueta: 'Abrir la ficha', ruta: `/barbero/clientes/${cliente.id}` },
        ],
        resultado: { cliente_id: cliente.id },
      };
    }

    if (p.herramienta === 'anadir_cola') {
      await anadirACola(String(p.payload.clienteId), (p.payload.servicioId as string) ?? null);
      propuestas.delete(id);
      return {
        respuesta: `Hecho: ${p.resumen}`,
        conversacionId: null,
        estado: 'abierta',
        acciones: [{ tipo: 'navegar', etiqueta: 'Ver la cola', ruta: '/barbero/cola' }],
      };
    }

    if (p.herramienta === 'aplicar_recompensa') {
      await aplicarRecompensa(String(p.payload.clienteId));
      propuestas.delete(id);
      return {
        respuesta: `Hecho: ${p.resumen}`,
        conversacionId: null,
        estado: 'abierta',
        acciones: [{ tipo: 'navegar', etiqueta: 'Ver clientes', ruta: '/barbero/clientes' }],
      };
    }

    if (p.herramienta === 'vincular_llavero') {
      await asignarLlavero(String(p.payload.token), String(p.payload.clienteId));
      propuestas.delete(id);
      return {
        respuesta: `Hecho: ${p.resumen}`,
        conversacionId: null,
        estado: 'abierta',
        acciones: [{ tipo: 'navegar', etiqueta: 'Ver clientes', ruta: '/barbero/clientes' }],
      };
    }

    return {
      respuesta: 'Esa acción todavía no se puede ejecutar en la demo.',
      conversacionId: null,
      estado: 'abierta',
      acciones: [],
    };
  } catch (e) {
    return {
      respuesta: `No se pudo: ${e instanceof Error ? e.message : 'error'}. No ha cambiado nada.`,
      conversacionId: null,
      estado: 'abierta',
      acciones: [],
    };
  }
}

/** Crea una propuesta local (para pruebas y para la demo). */
export function proponerLocal(
  herramienta: string,
  resumen: string,
  payload: Record<string, unknown>,
): { id: string; resumen: string } {
  const p = nuevaPropuesta(herramienta, resumen, payload);
  return { id: p.id, resumen: p.resumen };
}

export { registrarMensaje };
