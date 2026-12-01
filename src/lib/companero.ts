import type { Cita, Cliente, Db, Mensaje, Visita } from './types';
import { addDays, fmtHora, primerNombre, startOfDay } from './format';

/**
 * El compañero de trabajo.
 *
 * No inventa: mira las citas, las visitas, los mensajes ya enviados y los
 * permisos del cliente, y propone lo que toca hoy. Todo lo que sugiere se
 * puede comprobar en los datos del local.
 */

export type TipoSugerencia = 'recordatorio' | 'hueco' | 'reactivacion' | 'resena' | 'cumple';

export interface Sugerencia {
  id: string;
  tipo: TipoSugerencia;
  /** Lo que lee el profesional. */
  titulo: string;
  texto: string;
  /** Lo que se le manda al cliente. */
  mensaje: string;
  /** Tipo del mensaje en `mensajes_log`. */
  tipoMensaje: 'aviso_turno' | 'reactivacion' | 'resena';
  cliente: Cliente;
  citaId?: string;
  inicio?: string;
}

export interface Impacto {
  recordatorios: number;
  huecosOfrecidos: number;
  huecosOcupados: number;
  recuperados: number;
  resenas: number;
  facturacion: number;
  mensajes: number;
}

export interface Resumen {
  saludo: string;
  briefing: string;
  sugerencias: Sugerencia[];
  impacto: Impacto;
}

const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

function inicioDia(d: Date): number {
  return startOfDay(d).getTime();
}

function diasEntre(desde: string, hasta: Date): number {
  return Math.round((inicioDia(hasta) - inicioDia(new Date(desde))) / 86_400_000);
}

function esMismoDia(a: Date, b: Date): boolean {
  return inicioDia(a) === inicioDia(b);
}

function etiquetaDia(d: Date): string {
  const hoy = new Date();
  if (esMismoDia(d, hoy)) return 'hoy';
  if (esMismoDia(d, addDays(hoy, 1))) return 'mañana';
  return `el ${DIAS[d.getDay()]} ${d.getDate()} de ${d.toLocaleDateString('es-ES', { month: 'long' })}`;
}

function telefonoWa(t: string): string {
  const n = t.replace(/\D/g, '');
  if (!n) return '';
  return n.startsWith('34') ? n : `34${n}`;
}

function enlaceTarjeta(c: Cliente): string {
  const base = typeof window !== 'undefined' ? window.location.origin : 'https://julex.app';
  return `${base}/c/${c.tokenPublico}`;
}

function visitasDe(db: Db, c: Cliente): Visita[] {
  return db.visitas
    .filter((v) => v.clienteId === c.id)
    .sort((a, b) => new Date(a.fecha).getTime() - new Date(b.fecha).getTime());
}

function ultimaVisita(db: Db, c: Cliente): string | null {
  const v = visitasDe(db, c);
  return v.length ? v[v.length - 1].fecha : null;
}

/** Días entre visitas, de media. Null si no hay historial suficiente. */
function intervaloMedio(db: Db, c: Cliente): number | null {
  const v = visitasDe(db, c);
  if (v.length < 2) return null;
  const dif = (new Date(v[v.length - 1].fecha).getTime() - new Date(v[0].fecha).getTime()) / 86_400_000;
  return dif / (v.length - 1);
}

function tieneCitaFutura(db: Db, c: Cliente, ahora: Date): boolean {
  return db.citas.some(
    (x) =>
      x.clienteId === c.id &&
      (x.estado === 'pendiente' || x.estado === 'confirmada') &&
      new Date(x.inicio).getTime() >= ahora.getTime(),
  );
}

function mensajeReciente(
  mensajes: Mensaje[],
  clienteId: string,
  motivo: string,
  dias: number,
  ahora: Date,
): boolean {
  const limite = addDays(ahora, -dias).getTime();
  return mensajes.some(
    (m) =>
      m.clienteId === clienteId &&
      m.motivo === motivo &&
      new Date(m.fecha).getTime() >= limite,
  );
}

function citaDe(db: Db, id: string): Cita | undefined {
  return db.citas.find((c) => c.id === id);
}

function servicioDe(db: Db, cita: Cita | undefined): string {
  if (!cita) return 'tu cita';
  return nombreServicio(db, cita.servicioId);
}

function nombreServicio(db: Db, servicioId: string | null | undefined): string {
  return db.servicios.find((s) => s.id === servicioId)?.nombre ?? 'tu cita';
}

