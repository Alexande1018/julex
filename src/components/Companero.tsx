import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowUp, Check, Loader2, X } from 'lucide-react';
import { useDb } from '../lib/store';
import { barberiaActiva } from '../lib/derive';
import { primerNombre } from '../lib/format';
import { hablarCompanero, confirmarCompanero, cargarHistorial, type AccionUI } from '../lib/companeroCliente';
import { cn } from './ui';
import { MascotaCompanero } from './MascotaCompanero';

interface Burbuja {
  id: string;
  papel: 'usuario' | 'companero';
  texto: string;
  acciones?: AccionUI[];
}

interface Memoria {
  contextoId: string;
  conversacionId: string | null;
  burbujas: Burbuja[];
}

let memoria: Memoria = { contextoId: '', conversacionId: null, burbujas: [] };

const SUGERENCIAS_DUENO = [
  '¿Cómo va el negocio?',
  '¿Qué clientes estoy perdiendo?',
  '¿Cómo tengo el día?',
  '¿Qué funciones no aprovecho?',
];
const SUGERENCIAS_EMPLEADO = [
  '¿Cómo tengo el día?',
  '¿Quién está esperando?',
  '¿Qué clientes llevan sin venir?',
  '¿Cómo apunto a alguien en la cola?',
];

function tituloPantalla(path: string): string {
  if (path.includes('/cola')) return 'Cola';
  if (path.includes('/agenda')) return 'Agenda';
  if (path.includes('/clientes/')) return 'Ficha del cliente';
  if (path.includes('/clientes')) return 'Clientes';
  if (path.includes('/panel')) return 'Panel';
  if (path.includes('/ajustes')) return 'Ajustes';
  if (path.includes('/escaparate')) return 'Escaparate';
  if (path.includes('/entre-colegas')) return 'Entre Colegas';
  if (path.includes('/recepcion')) return 'Recepción';
  if (path.includes('/alta')) return 'Alta de cliente';
  return 'JULEX';
}

function sinMarcas(texto: string): string {
  return texto.replace(/\*\*(.+?)\*\*/g, '$1').replace(/`(.+?)`/g, '$1');
}

