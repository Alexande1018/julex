import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, Gift } from 'lucide-react';
import { useDb } from '../lib/store';
import { barberiaActiva } from '../lib/derive';
import { cargarEntreColegas, type PanelEntreColegas } from '../lib/entreColegas';
import { LlaveroArte } from './LlaveroArte';
import { Eyebrow, btnClases } from './ui';

/**
 * Tarjeta de crecimiento del panel. No interrumpe la operación: es una
 * pieza más, con la misma tipografía y los mismos bordes que el resto.
 */
export function TarjetaEntreColegas() {
  const db = useDb();
  const barberia = barberiaActiva(db);
  const [panel, setPanel] = useState<PanelEntreColegas | null>(null);
  const [premioNuevo, setPremioNuevo] = useState(0);
  const yo = db.barberos.find((b) => b.id === db.sesion?.barberoId);
  const esDueno = !yo || yo.rol === 'dueno';

  useEffect(() => {
    if (!esDueno) return;
    let vivo = true;
    cargarEntreColegas()
      .then((p) => {
        if (vivo) setPanel(p);
      })
      .catch(() => {
        /* si la migración aún no está aplicada, la tarjeta no aparece */
      });
    return () => {
      vivo = false;
    };
  }, [esDueno, barberia.id]);

  useEffect(() => {
    if (!panel || panel.resumen.disponibles <= 0) return;
    let visto = 0;
    try {
      visto = Number(localStorage.getItem('julex.colegas.visto') ?? 0);
    } catch {
      visto = 0;
    }
    const nuevos = panel.resumen.disponibles - visto;
    if (nuevos > 0) setPremioNuevo(nuevos);
  }, [panel]);

  if (!esDueno || !panel) return null;
  if (!panel.activo && panel.resumen.disponibles === 0) return null;

  const disponibles = panel.resumen.disponibles;
  const conPremio = disponibles > 0;
  const cerrarPremio = () => {
    try {
      localStorage.setItem('julex.colegas.visto', String(disponibles));
    } catch {
      /* sin almacenamiento */
    }
    setPremioNuevo(0);
  };

  return (
    <section className="relative mt-5 overflow-hidden rounded-[5px] border border-line bg-paper">
      <div className="pointer-events-none absolute inset-y-0 right-0 w-[46%] sm:w-[42%]">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_70%_40%,rgba(207,198,178,0.28),transparent_65%)]" />
      </div>

      {premioNuevo > 0 && (
        <div className="relative flex items-center gap-2 border-b border-sage/30 bg-sage/10 px-4 py-2 sm:px-5">
          <Gift size={12} className="shrink-0 text-olive" />
          <p className="min-w-0 flex-1 text-[11px] leading-relaxed text-ink-soft">
            <strong className="font-semibold text-ink">¡Tu recomendación tiene premio!</strong>{' '}
            Acabas de ganar {premioNuevo} {premioNuevo === 1 ? 'llavero' : 'llaveros'} para tus clientes.
          </p>
          <button
            onClick={cerrarPremio}
            aria-label="Cerrar aviso"
            className="shrink-0 rounded-[2px] px-1.5 py-0.5 text-[14px] leading-none text-muted hover:text-ink"
          >
            ×
          </button>
        </div>
      )}

      <div className="relative flex items-center gap-3 px-4 py-4 sm:gap-5 sm:px-5 sm:py-5">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <Eyebrow>JULEX Entre Colegas</Eyebrow>
            {conPremio && (
              <span className="inline-flex items-center gap-1 rounded-[2px] border border-sage/40 bg-sage/10 px-1.5 py-[3px] text-[9px] font-bold uppercase tracking-[0.08em] text-olive">
                <Gift size={9} /> {disponibles} llaveros
              </span>
            )}
          </div>

          <h2 className="mt-2 max-w-[30ch] font-serif text-[21px] leading-[1.12] tracking-tight text-ink sm:text-[24px]">
            {conPremio
              ? `Tienes ${disponibles} ${disponibles === 1 ? 'llavero esperando' : 'llaveros esperando'} por ti.`
              : 'Recomienda JULEX. Gana llaveros.'}
          </h2>

          <p className="mt-1.5 max-w-[38ch] text-[12px] leading-relaxed text-ink-soft sm:text-[12.5px]">
            {conPremio
              ? 'Los has ganado recomendando JULEX a otros negocios. Solicítalos cuando quieras.'
              : 'Invita a otro negocio y llévate 5 llaveros gratis cuando se convierta en cliente.'}
          </p>

          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
            <Link
              to={
                conPremio
                  ? '/barbero/entre-colegas?solicitar=1'
                  : '/barbero/entre-colegas'
              }
              className={btnClases('primary', 'sm')}
            >
              {conPremio ? 'Solicitar mis llaveros' : 'Invitar a un negocio'}
              <ArrowUpRight size={12} />
            </Link>
            {conPremio && (
              <Link
                to="/barbero/entre-colegas"
                className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-ink-soft underline decoration-line underline-offset-4 hover:text-ink"
              >
                Seguir recomendando
              </Link>
            )}
          </div>
        </div>

        <LlaveroArte className="h-[84px] w-[94px] shrink-0 sm:h-[124px] sm:w-[140px] drop-shadow-[0_10px_18px_rgba(22,23,15,0.10)] sm:h-[124px] sm:w-[140px]" />
      </div>

      <div className="relative border-t border-line-soft bg-ivory/60 px-4 py-2 sm:px-5">
        <p className="text-[10px] leading-relaxed text-faint">
          Por cada negocio que se una con tu enlace y complete su primer pago, 5 llaveros.
          Sin rankings, sin monedas: llaveros para tus clientes.
        </p>
      </div>
    </section>
  );
}
