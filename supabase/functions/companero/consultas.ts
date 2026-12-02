// JULEX · cálculos del negocio, sin base de datos y sin IA
//
// Estas funciones reciben datos ya filtrados por el local y devuelven
// cifras y conclusiones comprobables. Las usa el modo demo del navegador
// y las pruebas; el servidor hace las mismas cuentas en SQL para no
// arrastrar toda la base de datos en cada turno.

export type EstadoCitaCompanero =
  | 'pendiente'
  | 'confirmada'
  | 'atendida'
  | 'no_vino'
  | 'cancelada';

export interface ClienteCompanero {
  id: string;
  nombre: string;
  telefono: string;
  creadoEn: string;
  cumple?: string | null;
  consentimientos?: {
    avisos?: boolean;
    marketing?: boolean;
    promociones?: boolean;
    fidelidad?: boolean;
  };
}

export interface CitaCompanero {
  id: string;
  clienteId: string;
  servicioId: string;
  inicio: string;
  estado: EstadoCitaCompanero;
  barberoId?: string | null;
  sillaId?: string | null;
  origen?: string;
}

export interface ServicioCompanero {
  id: string;
  nombre: string;
  precio: number;
  minutos: number;
  activo?: boolean;
}

export interface VisitaCompanero {
  id: string;
  clienteId: string;
  servicioId: string;
  fecha: string;
  precio: number;
}

export interface LlaveroCompanero {
  id: string;
  estado: 'sin_asignar' | 'activo' | 'retirado';
  clienteId?: string | null;
  codigoCorto?: string;
}

export interface ColaCompanero {
  id: string;
  clienteId: string;
  estado: 'esperando' | 'sillon' | 'terminado' | 'no_vino';
  llegadaEn: string;
}

export interface EsperaCompanero {
  id: string;
  nombre: string;
  estado: string;
  servicioId?: string | null;
  desde?: string;
  hasta?: string | null;
}

export interface DatosNegocio {
  ahora?: Date;
  zona?: string;
  barberos?: { id: string; nombre: string; rol?: string }[];
  clientes: ClienteCompanero[];
  citas: CitaCompanero[];
  servicios: ServicioCompanero[];
  visitas: VisitaCompanero[];
  llaveros?: LlaveroCompanero[];
  cola?: ColaCompanero[];
  esperas?: EsperaCompanero[];
  resenasPendientes?: number;
}

export interface ResumenNegocio {
  hoy: { citas: number; atendidas: number; pendientes: number; noVino: number };
  manana: { citas: number };
  semana: { citas: number; ingresos: number };
  mes: { citas: number; ingresos: number; nuevosClientes: number };
  clientes: { total: number; activos30: number; inactivos60: number; deberianVolver: number };
  llaveros: { total: number; activos: number; sinAsignar: number };
  cola: { esperando: number; enSillon: number };
  esperas: number;
  resenasPendientes: number;
  topServicio: { nombre: string; veces: number } | null;
  topDia: { dia: string; citas: number } | null;
  topEmpleado: { nombre: string; citas: number } | null;
}

export interface ClienteInactivo {
  id: string;
  nombre: string;
  telefono: string;
  dias: number;
  ultimaVisita: string | null;
  citasFuturas: number;
  consentimiento: boolean;
}

export interface CitaAgenda {
  id: string;
  inicio: string;
  estado: EstadoCitaCompanero;
  cliente: string;
  clienteId: string;
  servicio: string;
  minutos: number;
  precio: number;
  barbero?: string | null;
  sillaId?: string | null;
}

const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

function zonaDe(datos: DatosNegocio): string {
  return datos.zona ?? 'Europe/Madrid';
}