/** «cada 3 semanas» o «cada 12 días», según su ritmo real. */
function textoIntervalo(db: Db, cl: Cliente): string {
  const media = intervaloMedio(db, cl);
  if (!media || media < 1) return 'de vez en cuando';
  if (media >= 14) return `cada ${Math.round(media / 7)} semanas`;
  return `cada ${Math.round(media)} días`;
}

function clienteDe(db: Db, id: string): Cliente | undefined {
  return db.clientes.find((c) => c.id === id);
}

/** Saludo según la hora, con el nombre del profesional si lo hay. */
function saludo(ahora: Date, nombre: string | null): string {
  const h = ahora.getHours();
  const base = h < 13 ? 'Buenos días' : h < 20 ? 'Buenas tardes' : 'Buenas noches';
  return nombre ? `${base}, ${nombre}.` : `${base}.`;
}

export function resumenCompanero(
  db: Db,
  barberiaId: string,
  mensajes: Mensaje[],
  resenas: { cliente_id: string; enviada_en: string | null }[],
  ahora = new Date(),
): Resumen {
  const barberia = db.barberias.find((b) => b.id === barberiaId);
  const profesional = db.barberos.find((b) => b.barberiaId === barberiaId)?.nombre ?? null;
  const local = barberia?.nombre ?? 'tu negocio';
  const clientes = db.clientes.filter((c) => c.barberiaId === barberiaId);
  const citas = db.citas.filter((c) => c.barberiaId === barberiaId);
  const avisos = mensajes.filter((m) => m.barberiaId === barberiaId);

  const manana = addDays(ahora, 1);
  const citasManana = citas
    .filter(
      (c) =>
        (c.estado === 'pendiente' || c.estado === 'confirmada') &&
        esMismoDia(new Date(c.inicio), manana),
    )
    .sort((a, b) => new Date(a.inicio).getTime() - new Date(b.inicio).getTime());

  const proximas72 = citas.filter(
    (c) =>
      (c.estado === 'pendiente' || c.estado === 'confirmada') &&
      new Date(c.inicio).getTime() >= ahora.getTime() &&
      new Date(c.inicio).getTime() <= addDays(ahora, 3).getTime(),
  );

  const canceladas = citas
    .filter(
      (c) =>
        c.estado === 'cancelada' &&
        new Date(c.inicio).getTime() >= ahora.getTime() &&
        new Date(c.inicio).getTime() <= addDays(ahora, 7).getTime(),
    )
    .sort((a, b) => new Date(a.inicio).getTime() - new Date(b.inicio).getTime());

  const sugerencias: Sugerencia[] = [];

  // 1. Reseñas de las visitas de las últimas 24 horas.
  if (barberia?.googleResenaUrl) {
    const recientes = db.visitas
      .filter((v) => {
        if (v.barberiaId !== barberiaId) return false;
        const horas = (ahora.getTime() - new Date(v.fecha).getTime()) / 3_600_000;
        // Ni antes de una hora (aún está saliendo) ni después de 48.
        return horas >= 1 && horas <= 48;
      })
      .sort((a, b) => new Date(b.fecha).getTime() - new Date(a.fecha).getTime());
    for (const v of recientes) {
      const c = clienteDe(db, v.clienteId);
      if (!c || !c.consentimientos.avisos) continue;
      if (mensajeReciente(avisos, c.id, 'resena', 90, ahora)) continue;
      const horas = Math.floor((ahora.getTime() - new Date(v.fecha).getTime()) / 3_600_000);
      sugerencias.push({
        id: `resena-${v.id}`,
        tipo: 'resena',
        titulo: `${primerNombre(c.nombre)} terminó su cita ${horas < 2 ? 'hace una hora' : `hace ${horas} horas`}.`,
        texto: `Ha sido ${nombreServicio(db, v.servicioId)}. Es el momento de pedirle la reseña.`,
        mensaje: `Hola, ${primerNombre(c.nombre)}. Gracias por tu visita a ${local}. Si te ha gustado, ¿nos dejas una reseña? Nos ayuda mucho: ${barberia.googleResenaUrl}`,
        tipoMensaje: 'resena',
        cliente: c,
      });
    }
  }

  // 2. Recordatorios de mañana.
  for (const c of citasManana) {
    const cl = clienteDe(db, c.clienteId);
    if (!cl || !cl.consentimientos.avisos) continue;
    if (mensajeReciente(avisos, cl.id, 'recordatorio', 2, ahora)) continue;
    const hora = fmtHora(c.inicio);
    sugerencias.push({
      id: `recordatorio-${c.id}`,
      tipo: 'recordatorio',
      titulo: `${primerNombre(cl.nombre)}, mañana a las ${hora}.`,
      texto: `${servicioDe(db, c)}. Te preparo el recordatorio; si no puede, avisará y liberas el hueco.`,
      mensaje: `Hola, ${primerNombre(cl.nombre)}. Te recuerdo tu cita de mañana a las ${hora} en ${local}. Si no puedes, avísame y lo movemos.`,
      tipoMensaje: 'aviso_turno',
      cliente: cl,
      citaId: c.id,
      inicio: c.inicio,
    });
  }

  // 3. Huecos por cancelación, con clientes a los que les encaja.
  for (const c of canceladas) {
    const candidatos = clientes
      .filter((cl) => {
        if (!cl.consentimientos.marketing && !cl.consentimientos.promociones) return false;
        if (tieneCitaFutura(db, cl, ahora)) return false;
        const ult = ultimaVisita(db, cl);
        if (!ult) return false;
        const dias = diasEntre(ult, ahora);
        const media = intervaloMedio(db, cl);
        const toca = media ? dias >= media * 0.8 : dias >= 21;
        return toca && !mensajeReciente(avisos, cl.id, 'hueco', 3, ahora);
      })
      .sort((a, b) => {
        const ua = ultimaVisita(db, a);
        const ub = ultimaVisita(db, b);
        return (ua ? diasEntre(ua, ahora) : 0) - (ub ? diasEntre(ub, ahora) : 0);
      })
      .slice(0, 3);

    if (!candidatos.length) continue;
    const cl = candidatos[0];
    const hora = fmtHora(c.inicio);
    sugerencias.push({
      id: `hueco-${c.id}`,
      tipo: 'hueco',
      titulo: `Se ha liberado un hueco ${etiquetaDia(new Date(c.inicio))} a las ${hora}.`,
      texto: `Hay ${candidatos.length} ${candidatos.length === 1 ? 'cliente al que le encaja' : 'clientes a los que les encaja'}. Empieza por ${primerNombre(cl.nombre)}.`,
      mensaje: `Hola, ${primerNombre(cl.nombre)}. Se ha liberado un hueco ${etiquetaDia(new Date(c.inicio))} a las ${hora} en ${local}. ¿Te guardo ese rato? Puedes verlo y pedirlo aquí: ${enlaceTarjeta(cl)}`,
      tipoMensaje: 'reactivacion',
      cliente: cl,
      inicio: c.inicio,
    });
  }

  // 4. Clientes a los que ya toca volver.
  const recuperables = clientes
    .filter((cl) => {
      if (!cl.consentimientos.marketing) return false;
      if (tieneCitaFutura(db, cl, ahora)) return false;
      const ult = ultimaVisita(db, cl);
      if (!ult) return false;
      const dias = diasEntre(ult, ahora);
      const media = intervaloMedio(db, cl);
      return (media ? dias >= Math.max(21, media * 1.6) : dias >= 45) && dias <= 365;
    })
    .sort((a, b) => {
      const ua = ultimaVisita(db, a);
      const ub = ultimaVisita(db, b);
      return (ua ? diasEntre(ua, ahora) : 0) - (ub ? diasEntre(ub, ahora) : 0);
    })
    .slice(0, 4);

  for (const cl of recuperables) {
    if (mensajeReciente(avisos, cl.id, 'reactivacion', 30, ahora)) continue;
    const ult = ultimaVisita(db, cl);
    const dias = ult ? diasEntre(ult, ahora) : 0;
    sugerencias.push({
      id: `reactivacion-${cl.id}`,
      tipo: 'reactivacion',
      titulo: `${primerNombre(cl.nombre)} lleva ${dias} días sin venir.`,
      texto: `Antes venía ${textoIntervalo(db, cl)}. Un mensaje suyo, sin descuentos, suele bastar.`,
      mensaje: `Hola, ${primerNombre(cl.nombre)}. Hace tiempo que no te vemos por ${local} y me acuerdo de ti. ¿Te guardo un hueco esta semana? Puedes pedirlo aquí: ${enlaceTarjeta(cl)}`,
      tipoMensaje: 'reactivacion',
      cliente: cl,
    });
  }

  // 5. Cumpleaños.
  for (const cl of clientes) {
    if (!cl.cumple || !cl.consentimientos.marketing) continue;
    const [mes, dia] = cl.cumple.slice(5, 10).split('-').map(Number);
    if (!mes || !dia) continue;
    const esteAno = new Date(ahora.getFullYear(), mes - 1, dia);
    let dias = Math.round((inicioDia(esteAno) - inicioDia(ahora)) / 86_400_000);
    if (dias < 0) dias += 365;
    if (dias > 7) continue;
    if (mensajeReciente(avisos, cl.id, 'cumple', 300, ahora)) continue;
    sugerencias.push({
      id: `cumple-${cl.id}`,
      tipo: 'cumple',
      titulo: `El cumpleaños de ${primerNombre(cl.nombre)} es ${dias === 0 ? 'hoy' : `en ${dias} días`}.`,
      texto: 'Un mensaje corto, sin oferta, es el que mejor sienta.',
      mensaje: `¡Felicidades, ${primerNombre(cl.nombre)}! Que tengas un gran día. Cuando quieras, aquí estamos. — ${local}`,
      tipoMensaje: 'reactivacion',
      cliente: cl,
    });
  }

  const orden: Record<TipoSugerencia, number> = {
    resena: 10,
    recordatorio: 15,
    hueco: 20,
    reactivacion: 30,
    cumple: 40,
  };
  sugerencias.sort((a, b) => orden[a.tipo] - orden[b.tipo]);

  const partes: string[] = [];
  if (citasManana.length) {
    partes.push(
      `Mañana tienes ${citasManana.length} ${citasManana.length === 1 ? 'cita' : 'citas'}`,
    );
  }
  if (proximas72.length && !citasManana.length) {
    partes.push(`En las próximas 72 horas tienes ${proximas72.length} citas`);
  }
  if (canceladas.length) {
    partes.push(
      `${canceladas.length} ${canceladas.length === 1 ? 'hueco libre' : 'huecos libres'} por cancelación`,
    );
  }
  if (recuperables.length) {
    partes.push(
      `${recuperables.length} ${recuperables.length === 1 ? 'cliente al que ya toca' : 'clientes a los que ya toca'} volver`,
    );
  }
  const briefing = partes.length
    ? `${partes.join('. ')}.`
    : 'Hoy no hay nada urgente. Si quieres, revisamos juntos la semana.';

  const impacto = calcularImpacto(db, barberiaId, mensajes, resenas, ahora);

  return {
    saludo: saludo(ahora, profesional ? primerNombre(profesional) : null),
    briefing,
    sugerencias,
    impacto,
  };
}

