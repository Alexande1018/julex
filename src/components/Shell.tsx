import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Calendar, ListOrdered, Settings, Users, BarChart3, Store } from 'lucide-react';
import type { Barberia } from '../lib/types';
import { cn, Wordmark } from './ui';
import { Logotipo } from './Logotipo';
import { Salir } from './Salir';
import { vocabulario } from '../lib/vocabulario';
import { useRefresco } from '../lib/refresco';
import { useDb } from '../lib/store';

function fechaCorta(iso: string): string {
  const d = new Date(`${iso}T12:00:00`);
  return d.toLocaleDateString('es-ES', { day: 'numeric', month: 'long' });
}

export function Shell({
  barberia,
  activo,
  children,
}: {
  barberia: Barberia;
  activo: string;
  children: React.ReactNode;
}) {
  const navigate = useNavigate();
  const db = useDb();
  const [scrolled, setScrolled] = useState(false);
  const v = vocabulario(barberia.tipo);
  useRefresco();

  const yo = db.barberos.find((b) => b.id === db.sesion?.barberoId);
  const esDueno = !yo || yo.rol === 'dueno';
  const NAV = [
    { to: '/barbero/cola', label: v.navCola, Icon: ListOrdered },
    { to: '/barbero/agenda', label: 'Agenda', Icon: Calendar },
    { to: '/barbero/clientes', label: 'Clientes', Icon: Users },
    { to: '/barbero/panel', label: 'Panel', Icon: BarChart3 },
    ...(esDueno
      ? [
          { to: '/barbero/escaparate', label: 'Escaparate', Icon: Store },
          { to: '/barbero/ajustes', label: 'Ajustes', Icon: Settings },
        ]
      : []),
  ];

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 4);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <div className="grain min-h-dvh bg-ivory" style={{ ['--brand' as string]: barberia.color }}>
      <header
        className={cn(
          'sticky top-0 z-40 border-b bg-ivory/90 backdrop-blur transition-colors duration-200',
          scrolled ? 'border-line' : 'border-transparent',
        )}
      >
        <div className="mx-auto flex w-full max-w-2xl items-center justify-between px-4 py-3 lg:max-w-4xl">
          <Wordmark />
          <div className="flex items-center gap-2.5">
            <Logotipo nombre={barberia.nombre} logo={barberia.logo} tamano={18} />
            <span className="text-[11px] font-medium uppercase tracking-[0.1em] text-muted">
              {barberia.nombre}
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-[2px] border border-sage/40 bg-sage/10 px-1.5 py-[3px]">
              <span className="live-dot inline-block size-[5px] rounded-full bg-sage" />
              <span className="text-[9.5px] font-bold uppercase tracking-[0.1em] text-olive">
                En vivo
              </span>
            </span>
          </div>
        </div>

        {/* Navegación de escritorio */}
        <nav className="mx-auto hidden w-full max-w-4xl items-center gap-6 border-t border-line-soft px-4 lg:flex">
          {NAV.map(({ to, label, Icon }) => (
            <button
              key={to}
              onClick={() => navigate(to)}
              className={cn(
                'relative flex items-center gap-1.5 py-2.5 text-[11px] font-semibold uppercase tracking-[0.12em] transition-colors',
                activo === to ? 'text-ink' : 'text-muted hover:text-ink-soft',
              )}
            >
              <Icon size={13} strokeWidth={2.2} />
              {label}
              {activo === to && (
                <span className="absolute inset-x-0 -bottom-px h-[2px] bg-[var(--brand)]" />
              )}
            </button>
          ))}
          <div className="ml-auto flex items-center">
            <Salir a="/" />
          </div>
        </nav>
      </header>

      <main className="mx-auto w-full max-w-2xl px-4 pb-28 pt-1 lg:max-w-4xl lg:pb-14">
        {(barberia.estadoCobro === 'pendiente' ||
          barberia.estadoCobro === 'lectura' ||
          barberia.estadoCobro === 'suspendido') && (
          <div
            className={cn(
              'mb-3 mt-2 flex items-start gap-2 rounded-[3px] border px-3 py-2.5',
              barberia.estadoCobro === 'lectura' || barberia.estadoCobro === 'suspendido'
                ? 'border-clay/50 bg-clay/8'
                : 'border-line bg-paper',
            )}
          >
            <span className="mt-[3px] size-1.5 shrink-0 rounded-full bg-clay" />
            <p className="text-[11.5px] leading-relaxed text-ink-soft">
              {barberia.estadoCobro === 'lectura' || barberia.estadoCobro === 'suspendido' ? (
                <>
                  <strong className="font-semibold text-ink">
                    {barberia.estadoCobro === 'suspendido' ? 'Cuenta suspendida.' : 'Solo lectura.'}
                  </strong>{' '}
                  La cuota está pendiente desde el{' '}
                  {barberia.proximoPago ? fechaCorta(barberia.proximoPago) : 'vencimiento'}. Puedes
                  consultar tus datos y regularizar el pago en Ajustes; no puedes crear ni editar
                  hasta hacerlo.
                </>
              ) : (
                <>
                  La cuota venció el{' '}
                  {barberia.proximoPago ? fechaCorta(barberia.proximoPago) : 'día de pago'}. Para no
                  perder el acceso, regularízala en los próximos días.
                </>
              )}
            </p>
          </div>
        )}

        {children}
      </main>

      {/* Navegación inferior: se usa con el pulgar, mientras se trabaja */}
      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-ivory/95 backdrop-blur lg:hidden">
        <div
          className={cn(
            'mx-auto grid max-w-2xl pb-[env(safe-area-inset-bottom)]',
            esDueno ? 'grid-cols-7' : 'grid-cols-6',
          )}
        >
          {NAV.map(({ to, label, Icon }) => {
            const on = activo === to;
            return (
              <button
                key={to}
                onClick={() => navigate(to)}
                aria-current={on ? 'page' : undefined}
                className={cn(
                  'relative flex flex-col items-center gap-1 pb-2 pt-2.5 transition-colors',
                  on ? 'text-ink' : 'text-muted',
                )}
              >
                {on && (
                  <span className="absolute left-1/2 top-[5px] size-[3px] -translate-x-1/2 rounded-full bg-[var(--brand)]" />
                )}
                <Icon size={19} strokeWidth={on ? 2.3 : 1.8} />
                <span
                  className={cn(
                    'text-[9.5px] font-bold uppercase tracking-[0.09em]',
                    on ? 'text-ink' : 'text-faint',
                  )}
                >
                  {label}
                </span>
              </button>
            );
          })}
          <Salir a="/" variante="celda" />
        </div>
      </nav>
    </div>
  );
}
