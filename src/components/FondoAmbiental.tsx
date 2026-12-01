import { useEffect, useState } from 'react';

export default function FondoAmbiental() {
  const [prefiereReducido, setPrefiereReducido] = useState(false);
  const [movimientoActivado, setMovimientoActivado] = useState(false);

  useEffect(() => {
    const consulta = window.matchMedia('(prefers-reduced-motion: reduce)');
    const actualizar = () => setPrefiereReducido(consulta.matches);
    actualizar();
    consulta.addEventListener('change', actualizar);
    return () => consulta.removeEventListener('change', actualizar);
  }, []);

  return (
    <>
      <div
        className={`fondo-ambiental${movimientoActivado ? ' movement-enabled' : ''}`}
        aria-hidden="true"
      />
      {prefiereReducido && (
        <button
          type="button"
          aria-pressed={movimientoActivado}
          onClick={() => setMovimientoActivado((activo) => !activo)}
          className="fixed bottom-4 right-4 z-[70] rounded-sm border border-line bg-paper/95 px-3 py-2 text-[10px] font-semibold text-muted shadow-sm backdrop-blur transition-colors hover:bg-paper hover:text-ink"
        >
          {movimientoActivado ? 'Pausar movimiento' : 'Activar movimiento'}
        </button>
      )}
    </>
  );
}
