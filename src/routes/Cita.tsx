import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Bell, Check, Loader2, MapPin, Phone } from 'lucide-react';
import { cargarDestinoReserva, huecosPublicos, pedirCita, pedirEspera, pinDeSesion, recordarPin, type LocalPublico, registrarConsentimientoEspera } from '../lib/publico';
import {
  addDays,
  etiquetaDia,
  fmtDuracion,
  fmtEuros,
  fmtHora,
  mismoDia,
  primerNombre,
  startOfDay,
} from '../lib/format';
import { haySupabase } from '../lib/supabase';
import { instanteEnZona } from '../lib/zona';
import { registrarEvento } from '../lib/escaparate';
import { Btn, Check as CheckBox, Eyebrow, Pill, Rule, cn, inputClases, toast } from '../components/ui';
import { Logotipo } from '../components/Logotipo';
import { Salir } from '../components/Salir';
import { Candado } from '../components/Candado';
import { Asistente } from '../components/Asistente';

interface Destino {
  local: LocalPublico;
  cliente: string | null;
  telefono: string;
  token: string | null;
}

function fechaLocal(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate(),
  ).padStart(2, '0')}`;
}

export default function Cita() {
  const { token, slug } = useParams();
  const [params] = useSearchParams();
  const desdeLlavero = params.get('desde');
  const servicioPedido = params.get('servicio');
  const barberoPedido = params.get('barbero');
  const esEscaparate = params.get('escaparate') === '1';
  const refEscaparate = params.get('ref');
  const origenEscaparate = (params.get('origen') ?? 'directo') as
    | 'directo'
    | 'publicidad'
    | 'galeria'
    | 'qr'
    | 'compartido';
  const volverToken =
    desdeLlavero && /^[a-f0-9]{32}$/.test(desdeLlavero) ? desdeLlavero : null;
  const navegar = useNavigate();

  const [destino, setDestino] = useState<Destino | null>(null);
  const [cerrada, setCerrada] = useState<'denegada' | 'bloqueada' | null>(null);
  const [pin, setPin] = useState<string | null>(() => (token ? pinDeSesion(token) : null));
  const [cargando, setCargando] = useState(true);
  const [servicioId, setServicioId] = useState('');
  const [barberoId, setBarberoId] = useState<string | null>(barberoPedido);
  const [dia, setDia] = useState<Date>(startOfDay(new Date()));
  const [hora, setHora] = useState('');
  const [nombre, setNombre] = useState('');
  const [telefono, setTelefono] = useState('');
  const [acepta, setAcepta] = useState(false);
  const [hecho, setHecho] = useState<{ dia: Date; hora: string } | null>(null);
  const [huecos, setHuecos] = useState<string[]>([]);
  const [cargandoHuecos, setCargandoHuecos] = useState(false);
  const [esperaAbierta, setEsperaAbierta] = useState(false);
  const [esperaHecha, setEsperaHecha] = useState<number | null>(null);
  const [preferencia, setPreferencia] = useState<'cualquiera' | 'manana' | 'tarde'>('cualquiera');
  const [ventana, setVentana] = useState<'dia' | 'semana' | 'quincena' | 'siempre'>('semana');
  const [enviandoEspera, setEnviandoEspera] = useState(false);
  const [aceptaEspera, setAceptaEspera] = useState(false);

  /* Quién reserva: el local, y el cliente si viene de su tarjeta. */
  useEffect(() => {
    let vivo = true;
    setCargando(true);
    cargarDestinoReserva(token, slug, pin)
      .then((d) => {
        if (!vivo) return;
        if (d && d.tipo === 'protegida') {
          setCerrada(d.estado);
          setDestino(null);
          return;
        }
        setCerrada(null);
        const ok = d && d.tipo === 'ok' ? d : null;
        setDestino(ok);
        if (ok) {
          const pedido = servicioPedido
            ? ok.local.servicios.find((s) => s.id === servicioPedido)
            : null;
          setServicioId(pedido?.id ?? ok.local.servicios[0]?.id ?? '');
          setNombre(ok.cliente ?? '');
          setAcepta(!!ok.cliente);
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (vivo) setCargando(false);
      });
    return () => {
      vivo = false;
    };
  }, [token, slug, pin, servicioPedido]);

  const local = destino?.local ?? null;
  const servicios = local?.servicios ?? [];
  const servicio = servicios.find((s) => s.id === servicioId) ?? servicios[0];
  const cliente = destino?.cliente
    ? { nombre: destino.cliente, tokenPublico: destino.token }
    : null;
  const dias = useMemo(() => Array.from({ length: 8 }, (_, i) => addDays(startOfDay(new Date()), i)), []);

  /* Al entrar, salta al primer día con hueco. */
  useEffect(() => {
    if (!destino) return;
    const primero = destino.local.servicios[0];
    if (!primero) return;
    let vivo = true;
    (async () => {
      for (let i = 0; i < 8; i++) {
        const d = addDays(startOfDay(new Date()), i);
        const libres = await huecosPublicos(destino.local.slug, d, primero.minutos, destino.local.zona);
        if (!vivo) return;
        if (libres.length > 0) {
          setDia(d);
          return;
        }
      }
    })();
    return () => {
      vivo = false;
    };
  }, [destino]);

  /* Huecos del día elegido, calculados en el servidor. */
  useEffect(() => {
    if (!destino || !servicio) {
      setHuecos([]);
      return;
    }
    let vivo = true;
    setCargandoHuecos(true);
    huecosPublicos(destino.local.slug, dia, servicio.minutos, destino.local.zona)
      .then((h) => {
        if (vivo) setHuecos(h);
      })
      .catch(() => {
        if (vivo) setHuecos([]);
      })
      .finally(() => {
        if (vivo) setCargandoHuecos(false);
      });
    return () => {
      vivo = false;
    };
  }, [destino, dia, servicio?.id]);

  if (cargando) {
    return (
      <div className="grain flex min-h-dvh flex-col items-center justify-center gap-4 bg-ivory">
        <span className="eyebrow">JULEX</span>
        <p className="font-serif text-[19px] text-ink">Buscando huecos…</p>
      </div>
    );
  }

  if (cerrada && token) {
    return (
      <Candado
        token={token}
        estado={cerrada}
        onAbierto={(p) => {
          recordarPin(token, p);
          setPin(p);
        }}
      />
    );
  }

  if (!local) {
    return (
      <div className="grain flex min-h-dvh flex-col items-center justify-center bg-ivory px-6 text-center">
        <p className="eyebrow">JULEX</p>
        <h1 className="mt-3 font-serif text-[24px] text-ink">Este negocio no está disponible</h1>
        <p className="mt-2 max-w-[36ch] text-[13px] leading-relaxed text-muted">
          Revisa el enlace o pídele al negocio el enlace de reservas actualizado.
        </p>
        <Link to="/" className="mt-5 text-[12px] font-semibold text-ink underline underline-offset-4">
          Volver al inicio
        </Link>
      </div>
    );
  }

  const barberia = local;
  const puedeConfirmar = !!servicio && !!hora && (!!cliente || (!!nombre.trim() && acepta));

  const apuntarEspera = async () => {
    if (!servicio || enviandoEspera) return;
    if (!aceptaEspera) {
      toast('Marca que aceptas que te avisen para apuntarte.', 'aviso');
      return;
    }
    const tel = cliente ? destino?.telefono || telefono : telefono;
    if (!cliente && !nombre.trim()) {
      toast('Escribe tu nombre para poder avisarte.', 'aviso');
      return;
    }
    if (tel.replace(/\D/g, '').length < 9) {
      toast('Escribe un teléfono de 9 cifras.', 'aviso');
      return;
    }
    const desde = fechaLocal(dia);
    const hasta =
      ventana === 'dia'
        ? desde
        : ventana === 'semana'
          ? fechaLocal(addDays(dia, 7))
          : ventana === 'quincena'
            ? fechaLocal(addDays(dia, 14))
            : null;
    setEnviandoEspera(true);
    try {
      const r = await pedirEspera({
        slug: local.slug,
        servicioId: servicio.id,
        desde,
        hasta,
        preferencia,
        nombre: cliente ? destino?.cliente ?? nombre : nombre,
        telefono: tel,
        token: destino?.token,
      });
      await registrarConsentimientoEspera(r.esperaId);
      setEsperaHecha(r.puesto);
      setEsperaAbierta(false);
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudo apuntar a la lista', 'aviso');
    } finally {
      setEnviandoEspera(false);
    }
  };

  const confirmar = async () => {
    if (!servicio || !hora) return;
    const inicio = instanteEnZona(dia, hora, local.zona);

    try {
      const citaId = await pedirCita({
        slug: local.slug,
        servicioId: servicio.id,
        inicio,
        nombre,
        telefono,
        token: destino?.token,
        origen: destino?.token ? (desdeLlavero ? 'llavero' : 'qr') : 'web',
        pin,
        barberoId,
        consentVersion: acepta ? '2026-12-05' : undefined,
      });
      if (esEscaparate) {
        void registrarEvento({
          tipo: 'reserva',
          slug: local.slug,
          origen: origenEscaparate,
          anunciante: refEscaparate,
          cita: citaId,
        });
      }
      setHecho({ dia, hora });
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudo pedir la cita', 'aviso');
    }
  };

  /* ------------------------- Confirmación ------------------------- */

  if (hecho) {
    return (
      <div className="grain min-h-dvh bg-ivory">
        <div className="mx-auto w-full max-w-md px-5 pb-12 pt-8">
          <div className="flex items-center gap-2.5 border-b border-line-soft pb-4">
            <Logotipo nombre={barberia.nombre} logo={barberia.logo} tamano={26} />
            <span className="text-[10px] font-bold uppercase tracking-[0.18em] text-muted">
              {barberia.nombre}
            </span>
          </div>

          <div className="mt-7 inline-flex size-9 items-center justify-center rounded-full border border-sage/40 bg-sage/10 text-olive">
            <Check size={17} strokeWidth={2.5} />
          </div>
          <h1 className="mt-4 font-serif text-[27px] leading-tight text-ink">Cita confirmada.</h1>
          <p className="mt-2 text-[13px] leading-relaxed text-ink-soft">
            Ya está en la agenda de {barberia.nombre}. No hace falta que hagas nada más.
          </p>

          <Rule className="my-6" />

          <div className="rounded-[4px] border border-line bg-paper px-4 py-3.5">
            <p className="font-serif text-[19px] leading-tight text-ink">{etiquetaDia(dia)}</p>
            <p className="num mt-0.5 text-[15px] text-ink-soft">a las {hora}</p>
            <p className="mt-2 text-[12px] text-muted">
              {servicio?.nombre} · {servicio ? fmtDuracion(servicio.minutos) : ''} ·{' '}
              {servicio ? fmtEuros(servicio.precio) : ''}
            </p>
            <div className="mt-2">
              <Pill tono="ok">Confirmada</Pill>
            </div>
          </div>

          {(barberia.direccion || barberia.telefono) && (
            <div className="mt-3 rounded-[4px] border border-line bg-paper px-4 py-3.5">
              <Eyebrow>Dónde</Eyebrow>
              {barberia.direccion && (
                <p className="mt-1.5 flex items-start gap-1.5 text-[12.5px] leading-snug text-ink">
                  <MapPin size={12} className="mt-0.5 shrink-0 text-faint" />
                  {barberia.direccion}
                </p>
              )}
              {barberia.telefono && (
                <a
                  href={`tel:${barberia.telefono.replace(/\s/g, '')}`}
                  className="mt-1 flex items-center gap-1.5 text-[12.5px] text-ink-soft hover:text-ink"
                >
                  <Phone size={12} className="shrink-0 text-faint" />
                  {barberia.telefono}
                </a>
              )}
            </div>
          )}

          {cliente ? (
            <Link
              to={`/c/${cliente.tokenPublico}`}
              className="mt-5 inline-flex text-[12px] font-semibold text-ink underline underline-offset-4"
            >
              Volver a mi tarjeta
            </Link>
          ) : (
            <div className="mt-5 space-y-2">
              <p className="text-[11.5px] leading-relaxed text-faint">
                Guarda este enlace para futuras citas: {barberia.slug}.
              </p>
              {volverToken && (
                <Link
                  to={`/c/${volverToken}`}
                  className="inline-flex text-[12px] font-semibold text-ink underline underline-offset-4"
                >
                  Volver a mi tarjeta
                </Link>
              )}
            </div>
          )}

          <p className="mt-6 text-[10.5px] leading-relaxed text-faint">
            La cita queda guardada en el negocio.
            {haySupabase
              ? ' No se envía ningún mensaje de confirmación.'
              : ' En la demo se guarda en este navegador.'}
          </p>
        </div>
      </div>
    );
  }

  /* ------------------------- Reserva ------------------------- */

  return (
    <div className="grain min-h-dvh bg-ivory" style={{ ['--brand' as string]: barberia.color }}>
      <div className="mx-auto w-full max-w-md px-5 pb-32 pt-6">
        <div className="flex items-center justify-between">
          <button
            onClick={() => (cliente ? navegar(`/c/${cliente.tokenPublico}`) : navegar('/'))}
            className="inline-flex items-center gap-1.5 text-[11px] font-medium text-muted hover:text-ink"
          >
            <ArrowLeft size={13} /> Volver
          </button>
          <div className="flex items-center gap-3">
            <span className="text-[9.5px] font-bold uppercase tracking-[0.22em] text-faint">JULEX</span>
            <Salir a="/" etiqueta="Cerrar" icono="cerrar" cerrarSesion={false} />
          </div>
        </div>

        <header className="mt-6">
          <div className="flex items-start gap-3.5">
            <Logotipo nombre={barberia.nombre} logo={barberia.logo} tamano={54} />
            <div className="min-w-0 flex-1 pt-0.5">
              <Eyebrow>Pedir cita</Eyebrow>
              <h1 className="mt-1 font-serif text-[24px] leading-[1.1] text-ink">{barberia.nombre}</h1>
              {barberia.direccion && (
                <p className="mt-1 flex items-start gap-1.5 text-[11.5px] leading-snug text-muted">
                  <MapPin size={11} className="mt-[3px] shrink-0 text-faint" />
                  {barberia.direccion}
                </p>
              )}
            </div>
          </div>

          {cliente && (
            <p className="mt-4 text-[12.5px] text-muted">
              Hola, {primerNombre(cliente.nombre)}. Elige servicio, día y hora.
            </p>
          )}
        </header>

        {/* El asistente, si el cliente viene identificado por su llavero */}
        {token && destino?.cliente && (
          <>
            <Asistente
              token={token}
              pin={pin}
              nombreCliente={destino.cliente}
              nombreLocal={barberia.nombre}
              tipo={barberia.tipo}
            />
            <p className="mt-7 text-[9.5px] font-bold uppercase tracking-[0.18em] text-faint">
              O elígelo tú: servicio, día y hora
            </p>
          </>
        )}

        {/* 1. Servicio */}
        <section className="mt-7">
          <Eyebrow>1 · Servicio</Eyebrow>
          <div className="mt-2 space-y-1.5">
            {servicios.map((s) => {
              const on = servicioId === s.id;
              return (
                <button
                  key={s.id}
                  onClick={() => {
                    setServicioId(s.id);
                    setHora('');
                    setEsperaAbierta(false);
                    setEsperaHecha(null);
                  }}
                  className={cn(
                    'flex w-full items-center justify-between rounded-[3px] border px-3.5 py-3 text-left transition-colors',
                    on ? 'border-ink bg-paper' : 'border-line hover:bg-paper',
                  )}
                >
                  <span>
                    <span className="block text-[13px] font-semibold text-ink">{s.nombre}</span>
                    <span className="mt-0.5 block text-[11px] text-muted">{fmtDuracion(s.minutos)}</span>
                  </span>
                  <span className="num text-[13px] text-ink">{fmtEuros(s.precio)}</span>
                </button>
              );
            })}
          </div>
        </section>

        {/* 2. Día */}
        <section className="mt-6">
          <Eyebrow>2 · Día</Eyebrow>
          <div className="mt-2 flex gap-1.5 overflow-x-auto pb-1">
            {dias.map((d) => {
              const on = mismoDia(d, dia);
              return (
                <button
                  key={d.toISOString()}
                  onClick={() => {
                    setDia(d);
                    setHora('');
                    setEsperaAbierta(false);
                    setEsperaHecha(null);
                  }}
                  className={cn(
                    'shrink-0 rounded-[3px] border px-3 py-2 text-center transition-colors',
                    on
                      ? 'border-ink bg-ink text-ivory'
                      : 'border-line text-ink-soft hover:bg-paper',
                  )}
                >
                  <span className="block text-[9px] font-bold uppercase tracking-[0.1em] opacity-70">
                    {d.toLocaleDateString('es-ES', { weekday: 'short' }).replace('.', '')}
                  </span>
                  <span className="num mt-0.5 block text-[14px] font-semibold">{d.getDate()}</span>
                </button>
              );
            })}
          </div>
        </section>

        {/* 3. Hora */}
        <section className="mt-6">
          <div className="flex items-baseline justify-between">
            <Eyebrow>3 · Hora</Eyebrow>
            <span className="text-[10.5px] text-faint">
              {cargandoHuecos
                ? 'buscando…'
                : huecos.length > 0
                  ? `${huecos.length} huecos libres`
                  : 'sin huecos'}
            </span>
          </div>

          {huecos.length === 0 ? (
            cargandoHuecos ? (
              <p className="mt-2 rounded-[3px] border border-dashed border-line px-3.5 py-4 text-[12px] text-muted">
                Buscando huecos…
              </p>
            ) : esperaHecha !== null ? (
              <div className="mt-2 rounded-[3px] border border-sage/40 bg-sage/10 px-3.5 py-3.5">
                <p className="text-[12.5px] font-semibold text-ink">
                  Estás en la lista, en el puesto {esperaHecha}.
                </p>
                <p className="mt-1 text-[11.5px] leading-relaxed text-muted">
                  El negocio lo verá en su agenda y te avisará si se libera un hueco que te encaje.
                  Esto no es una cita.
                </p>
                <button
                  onClick={() => {
                    setEsperaHecha(null);
                    setEsperaAbierta(true);
                  }}
                  className="mt-2 text-[10.5px] font-semibold uppercase tracking-[0.06em] text-ink underline decoration-line underline-offset-4"
                >
                  Cambiar fechas
                </button>
                <button
                  onClick={() => setEsperaHecha(null)}
                  className="ml-4 mt-2 text-[10.5px] font-semibold uppercase tracking-[0.06em] text-muted underline decoration-line underline-offset-4"
                >
                  Volver a las horas
                </button>
              </div>
            ) : !esperaAbierta ? (
              <div className="mt-2 rounded-[3px] border border-dashed border-line px-3.5 py-4">
                <p className="text-[12px] leading-relaxed text-muted">
                  No quedan huecos para este servicio ese día.
                </p>
                <Btn
                  v="outline"
                  t="sm"
                  className="mt-2.5"
                  onClick={() => setEsperaAbierta(true)}
                >
                  <Bell size={12} /> Avísame si queda un hueco
                </Btn>
              </div>
            ) : (
              <div className="mt-2 space-y-3 rounded-[3px] border border-line bg-paper px-3.5 py-3.5">
                <div className="flex items-start justify-between gap-3">
                  <p className="text-[12px] leading-relaxed text-muted">
                    Dime en qué fechas te encaja y el negocio te avisará si se libera un hueco.
                  </p>
                  <button
                    onClick={() => setEsperaAbierta(false)}
                    className="shrink-0 text-[10px] font-semibold uppercase tracking-[0.06em] text-muted underline decoration-line underline-offset-4"
                  >
                    Volver
                  </button>
                </div>

                <label className="block">
                  <span className="eyebrow">Fechas</span>
                  <select
                    value={ventana}
                    onChange={(e) => setVentana(e.target.value as typeof ventana)}
                    className={cn(inputClases, 'mt-1')}
                  >
                    <option value="dia">Solo este día</option>
                    <option value="semana">Esta semana</option>
                    <option value="quincena">Las próximas dos semanas</option>
                    <option value="siempre">Cualquier día</option>
                  </select>
                </label>

                <label className="block">
                  <span className="eyebrow">Franja</span>
                  <select
                    value={preferencia}
                    onChange={(e) => setPreferencia(e.target.value as typeof preferencia)}
                    className={cn(inputClases, 'mt-1')}
                  >
                    <option value="cualquiera">Me da igual</option>
                    <option value="manana">Mañanas</option>
                    <option value="tarde">Tardes</option>
                  </select>
                </label>

                {!cliente && (
                  <input
                    value={nombre}
                    onChange={(e) => setNombre(e.target.value)}
                    placeholder="Nombre y apellidos"
                    className={inputClases}
                    autoComplete="name"
                  />
                )}
                {(!cliente || !destino?.telefono) && (
                  <input
                    value={telefono}
                    onChange={(e) => setTelefono(e.target.value)}
                    placeholder="Teléfono"
                    className={inputClases}
                    inputMode="tel"
                    autoComplete="tel"
                  />
                )}

                <CheckBox checked={aceptaEspera} onChange={setAceptaEspera}>
                  Acepto que el negocio me avise por teléfono si queda un hueco.{' '}
                  <a href="/legal#datos" target="_blank" rel="noreferrer" className="underline underline-offset-2">
                    Leer
                  </a>
                </CheckBox>
                <Btn
                  t="md"
                  className="w-full"
                  disabled={enviandoEspera || !aceptaEspera}
                  onClick={() => void apuntarEspera()}
                >
                  {enviandoEspera ? <Loader2 size={13} className="animate-spin" /> : null}
                  Apuntarme a la lista
                </Btn>
                <p className="text-[10.5px] leading-relaxed text-faint">
                  No es una cita. Usamos tu nombre y teléfono solo para avisarte si queda un hueco.
                </p>
              </div>
            )
          ) : (
            <div className="mt-2 grid grid-cols-4 gap-1.5">
              {huecos.map((h) => (
                <button
                  key={h}
                  onClick={() => setHora(h)}
                  className={cn(
                    'num rounded-[3px] border py-2 text-[12.5px] font-semibold transition-colors',
                    hora === h
                      ? 'border-[var(--brand)] bg-[var(--brand)] text-ivory'
                      : 'border-line text-ink-soft hover:border-ink/30 hover:text-ink',
                  )}
                >
                  {h}
                </button>
              ))}
            </div>
          )}
        </section>

        {/* 4. Datos */}
        {!cliente && !esperaAbierta && esperaHecha === null && (
          <section className="mt-6 space-y-3">
            <Eyebrow>4 · Tus datos</Eyebrow>
            <input
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
              placeholder="Nombre y apellidos"
              className={inputClases}
              autoComplete="name"
            />
            <input
              value={telefono}
              onChange={(e) => setTelefono(e.target.value)}
              placeholder="Teléfono"
              className={inputClases}
              inputMode="tel"
              autoComplete="tel"
            />
            <CheckBox checked={acepta} onChange={setAcepta}>
              Acepto que el negocio guarde mis datos para gestionar esta cita.{' '}
              <a href="/legal#datos" target="_blank" rel="noreferrer" className="underline underline-offset-2">
                Leer
              </a>
            </CheckBox>
          </section>
        )}
      </div>

      <div className="fixed inset-x-0 bottom-0 border-t border-line bg-ivory/95 px-4 pb-[max(0.9rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur">
        <div className="mx-auto flex max-w-md items-center gap-3">
          <div className="min-w-0 flex-1">
            <p className="truncate text-[11.5px] font-medium text-ink">
              {servicio?.nombre ?? 'Elige servicio'} · {hora || 'elige hora'}
            </p>
            <p className="text-[10.5px] text-faint">{servicio ? fmtEuros(servicio.precio) : ''}</p>
          </div>
          <Btn t="lg" onClick={() => void confirmar()} disabled={!puedeConfirmar} className="px-5">
            Reservar cita
          </Btn>
        </div>
      </div>
    </div>
  );
}