/** Resultados de los últimos 30 días, con reglas explícitas y conservadoras. */
export function calcularImpacto(
  db: Db,
  barberiaId: string,
  mensajes: Mensaje[],
  resenas: { cliente_id: string; enviada_en: string | null }[],
  ahora = new Date(),
): Impacto {
  const desde = addDays(ahora, -30).getTime();
  const propios = mensajes.filter(
    (m) => m.barberiaId === barberiaId && new Date(m.fecha).getTime() >= desde,
  );
  const visitas = db.visitas.filter((v) => v.barberiaId === barberiaId);

  const recordatorios = propios.filter((m) => m.motivo === 'recordatorio').length;
  const huecos = propios.filter((m) => m.motivo === 'hueco');

  const huecosOcupados = huecos.filter((m) =>
    db.citas.some(
      (c) =>
        c.clienteId === m.clienteId &&
        c.estado !== 'cancelada' &&
        m.inicio &&
        Math.abs(new Date(c.inicio).getTime() - new Date(m.inicio).getTime()) < 60_000,
    ),
  ).length;

  const recuperados = new Set<string>();
  let facturacion = 0;
  for (const m of propios.filter((x) => x.motivo === 'reactivacion')) {
    const despues = visitas.filter(
      (v) => v.clienteId === m.clienteId && new Date(v.fecha).getTime() >= new Date(m.fecha).getTime(),
    );
    if (!despues.length) continue;
    recuperados.add(m.clienteId);
    facturacion += despues.reduce((s, v) => s + v.precio, 0);
  }

  const resenasConseguidas = propios.filter((m) => m.motivo === 'resena').filter((m) =>
    resenas.some(
      (r) =>
        r.cliente_id === m.clienteId &&
        r.enviada_en &&
        new Date(r.enviada_en).getTime() >= new Date(m.fecha).getTime(),
    ),
  ).length;

  return {
    recordatorios,
    huecosOfrecidos: huecos.length,
    huecosOcupados,
    recuperados: recuperados.size,
    resenas: resenasConseguidas,
    facturacion,
    mensajes: propios.length,
  };
}

/** Enlace de WhatsApp con el mensaje ya escrito; sale del número del local. */
export function enlaceWhatsappTelefono(telefono: string, mensaje: string): string {
  const tel = telefonoWa(telefono);
  return tel ? `https://wa.me/${tel}?text=${encodeURIComponent(mensaje)}` : '';
}

export function enlaceWhatsapp(cliente: Cliente, mensaje: string): string {
  return enlaceWhatsappTelefono(cliente.telefono, mensaje);
}
