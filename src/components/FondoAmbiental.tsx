/**
 * Luz y sombra ambiental de las páginas públicas.
 *
 * Va siempre activa: no hay control para pausarla. La clase
 * `movement-enabled` mantiene el movimiento también cuando el sistema
 * pide reducir animaciones, porque el fondo forma parte de la identidad
 * de la portada y no compite con la lectura.
 */
export default function FondoAmbiental() {
  return <div className="fondo-ambiental movement-enabled" aria-hidden="true" />;
}