export function Compañero() {
  const db = useDb();
  const loc = useLocation();
  const navegar = useNavigate();
  const barberia = barberiaActiva(db);
  const yo = db.barberos.find((b) => b.id === db.sesion?.barberoId);
  const modo = loc.pathname.startsWith('/admin') ? 'admin' : 'local';
  const contextoId = `${db.sesion?.barberoId ?? ''}:${barberia.id}:${modo}`;
  const contextoActual = useRef(contextoId);
  const contextoPrevio = useRef(contextoId);
  const cambioContexto = contextoPrevio.current !== contextoId;
  // Actualizar durante el render permite descartar respuestas de red que
  // terminen justo antes de que se ejecute el efecto de limpieza.
  contextoActual.current = contextoId;
  const esDueno = !yo || yo.rol === 'dueno';
  const [abierto, setAbierto] = useState(false);
  const [texto, setTexto] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [hechas, setHechas] = useState<Set<string>>(new Set());
  const [burbujas, setBurbujas] = useState<Burbuja[]>(() =>
    memoria.contextoId === contextoId ? memoria.burbujas : [],
  );
  const [conversacion, setConversacion] = useState<string | null>(() =>
    memoria.contextoId === contextoId ? memoria.conversacionId : null,
  );
  const fin = useRef<HTMLDivElement>(null);
  const historialPedido = useRef('');

  useEffect(() => {
    if (!cambioContexto) return;
    contextoPrevio.current = contextoId;

    // El componente vive fuera del router y no se desmonta al cambiar de
    // local o de sesión. El historial visible nunca debe cruzar ese límite.
    memoria = {
      contextoId,
      conversacionId: null,
      burbujas: [],
    };
    setBurbujas([]);
    setConversacion(null);
    setHechas(new Set());
    setEnviando(false);
  }, [barberia.id, yo?.id, cambioContexto, contextoId]);

  useEffect(() => {
    if (cambioContexto) return;
    memoria = {
      contextoId,
      conversacionId: conversacion,
      burbujas,
    };
  }, [barberia.id, yo?.id, conversacion, burbujas, cambioContexto]);

  useEffect(() => {
    if (!abierto) return;
    if (!yo) return;
    if (historialPedido.current === contextoId) return;
    if (conversacion || burbujas.length) return;
    historialPedido.current = contextoId;
    let vivo = true;
    cargarHistorial()
      .then((h) => {
        if (!vivo || contextoActual.current !== contextoId || !h.conversacionId) return;
        setConversacion((prev) => prev ?? h.conversacionId);
        setBurbujas((prev) =>
          prev.length ? prev : h.burbujas.map((b, i) => ({ id: `h-${i}`, ...b })),
        );
      })
      .catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, [abierto, contextoId, conversacion, burbujas.length, yo]);

  useEffect(() => {
    if (abierto) fin.current?.scrollIntoView({ block: 'nearest' });
  }, [abierto, burbujas, enviando]);

  if (!db.sesion || loc.pathname.startsWith('/barbero/login')) return null;

  const enviar = async (mensaje: string) => {
    const limpio = mensaje.trim();
    if (!limpio || enviando) return;

    const previas = burbujas;
    setBurbujas((b) => [...b, { id: `u-${Date.now()}`, papel: 'usuario', texto: limpio }]);
    setTexto('');
    setEnviando(true);

    try {
      const r = await hablarCompanero({
        mensaje: limpio,
        conversacionId: conversacion,
        pantalla: `${loc.pathname}${loc.search}`,
      });
      if (contextoActual.current !== contextoId) return;
      setConversacion(r.conversacionId);
      setBurbujas((b) => [
        ...b,
        {
          id: `a-${Date.now()}`,
          papel: 'companero',
          texto: r.respuesta || 'No he podido responder.',
          acciones: r.acciones,
        },
      ]);
    } catch {
      if (contextoActual.current !== contextoId) return;
      setBurbujas((b) => [
        ...previas,
        {
          id: `e-${Date.now()}`,
          papel: 'companero',
          texto:
            'Ahora mismo no puedo contestar. Tus datos están bien; prueba otra vez en un momento.',
        },
      ]);
    } finally {
      if (contextoActual.current === contextoId) setEnviando(false);
    }
  };

  const ejecutar = async (accion: AccionUI, clave: string) => {
    if (accion.tipo === 'navegar') {
      navegar(accion.ruta);
      setAbierto(false);
      return;
    }

    if (accion.tipo === 'whatsapp') {
      window.open(accion.url, '_blank', 'noopener');
      setHechas((x) => new Set(x).add(clave));
      return;
    }

    if (accion.tipo === 'copiar') {
      void navigator.clipboard
        .writeText(accion.texto)
        .then(() => setHechas((x) => new Set(x).add(clave)))
        .catch(() => undefined);
      return;
    }

    if (accion.tipo === 'sugerencia') {
      void enviar(accion.mensaje);
      return;
    }

    if (accion.tipo === 'confirmar') {
      setHechas((x) => new Set(x).add(clave));
      setEnviando(true);
      try {
        const r = await confirmarCompanero(accion.propuestaId, conversacion);
        setConversacion(r.conversacionId);
        setBurbujas((b) => [
          ...b,
          {
            id: `c-${Date.now()}`,
            papel: 'companero',
            texto: r.respuesta,
            acciones: r.acciones,
          },
        ]);
      } catch {
        setBurbujas((b) => [
          ...b,
          {
            id: `e-${Date.now()}`,
            papel: 'companero',
            texto: 'No he podido ejecutarlo. No ha cambiado nada; prueba otra vez.',
          },
        ]);
      } finally {
        setEnviando(false);
      }
    }
  };

  return (
    <>
      {!abierto && (
        <button
          onClick={() => setAbierto(true)}
          aria-label="Abrir el Compañero JULEX"
          className="fixed bottom-[76px] right-4 z-50 inline-flex items-center gap-2 rounded-full border border-ink/10 bg-ink px-4 py-3 text-[11px] font-bold uppercase tracking-[0.12em] text-ivory shadow-[0_16px_40px_-16px_rgba(26,27,23,0.55)] transition-transform hover:-translate-y-0.5 lg:bottom-6 lg:right-6"
        >
          <MascotaCompanero tipo={barberia.tipo} size={22} />
          Compañero
        </button>
      )}

      {abierto && (
        <section
          aria-label="Compañero JULEX"
          className="fixed inset-x-3 bottom-[74px] z-50 flex max-h-[78dvh] flex-col overflow-hidden rounded-[12px] border border-line bg-paper shadow-[0_24px_70px_-24px_rgba(26,27,23,0.6)] sm:inset-x-auto sm:right-6 sm:w-[390px] lg:bottom-6"
        >
          <header className="flex items-center gap-2.5 border-b border-line bg-paper-2 px-3.5 py-3">
            <MascotaCompanero tipo={barberia.tipo} size={32} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[12.5px] font-semibold leading-tight text-ink">
                Compañero JULEX
              </p>
              <p className="truncate text-[10px] leading-tight text-faint">
                {tituloPantalla(loc.pathname)} · {esDueno ? 'dueño' : 'equipo'}
              </p>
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
              {yo?.nombre
                ? `Hola, ${primerNombre(yo.nombre)}. Estoy aquí para lo que necesites: mirar el negocio, mover una cita o llevarte a cualquier pantalla.`
                : 'Hola. Estoy aquí para lo que necesites: mirar el negocio, mover una cita o llevarte a cualquier pantalla.'}
            </p>

            {burbujas.length === 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {(esDueno ? SUGERENCIAS_DUENO : SUGERENCIAS_EMPLEADO).map((s) => (
                  <button
                    key={s}
                    onClick={() => void enviar(s)}
                    className="rounded-full border border-line bg-paper px-2.5 py-1 text-[10.5px] font-medium text-ink-soft transition-colors hover:border-ink/30 hover:text-ink"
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
                      ? 'rounded-tr-[2px] bg-[var(--brand)] text-ivory'
                      : 'rounded-tl-[2px] bg-paper text-ink ring-1 ring-line-soft',
                  )}
                >
                  {sinMarcas(b.texto)}

                  {b.papel === 'companero' && b.acciones && b.acciones.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5 border-t border-line-soft pt-2">
                      {b.acciones.map((a, i) => {
                        const clave = `${b.id}-${i}-${a.tipo}`;
                        const hecha = hechas.has(clave);
                        return (
                          <button
                            key={clave}
                            disabled={hecha || enviando}
                            onClick={() => void ejecutar(a, clave)}
                            className={cn(
                              'inline-flex items-center gap-1 rounded-[3px] border px-2 py-1 text-[10.5px] font-semibold transition-colors disabled:opacity-45',
                              a.tipo === 'confirmar'
                                ? 'border-[var(--brand)] bg-[var(--brand)] text-ivory hover:opacity-90'
                                : 'border-line bg-ivory text-ink-soft hover:border-ink/30 hover:text-ink',
                            )}
                          >
                            {hecha ? <Check size={11} /> : null}
                            {a.etiqueta}
                          </button>
                        );
                      })}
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
              placeholder="Pregúntame o pídeme algo…"
              aria-label="Escribir al Compañero"
              maxLength={1000}
              className="min-w-0 flex-1 rounded-full border border-line bg-ivory px-3.5 py-2 text-[12.5px] text-ink outline-none placeholder:text-faint focus:border-ink/30"
            />
            <button
              type="submit"
              disabled={!texto.trim() || enviando}
              aria-label="Enviar"
              className="grid size-9 shrink-0 place-items-center rounded-full bg-[var(--brand)] text-ivory transition-opacity disabled:opacity-30"
            >
              <ArrowUp size={16} />
            </button>
          </form>
        </section>
      )}
    </>
  );
}
