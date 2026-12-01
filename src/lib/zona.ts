/**
 * Convierte una fecha + hora de reloj en la zona del local al instante
 * correcto, sin depender de la zona del navegador.
 *
 * `new Date(año, mes, día, h, m)` usa la zona del dispositivo: un cliente
 * en Canarias reservaría una hora distinta de la que ve el local. Aquí se
 * construye el instante con la zona del establecimiento.
 */
export function instanteEnZona(fecha: Date, hora: string, zona: string): Date {
  const [h = 0, m = 0] = hora.split(':').map(Number);
  const y = fecha.getFullYear();
  const mo = fecha.getMonth();
  const d = fecha.getDate();

  const utc = Date.UTC(y, mo, d, h, m, 0, 0);
  const formato = new Intl.DateTimeFormat('en-US', {
    timeZone: zona || 'Europe/Madrid',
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
