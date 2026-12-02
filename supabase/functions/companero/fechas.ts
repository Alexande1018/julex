// JULEX · fechas del Compañero, en la zona del local
//
// Nada de `new Date(año, mes, día)`: eso usa la zona del dispositivo y un
// local en Canarias vería otra hora. Aquí se construye el instante con la
// zona IANA del establecimiento.

export function instanteEnZona(fecha: string, hora: string, zona = 'Europe/Madrid'): Date {
  const [y, m, d] = fecha.split('-').map(Number);
  const [h = 0, min = 0] = hora.split(':').map(Number);
  const utc = Date.UTC(y, (m ?? 1) - 1, d ?? 1, h, min, 0, 0);

  const formato = new Intl.DateTimeFormat('en-US', {
    timeZone: zona,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const partes = Object.fromEntries(
    formato.formatToParts(new Date(utc)).map((p) => [p.type, p.value]),
  );
  const comoUtc = Date.UTC(
    Number(partes.year),
    Number(partes.month) - 1,
    Number(partes.day),
    Number(partes.hour),
    Number(partes.minute),
    Number(partes.second),
  );
  return new Date(utc - (comoUtc - utc));
}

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

export function horaEnZona(instante: string | Date, zona = 'Europe/Madrid'): string {
  const d = typeof instante === 'string' ? new Date(instante) : instante;
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: zona,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(d);
}

export function claveLocal(instante: string, zona = 'Europe/Madrid'): string {
  return `${diaEnZona(instante, zona)}T${horaEnZona(instante, zona)}`;
}

export function sumarDias(dia: string, dias: number): string {
  const d = new Date(`${dia}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

export function hoyEnZona(zona = 'Europe/Madrid', ahora = new Date()): string {
  return diaEnZona(ahora, zona);
}

const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MESES = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
];

/** «martes 3 de diciembre a las 17:00», en la zona del local. */
export function etiquetaCita(instante: string, zona = 'Europe/Madrid'): string {
  const d = new Date(instante);
  const [y, m, day] = diaEnZona(d, zona).split('-').map(Number);
  const base = new Date(Date.UTC(y, (m ?? 1) - 1, day ?? 1, 12));
  const dia = DIAS[base.getUTCDay()];
  const mes = MESES[(m ?? 1) - 1];
  return `${dia} ${day} de ${mes} a las ${horaEnZona(d, zona)}`;
}

export function etiquetaDia(dia: string): string {
  const [y, m, d] = dia.split('-').map(Number);
  const base = new Date(Date.UTC(y, (m ?? 1) - 1, d ?? 1, 12));
  return `${DIAS[base.getUTCDay()]} ${d} de ${MESES[(m ?? 1) - 1]}`;
}
