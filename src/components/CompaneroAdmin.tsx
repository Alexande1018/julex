import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowUp, Loader2, ShieldCheck, X } from 'lucide-react';
import { supabase } from '../lib/supabase';
import type { AccionUI, RespuestaCompanero } from '../../supabase/functions/companero/types';
import { cn } from './ui';

interface Burbuja {
  id: string;
  papel: 'usuario' | 'companero';
  texto: string;
  acciones?: AccionUI[];
}

/**
 * El Compañero en la consola de administración.
 *
 * El administrador no tiene una barbería propia: esta variante consulta
 * locales y cobros, y no opera la agenda de ningún local. La sesión se
 * resuelve con su JWT en la Edge Function.
 */
export function CompañeroAdmin() {
  const loc = useLocation();
  const navegar = useNavigate();
  const [abierto, setAbierto] = useState(false);
  const [burbujas, setBurbujas] = useState<Burbuja[]>([]);
  const [texto, setTexto] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [conversacion, setConversacion] = useState<string | null>(null);
  const fin = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (abierto) fin.current?.scrollIntoView({ block: 'nearest' });
  }, [abierto, burbujas, enviando]);

  if (!supabase) return null;
  const sb = supabase;

  const enviar = async (mensaje: string) => {
    const limpio = mensaje.trim();
    if (!limpio || enviando) return;
    setBurbujas((b) => [...b, { id: `u-${Date.now()}`, papel: 'usuario', texto: limpio }]);
    setTexto('');
    setEnviando(true);

    try {
      const { data, error } = await sb.functions.invoke('companero', {
        body: { mensaje: limpio, conversacion_id: conversacion, pantalla: loc.pathname },
      });
      if (error) throw new Error(error.message);
      const r = (data ?? {}) as RespuestaCompanero;
      setConversacion(r.conversacionId ?? null);
      setBurbujas((b) => [
        ...b,
        { id: `a-${Date.now()}`, papel: 'companero', texto: r.respuesta, acciones: r.acciones },
      ]);
    } catch {
      setBurbujas((b) => [
        ...b,
        {
          id: `e-${Date.now()}`,
          papel: 'companero',
          texto: 'Ahora mismo no puedo contestar. La consola sigue funcionando; prueba otra vez.',
        },
      ]);
    } finally {
      setEnviando(false);
    }
  };

  return (
    <>
      {!abierto && (
        <button
          onClick={() => setAbierto(true)}
          aria-label="Abrir el Compañero de administración"
          className="fixed bottom-6 right-4 z-50 inline-flex items-center gap-2 rounded-full border border-ink/10 bg-ink px-4 py-3 text-[11px] font-bold uppercase tracking-[0.12em] text-ivory shadow-[0_16px_40px_-16px_rgba(26,27,23,0.55)] transition-transform hover:-translate-y-0.5 lg:right-6"
        >
          <ShieldCheck size={14} />
          Compañero
        </button>
      )}

      {abierto && (
        <section
          aria-label="Compañero de administración"
          className="fixed inset-x-3 bottom-4 z-50 flex max-h-[78dvh] flex-col overflow-hidden rounded-[12px] border border-line bg-paper shadow-[0_24px_70px_-24px_rgba(26,27,23,0.6)] sm:inset-x-auto sm:right-6 sm:w-[390px] lg:bottom-6"
        >
          <header className="flex items-center gap-2.5 border-b border-line bg-paper-2 px-3.5 py-3">
            <span className="grid size-8 shrink-0 place-items-center rounded-full bg-ink text-ivory">
              <ShieldCheck size={14} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[12.5px] font-semibold leading-tight text-ink">
                Compañero · administración
              </p>
              <p className="truncate text-[10px] leading-tight text-faint">locales y cobros</p>
            </div>
            <button
              onClick={() => setAbierto(false)}
              aria-label="Cerrar el Compañero"
              className="-mr-1 rounded-[3px] p-1 text-faint transition-colors hover:text-ink"
            >
              <X size={15} />
            </button>
          </header>

          <div className="min-h-0 flex-1 space-y-2 overflow-y-auto bg-paper-2 px-3 py-3" role="log" aria-live="polite">
            <p className="w-fit max-w-[88%] rounded-[10px] rounded-tl-[2px] bg-paper px-3 py-2 text-[12.5px] leading-relaxed text-ink ring-1 ring-line-soft">
              Hola. Puedo mirar locales, cobros y llaveros, o explicarte cualquier función de JULEX.
            </p>

            {burbujas.length === 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {['¿Cuántos locales hay?', '¿Cómo va el cobro?', '¿Cómo funciona el Escaparate?'].map((s) => (
                  <button
                    key={s}
                    onClick={() => void enviar(s)}
                    className="rounded-full border border-line bg-paper px-2.5 py-1 text-[10.5px] font-medium text-ink-soft hover:border-ink/30 hover:text-ink"
                  >
                    {s}
                  </button>
                ))}
              </div>
            )}

            {burbujas.map((b) => (
              <div key={b.id} className={b.papel === 'usuario' ? 'flex justify-end' : 'flex justify-start'}>
                <div
                  className={cn(
                    'w-fit max-w-[88%] whitespace-pre-line rounded-[10px] px-3 py-2 text-[12.5px] leading-relaxed',
                    b.papel === 'usuario'
                      ? 'rounded-tr-[2px] bg-ink text-ivory'
                      : 'rounded-tl-[2px] bg-paper text-ink ring-1 ring-line-soft',
                  )}
                >
                  {b.texto}
                  {b.acciones && b.acciones.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5 border-t border-line-soft pt-2">
                      {b.acciones.map((a, i) =>
                        a.tipo === 'navegar' ? (
                          <button
                            key={`${b.id}-${i}`}
                            onClick={() => {
                              navegar(a.ruta);
                              setAbierto(false);
                            }}
                            className="rounded-[3px] border border-line bg-ivory px-2 py-1 text-[10.5px] font-semibold text-ink-soft hover:border-ink/30 hover:text-ink"
                          >
                            {a.etiqueta}
                          </button>
                        ) : null,
                      )}
                    </div>
                  )}
                </div>
              </div>
            ))}

            {enviando && (
              <p className="inline-flex items-center gap-1.5 rounded-[10px] bg-paper px-3 py-2 text-[11.5px] text-faint">
                <Loader2 size={12} className="animate-spin" /> Mirando…
              </p>
            )}
            <div ref={fin} />
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void enviar(texto);
            }}
            className="flex items-center gap-2 border-t border-line bg-paper px-3 py-2.5"
          >
            <input
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              placeholder="Pregúntame por locales o cobros…"
              aria-label="Escribir al Compañero de administración"
              maxLength={1000}
              className="min-w-0 flex-1 rounded-full border border-line bg-ivory px-3.5 py-2 text-[12.5px] text-ink outline-none placeholder:text-faint focus:border-ink/30"
            />
            <button
              type="submit"
              disabled={!texto.trim() || enviando}
              aria-label="Enviar"
              className="grid size-9 shrink-0 place-items-center rounded-full bg-ink text-ivory disabled:opacity-30"
            >
              <ArrowUp size={16} />
            </button>
          </form>
        </section>
      )}
    </>
  );
}