/** Día natural en la zona del local, como AAAA-MM-DD. */
export function diaEnZona(instante: string | Date, zona = 'Europe/Madrid'): string {
  const d = typeof instante === 'string' ? new Date(instante) : instante;
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: zona,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

/** Hora local HH:mm en la zona del local. */
export function horaEnZona(instante: string | Date, zona = 'Europe/Madrid'): string {
  const d = typeof instante === 'string' ? new Date(instante) : instante;
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: zona,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(d);
}

function sumarDias(dia: string, dias: number): string {
  const d = new Date(`${dia}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

function inicioSemana(dia: string): string {
  const d = new Date(`${dia}T12:00:00Z`);
  const offset = (d.getUTCDay() + 6) % 7; // lunes = 0
  d.setUTCDate(d.getUTCDate() - offset);
  return d.toISOString().slice(0, 10);
}

function diasEntre(a: string, b: string): number {
  return Math.round((new Date(`${b}T12:00:00Z`).getTime() - new Date(`${a}T12:00:00Z`).getTime()) / 86_400_000);
}

function etiquetaDia(dia: string): string {
  const [y, m, d] = dia.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString('es-ES', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  });
}

function activa(c: CitaCompanero): boolean {
  return c.estado === 'pendiente' || c.estado === 'confirmada';
}

/** Media de días entre visitas; null si no hay historial suficiente. */
export function intervaloMedio(visitas: VisitaCompanero[]): number | null {
  if (visitas.length < 2) return null;
  const fechas = visitas
    .map((v) => new Date(v.fecha).getTime())
    .sort((a, b) => a - b);
  const dif = (fechas[fechas.length - 1] - fechas[0]) / 86_400_000;
  return dif / (fechas.length - 1);
}

export function ultimaVisita(visitas: VisitaCompanero[], clienteId: string): string | null {
  const suyas = visitas
    .filter((v) => v.clienteId === clienteId)
    .sort((a, b) => new Date(b.fecha).getTime() - new Date(a.fecha).getTime());
  return suyas[0]?.fecha ?? null;
}

export function resumenNegocio(datos: DatosNegocio): ResumenNegocio {
  const ahora = datos.ahora ?? new Date();
  const zona = zonaDe(datos);
  const hoy = diaEnZona(ahora, zona);
  const manana = sumarDias(hoy, 1);
  const lunes = inicioSemana(hoy);
  const mes = hoy.slice(0, 7);
  const citasActivas = datos.citas.filter(activa);

  const citasHoy = datos.citas.filter((c) => diaEnZona(c.inicio, zona) === hoy);
  const citasManana = citasActivas.filter((c) => diaEnZona(c.inicio, zona) === manana);

  const ingresosEntre = (desde: string, hasta: string) =>
    datos.visitas
      .filter((v) => {
        const d = diaEnZona(v.fecha, zona);
        return d >= desde && d <= hasta;
      })
      .reduce((s, v) => s + v.precio, 0);

  const finSemana = sumarDias(lunes, 6);
  const ingresosSemana = ingresosEntre(lunes, finSemana);
  const ingresosMes = ingresosEntre(`${mes}-01`, hoy);

  const citasMes = citasActivas.filter((c) => diaEnZona(c.inicio, zona).startsWith(mes));
  const nuevosMes = datos.clientes.filter((c) => diaEnZona(c.creadoEn, zona).startsWith(mes));

  const ultimaPorCliente = new Map<string, string>();
  for (const v of datos.visitas) {
    const anterior = ultimaPorCliente.get(v.clienteId);
    if (!anterior || new Date(v.fecha).getTime() > new Date(anterior).getTime()) {
      ultimaPorCliente.set(v.clienteId, v.fecha);
    }
  }

  const activos30 = datos.clientes.filter((c) => {
    const u = ultimaPorCliente.get(c.id);
    if (!u) return false;
    return diasEntre(diaEnZona(u, zona), hoy) <= 30;
  }).length;

  const inactivos60 = datos.clientes.filter((c) => {
    const u = ultimaPorCliente.get(c.id);
    if (!u) return false;
    return diasEntre(diaEnZona(u, zona), hoy) > 60;
  }).length;

  const deberianVolver = clientesQueDeberianVolver(datos, 21, 999).length;

  const llaveros = datos.llaveros ?? [];
  const cola = datos.cola ?? [];

  const porServicio = new Map<string, number>();
  for (const c of citasMes) porServicio.set(c.servicioId, (porServicio.get(c.servicioId) ?? 0) + 1);
  const topServicioId = [...porServicio.entries()].sort((a, b) => b[1] - a[1])[0];
  const topServicio = topServicioId
    ? {
        nombre:
          datos.servicios.find((s) => s.id === topServicioId[0])?.nombre ?? 'Servicio',
        veces: topServicioId[1],
      }
    : null;

  const porDia = new Map<string, number>();
  for (const c of citasActivas) {
    const d = diaEnZona(c.inicio, zona);
    if (d >= sumarDias(hoy, -28) && d <= hoy) porDia.set(d, (porDia.get(d) ?? 0) + 1);
  }
  const topDiaId = [...porDia.entries()].sort((a, b) => b[1] - a[1])[0];
  const topDia = topDiaId ? { dia: etiquetaDia(topDiaId[0]), citas: topDiaId[1] } : null;

  const porEmpleado = new Map<string, number>();
  for (const c of citasMes) {
    if (c.barberoId) porEmpleado.set(c.barberoId, (porEmpleado.get(c.barberoId) ?? 0) + 1);
  }
  const topEmpleadoId = [...porEmpleado.entries()].sort((a, b) => b[1] - a[1])[0];
  const topEmpleado = topEmpleadoId
    ? {
        nombre:
          (datos.barberos ?? []).find((b) => b.id === topEmpleadoId[0])?.nombre ?? 'Profesional',
        citas: topEmpleadoId[1],
      }
    : null;

  return {
    hoy: {
      citas: citasHoy.length,
      atendidas: citasHoy.filter((c) => c.estado === 'atendida').length,
      pendientes: citasHoy.filter((c) => c.estado === 'pendiente').length,
      noVino: citasHoy.filter((c) => c.estado === 'no_vino').length,
    },
    manana: { citas: citasManana.length },
    semana: { citas: citasActivas.filter((c) => {
      const d = diaEnZona(c.inicio, zona);
      return d >= lunes && d <= finSemana;
    }).length, ingresos: ingresosSemana },
    mes: { citas: citasMes.length, ingresos: ingresosMes, nuevosClientes: nuevosMes.length },
    clientes: { total: datos.clientes.length, activos30, inactivos60, deberianVolver },
    llaveros: {
      total: llaveros.length,
      activos: llaveros.filter((l) => l.estado === 'activo').length,
      sinAsignar: llaveros.filter((l) => l.estado === 'sin_asignar').length,
    },
    cola: {
      esperando: cola.filter((q) => q.estado === 'esperando').length,
      enSillon: cola.filter((q) => q.estado === 'sillon').length,
    },
    esperas: (datos.esperas ?? []).filter((e) => e.estado === 'esperando' || e.estado === 'ofrecido').length,
    resenasPendientes: datos.resenasPendientes ?? 0,
    topServicio,
    topDia,
    topEmpleado,
  };
}

/**
 * Clientes a los que ya toca volver: sin cita futura y por encima de su
 * ritmo habitual (o de un mínimo prudente). No es una predicción: es una
 * regla explícita sobre datos reales.
 */
export function clientesQueDeberianVolver(
  datos: DatosNegocio,
  minimoDias = 21,
  limite = 10,
): ClienteInactivo[] {
  const ahora = datos.ahora ?? new Date();
  const zona = zonaDe(datos);
  const hoy = diaEnZona(ahora, zona);
  const salida: ClienteInactivo[] = [];

  for (const cliente of datos.clientes) {
    const suyas = datos.visitas.filter((v) => v.clienteId === cliente.id);
    if (!suyas.length) continue;
    const citasFuturas = datos.citas.filter(
      (c) =>
        c.clienteId === cliente.id &&
        activa(c) &&
        new Date(c.inicio).getTime() >= ahora.getTime(),
    ).length;
    if (citasFuturas > 0) continue;

    const ultima = ultimaVisita(suyas, cliente.id);
    if (!ultima) continue;
    const dias = diasEntre(diaEnZona(ultima, zona), hoy);
    const media = intervaloMedio(suyas);
    const toca = media ? dias >= Math.max(minimoDias, media * 1.6) : dias >= Math.max(minimoDias, 45);
    if (!toca) continue;

    salida.push({
      id: cliente.id,
      nombre: cliente.nombre,
      telefono: cliente.telefono,
      dias,
      ultimaVisita: ultima,
      citasFuturas,
      consentimiento: Boolean(
        cliente.consentimientos?.marketing || cliente.consentimientos?.promociones,
      ),
    });
  }

  return salida.sort((a, b) => b.dias - a.dias).slice(0, limite);
}

/** Clientes sin venir más de N días, tengan o no cita futura. */
export function clientesSinVenir(
  datos: DatosNegocio,
  diasMinimos = 60,
  limite = 20,
): ClienteInactivo[] {
  const ahora = datos.ahora ?? new Date();
  const zona = zonaDe(datos);
  const hoy = diaEnZona(ahora, zona);
  const salida: ClienteInactivo[] = [];

  for (const cliente of datos.clientes) {
    const ultima = ultimaVisita(datos.visitas, cliente.id);
    if (!ultima) continue;
    const dias = diasEntre(diaEnZona(ultima, zona), hoy);
    if (dias <= diasMinimos) continue;

    salida.push({
      id: cliente.id,
      nombre: cliente.nombre,
      telefono: cliente.telefono,
      dias,
      ultimaVisita: ultima,
      citasFuturas: datos.citas.filter(
        (c) =>
          c.clienteId === cliente.id &&
          activa(c) &&
          new Date(c.inicio).getTime() >= ahora.getTime(),
      ).length,
      consentimiento: Boolean(
        cliente.consentimientos?.marketing || cliente.consentimientos?.promociones,
      ),
    });
  }

  return salida.sort((a, b) => b.dias - a.dias).slice(0, limite);
}

/** Agenda entre dos días, en orden. */
export function agendaEntre(
  datos: DatosNegocio,
  desde: string,
  hasta: string,
  limite = 30,
): CitaAgenda[] {
  const zona = zonaDe(datos);
  return datos.citas
    .filter((c) => {
      const d = diaEnZona(c.inicio, zona);
      return d >= desde && d <= hasta && c.estado !== 'cancelada';
    })
    .sort((a, b) => new Date(a.inicio).getTime() - new Date(b.inicio).getTime())
    .slice(0, limite)
    .map((c) => {
      const servicio = datos.servicios.find((s) => s.id === c.servicioId);
      const cliente = datos.clientes.find((x) => x.id === c.clienteId);
      return {
        id: c.id,
        inicio: c.inicio,
        estado: c.estado,
        cliente: cliente?.nombre ?? 'Cliente',
        clienteId: c.clienteId,
        servicio: servicio?.nombre ?? 'Servicio',
        minutos: servicio?.minutos ?? 30,
        precio: servicio?.precio ?? 0,
        barbero: (datos.barberos ?? []).find((b) => b.id === c.barberoId)?.nombre ?? null,
        sillaId: c.sillaId ?? null,
      };
    });
}

/** Clientes que encajan en un hueco, por consentimiento y sin cita. */
export function candidatosParaHueco(datos: DatosNegocio, limite = 5): ClienteInactivo[] {
  return clientesQueDeberianVolver(datos, 14, 100)
    .filter((c) => c.consentimiento)
    .slice(0, limite);
}

/** Conclusiones cortas y accionables, todas con su dato detrás. */
export function conclusiones(datos: DatosNegocio): string[] {
  const resumen = resumenNegocio(datos);
  const frases: string[] = [];

  if (resumen.manana.citas === 0) {
    frases.push('Mañana no hay ninguna cita: es el mejor momento para llenar la agenda.');
  } else {
    frases.push(`Mañana hay ${resumen.manana.citas} ${resumen.manana.citas === 1 ? 'cita' : 'citas'}.`);
  }

  if (resumen.clientes.deberianVolver > 0) {
    frases.push(
      `Hay ${resumen.clientes.deberianVolver} ${resumen.clientes.deberianVolver === 1 ? 'cliente al que ya toca volver' : 'clientes a los que ya toca volver'}.`,
    );
  }

  if (resumen.cola.esperando > 0) {
    frases.push(`Ahora mismo hay ${resumen.cola.esperando} esperando en la cola.`);
  }

  if (resumen.llaveros.sinAsignar > 0) {
    frases.push(
      `Tienes ${resumen.llaveros.sinAsignar} ${resumen.llaveros.sinAsignar === 1 ? 'llavero sin asignar' : 'llaveros sin asignar'}.`,
    );
  }

  if (resumen.topServicio) {
    frases.push(
      `El servicio más pedido del mes es ${resumen.topServicio.nombre} (${resumen.topServicio.veces} veces).`,
    );
  }

  if (resumen.resenasPendientes > 0) {
    frases.push(
      `Hay ${resumen.resenasPendientes} ${resumen.resenasPendientes === 1 ? 'reseña pendiente' : 'reseñas pendientes'} de pedir.`,
    );
  }

  return frases;
}
