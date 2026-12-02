import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Copy, Repeat } from 'lucide-react';
import { useDb } from '../lib/store';
import {
  cambiarEstadoCita,
  cancelarSerie,
  crearCita,
  crearCliente,
  crearSerie,
  editarCita,
  marcarEspera,
} from '../lib/actions';
import {
  ETIQUETA_CITA,
  ETIQUETA_ORIGEN,
  barberiaActiva,
  citasDelDia,
  clienteDe,
  servicioDe,
  serviciosDe,
  sillaDe,
  sillasDe,
} from '../lib/derive';
import { enlaceWhatsappTelefono } from '../lib/companero';
import { huecosPublicos } from '../lib/publico';
import { addDays, etiquetaDia, fmtDuracion, fmtEuros, fmtHora, primerNombre } from '../lib/format';
import { instanteEnZona } from '../lib/zona';
import type { Barberia, Cita, Cliente, Espera } from '../lib/types';
import { Shell } from '../components/Shell';
import {
  Btn,
  Confirmar,
  EmptyState,
  Eyebrow,
  Field,
  Pill,
  Sheet,
  cn,
  inputClases,
  toast,
} from '../components/ui';

const TONO: Record<string, 'neutral' | 'ok' | 'warn' | 'danger'> = {
  pendiente: 'warn',
  confirmada: 'ok',
  atendida: 'neutral',
  no_vino: 'danger',
  cancelada: 'danger',
};

/** Fecha local en AAAA-MM-DD, sin pasar por UTC. */
function fechaInput(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate(),
  ).padStart(2, '0')}`;
}

function diaDesdeInput(valor: string): Date {
  const [y, m, d] = valor.split('-').map(Number);
  return new Date(y, (m ?? 1) - 1, d ?? 1);
}

function diaClave(d: Date): string {
  return fechaInput(d);
}

/** «3 dic» a partir de una fecha AAAA-MM-DD, sin zona horaria. */
function fechaCorta(valor: string): string {
  const [y, m, d] = valor.split('-').map(Number);
  return new Date(y, (m ?? 1) - 1, d ?? 1).toLocaleDateString('es-ES', {
    day: 'numeric',
    month: 'short',
  });
}

function rangoEspera(e: Espera): string {
  if (!e.hasta) return `Desde el ${fechaCorta(e.desde)}`;
  if (e.hasta === e.desde) return `El ${fechaCorta(e.desde)}`;
  return `Del ${fechaCorta(e.desde)} al ${fechaCorta(e.hasta)}`;
}

export default function Agenda() {
  const db = useDb();
  const barberia = barberiaActiva(db);
  const [params] = useSearchParams();
  const fechaUrl = params.get('fecha');
  const [offset, setOffset] = useState(() => {
    if (!fechaUrl) return 0;
    const [y, m, d] = fechaUrl.split('-').map(Number);
    if (!y || !m || !d) return 0;
    const destino = new Date(y, m - 1, d);
    const hoy = new Date();
    const base = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
    return Math.round((destino.getTime() - base.getTime()) / 86_400_000);
  });
  const [nueva, setNueva] = useState(params.get('nueva') === '1');

  useEffect(() => {
    if (!fechaUrl) return;
    const [y, m, d] = fechaUrl.split('-').map(Number);
    if (!y || !m || !d) return;
    const destino = new Date(y, m - 1, d);
    const hoy = new Date();
    const base = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
    setOffset(Math.round((destino.getTime() - base.getTime()) / 86_400_000));
  }, [fechaUrl]);
  const [filtro, setFiltro] = useState<string>('todas');
  const [editando, setEditando] = useState<Cita | null>(null);
  const [serieACancelar, setSerieACancelar] = useState<Cita | null>(null);
  const [esperaACitar, setEsperaACitar] = useState<Espera | null>(null);

  const dia = useMemo(() => addDays(new Date(), offset), [offset]);
  const citas = citasDelDia(db, barberia.id, dia);
  const servicios = serviciosDe(db, barberia.id);
  const sillas = sillasDe(db, barberia.id);
  const activas = sillas.filter((s) => s.activa);
  const visibles = filtro === 'todas' ? citas : citas.filter((c) => c.sillaId === filtro);
  const barberos = db.barberos.filter((b) => b.barberiaId === barberia.id);
  const yoId = db.sesion?.barberoId ?? barberos[0]?.id ?? null;

  const clave = diaClave(dia);
  const esperas = (db.esperas ?? []).filter(
    (e) =>
      e.barberiaId === barberia.id &&
      (e.estado === 'esperando' || e.estado === 'ofrecido') &&
      e.desde <= clave &&
      (!e.hasta || e.hasta >= clave),
  );

  /** Citas y minutos que come cada silla ese día. */
  const cuenta = activas.map((silla) => {
    const suyas = citas.filter((c) => c.sillaId === silla.id);
    const minutos = suyas.reduce((t, c) => t + (servicioDe(db, c.servicioId)?.minutos ?? 0), 0);
    return { silla, citas: suyas.length, minutos };
  });

  const copiar = async () => {
    const url = `${window.location.origin}/cita/${barberia.slug}`;
    try {
      await navigator.clipboard.writeText(url);
      toast('Enlace de reservas copiado', 'ok');
    } catch {
      toast('No se pudo copiar en este navegador', 'aviso');
    }
  };

  const avisar = (espera: Espera) => {
    const servicio = servicioDe(db, espera.servicioId)?.nombre ?? 'tu cita';
    const cuando = espera.oferta
      ? `el ${fechaCorta(fechaInput(new Date(espera.oferta.inicio)))} a las ${fmtHora(espera.oferta.inicio)}`
      : null;
    const texto = cuando
      ? `Hola ${primerNombre(espera.nombre)}. Se ha liberado un hueco ${cuando} en ${barberia.nombre}. ¿Te lo guardo?`
      : `Hola ${primerNombre(espera.nombre)}. Estás en la lista de espera de ${barberia.nombre} para ${servicio}. Te aviso en cuanto se libere un hueco.`;
    const url = enlaceWhatsappTelefono(espera.telefono, texto);
    if (url) window.open(url, '_blank', 'noopener');
    else toast('Ese cliente no tiene un teléfono válido', 'aviso');
  };

  const crear = async (datos: {
    clienteId: string;
    servicioId: string;
    hora: string;
    sillaId: string | null;
    barberoId: string | null;
    cadaSemanas: number;
    veces: number;
  }) => {
    const inicio = instanteEnZona(dia, datos.hora, barberia.zona).toISOString();
    try {
      if (datos.cadaSemanas > 0) {
        const r = await crearSerie({
          clienteId: datos.clienteId,
          servicioId: datos.servicioId,
          inicio,
          cadaSemanas: datos.cadaSemanas,
          veces: datos.veces,
          sillaId: datos.sillaId,
          barberoId: datos.barberoId,
        });
        setNueva(false);
        if (r.saltadas.length) {
          toast(
            `Serie creada con ${r.creadas.length} ${r.creadas.length === 1 ? 'cita' : 'citas'}. ${r.saltadas.length} fechas estaban ocupadas y se saltaron.`,
            'aviso',
          );
        } else {
          toast(
            `Serie creada: ${r.creadas.length} citas cada ${datos.cadaSemanas} ${datos.cadaSemanas === 1 ? 'semana' : 'semanas'}.`,
            'ok',
          );
        }
        return;
      }
      await crearCita({
        clienteId: datos.clienteId,
        servicioId: datos.servicioId,
        inicio,
        origen: 'manual',
        sillaId: datos.sillaId,
        barberoId: datos.barberoId,
      });
      setNueva(false);
      toast('Cita creada', 'ok');
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudo crear la cita', 'aviso');
    }
  };

  const nSerie = serieACancelar?.serieId
    ? db.citas.filter(
        (c) =>
          c.serieId === serieACancelar.serieId &&
          (c.estado === 'pendiente' || c.estado === 'confirmada'),
      ).length
    : 0;

  return (
    <Shell barberia={barberia} activo="/barbero/agenda">
      <div className="pt-5">
        <Eyebrow>Agenda</Eyebrow>
        <div className="mt-1.5 flex items-end justify-between gap-3">
          <h1 className="font-serif text-[27px] leading-none tracking-tight text-ink">
            {etiquetaDia(dia)}
          </h1>
          <div className="flex items-center gap-1">
            <button
              onClick={() => setOffset((v) => v - 1)}
              aria-label="Día anterior"
              className="rounded-[3px] border border-line p-1.5 text-muted hover:bg-paper-2 hover:text-ink"
            >
              <ChevronLeft size={15} />
            </button>
            <button
              onClick={() => setOffset(0)}
              disabled={offset === 0}
              className="rounded-[3px] border border-line px-2 py-1.5 text-[10.5px] font-bold uppercase tracking-[0.08em] text-muted hover:bg-paper-2 hover:text-ink disabled:opacity-40"
            >
              Hoy
            </button>
            <button
              onClick={() => setOffset((v) => v + 1)}
              aria-label="Día siguiente"
              className="rounded-[3px] border border-line p-1.5 text-muted hover:bg-paper-2 hover:text-ink"
            >
              <ChevronRight size={15} />
            </button>
          </div>
        </div>

        <div className="mt-3 flex items-center justify-between">
          <span className="num text-[11px] text-faint">
            {citas.length} {citas.length === 1 ? 'cita' : 'citas'}
          </span>
          <button
            onClick={copiar}
            className="inline-flex items-center gap-1.5 text-[10.5px] font-semibold text-muted transition-colors hover:text-ink"
          >
            <Copy size={11} /> Enlace de reservas
          </button>
        </div>

        <div className="mt-1">
          <Btn
            v="outline"
            t="sm"
            className="mt-2 w-full border-dashed"
            onClick={() => setNueva(true)}
          >
            Nueva cita
          </Btn>
        </div>
      </div>

      {/* REPARTO POR SILLA */}
      {activas.length > 1 && (
        <div className="mt-4 grid grid-cols-2 gap-2">
          {cuenta.map(({ silla, citas: n, minutos }) => (
            <button
              key={silla.id}
              onClick={() => setFiltro(filtro === silla.id ? 'todas' : silla.id)}
              className={cn(
                'rounded-[4px] border px-3 py-2.5 text-left transition-colors',
                filtro === silla.id
                  ? 'border-[var(--brand)] bg-paper'
                  : 'border-line bg-paper hover:border-ink/25',
              )}
            >
              <p className="truncate text-[10px] font-bold uppercase tracking-[0.14em] text-faint">
                {silla.nombre}
              </p>
              <p className="num mt-1 font-serif text-[22px] leading-none text-ink">{n}</p>
              <p className="mt-1 text-[10.5px] text-muted">
                {n === 0 ? 'libre todo el día' : fmtDuracion(minutos) + ' de trabajo'}
              </p>
            </button>
          ))}
        </div>
      )}

      {filtro !== 'todas' && (
        <button
          onClick={() => setFiltro('todas')}
          className="mt-2 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-muted underline decoration-line underline-offset-4 hover:text-ink"
        >
          Ver todas las sillas
        </button>
      )}

      {/* LISTA DE ESPERA */}
      {esperas.length > 0 && (
        <section className="mt-4 rounded-[4px] border border-line bg-paper px-3.5 py-3">
          <div className="flex items-center justify-between">
            <Eyebrow>Lista de espera</Eyebrow>
            <span className="num text-[11px] text-faint">{esperas.length}</span>
          </div>
          <ul className="mt-1 divide-y divide-line-soft">
            {esperas.map((e) => (
              <li key={e.id} className="py-2.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-[13px] font-semibold text-ink">
                      {e.nombre || 'Sin nombre'}
                    </p>
                    <p className="mt-0.5 text-[11px] leading-snug text-muted">
                      {servicioDe(db, e.servicioId)?.nombre ?? 'Cualquier servicio'} ·{' '}
                      {rangoEspera(e)}
                      {e.preferencia !== 'cualquiera' &&
                        ` · ${e.preferencia === 'manana' ? 'mañanas' : 'tardes'}`}
                    </p>
                    {e.oferta && (
                      <p className="mt-1 text-[10.5px] text-olive">
                        Hueco ofrecido: {fechaCorta(fechaInput(new Date(e.oferta.inicio)))} a las{' '}
                        {fmtHora(e.oferta.inicio)}
                      </p>
                    )}
                  </div>
                  <a
                    href={`tel:${e.telefono}`}
                    className="shrink-0 text-[10.5px] text-muted underline decoration-line underline-offset-4 hover:text-ink"
                  >
                    {e.telefono}
                  </a>
                </div>
                <div className="mt-1.5 flex flex-wrap gap-x-3.5 gap-y-1">
                  <Accion onClick={() => setEsperaACitar(e)}>Dar cita</Accion>
                  <Accion onClick={() => avisar(e)}>Avisar</Accion>
                  <Accion
                    onClick={() => {
                      void marcarEspera(e.id, 'caducado');
                      toast('Quitada de la lista de espera', 'info');
                    }}
                  >
                    Quitar
                  </Accion>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {visibles.length === 0 ? (
        <div className="mt-5">
          <EmptyState
            titulo="Día sin citas"
            texto={`Comparte el enlace de reservas y las citas llegarán aquí como pendientes de confirmar.`}
            accion={
              <Btn v="ghost" t="sm" onClick={copiar}>
                <Copy size={12} /> Copiar enlace
              </Btn>
            }
          />
        </div>
      ) : (
        <ul className="mt-3">
          {visibles.map((c) => {
            const cliente = clienteDe(db, c.clienteId);
            const silla = sillaDe(db, c.sillaId);
            const servicio = servicioDe(db, c.servicioId);
            if (!cliente) return null;
            const abierta = c.estado === 'pendiente' || c.estado === 'confirmada';
            const pasada = new Date(c.inicio).getTime() < Date.now();

            return (
              <li key={c.id} className="border-b border-line-soft py-4">
                <div className="flex items-start gap-3.5">
                  <div className="w-14 shrink-0">
                    <span
                      className={cn(
                        'num block font-serif text-[21px] leading-none tracking-tight',
                        pasada && abierta ? 'text-clay' : 'text-ink',
                      )}
                    >
                      {fmtHora(c.inicio)}
                    </span>
                    <span className="mt-1 block text-[9.5px] uppercase tracking-[0.1em] text-faint">
                      {silla ? silla.nombre : 'sin silla'}
                    </span>
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        to={`/barbero/clientes/${cliente.id}`}
                        className="truncate text-[15px] font-semibold leading-tight text-ink hover:underline"
                      >
                        {cliente.nombre}
                      </Link>
                      <Pill tono={TONO[c.estado]}>{ETIQUETA_CITA[c.estado]}</Pill>
                      {c.serieId && (
                        <span className="inline-flex items-center gap-1 text-[9.5px] font-semibold uppercase tracking-[0.08em] text-faint">
                          <Repeat size={10} /> cada {c.serieCadaSemanas ?? 2} sem
                        </span>
                      )}
                    </div>

                    <p className="mt-1 text-[12.5px] text-muted">
                      {servicio?.nombre ?? 'Servicio'} · {servicio ? fmtDuracion(servicio.minutos) : ''}
                      {servicio ? ` · ${fmtEuros(servicio.precio)}` : ''}{' '}
                      <span className="text-faint">· {ETIQUETA_ORIGEN[c.origen]}</span>
                    </p>

                    {abierta && (
                      <div className="mt-2 flex flex-wrap gap-x-3.5 gap-y-1">
                        <Accion onClick={() => setEditando(c)}>Editar</Accion>
                        {c.estado === 'pendiente' && (
                          <Accion
                            onClick={() => {
                              cambiarEstadoCita(c.id, 'confirmada');
                              toast('Cita confirmada', 'ok');
                            }}
                          >
                            Confirmar
                          </Accion>
                        )}
                        <Accion
                          onClick={() => {
                            cambiarEstadoCita(c.id, 'no_vino');
                            toast('Marcada como no vino', 'info');
                          }}
                        >
                          No vino
                        </Accion>
                        <Accion
                          onClick={() => {
                            cambiarEstadoCita(c.id, 'cancelada');
                            toast('Cita cancelada', 'info');
                          }}
                        >
                          Cancelar
                        </Accion>
                      </div>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {nueva && (
        <NuevaCita
          dia={dia}
          servicios={servicios}
          sillas={activas}
          barberos={barberos}
          yoId={yoId}
          clientes={db.clientes.filter((c) => c.barberiaId === barberia.id)}
          onClose={() => setNueva(false)}
          onCrear={crear}
        />
      )}

      {editando && (
        <EditarCita
          cita={editando}
          barberia={barberia}
          servicios={servicios}
          sillas={sillas}
          barberos={barberos}
          onClose={() => setEditando(null)}
          onCancelarSerie={() => setSerieACancelar(editando)}
        />
      )}

      <Confirmar
        open={!!serieACancelar}
        titulo="Cancelar la serie"
        texto={`Se cancelarán ${nSerie} ${
          nSerie === 1 ? 'cita' : 'citas'
        } de esta serie. Las que ya pasaron no cambian.`}
        etiquetaConfirmar="Cancelar la serie"
        peligro
        nota="Los huecos quedan libres y se ofrecen a la lista de espera."
        onConfirm={() => {
          if (!serieACancelar?.serieId) return;
          void cancelarSerie(serieACancelar.serieId);
          setEditando(null);
          toast('Serie cancelada', 'info');
        }}
        onClose={() => setSerieACancelar(null)}
      />

      {esperaACitar && (
        <DarCita
          espera={esperaACitar}
          dia={dia}
          barberia={barberia}
          servicios={servicios}
          clientes={db.clientes.filter((c) => c.barberiaId === barberia.id)}
          onClose={() => setEsperaACitar(null)}
        />
      )}
    </Shell>
  );
}

function Accion({ children, onClick }: { children: React.ReactNode; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-ink-soft underline decoration-line underline-offset-4 transition-colors hover:text-ink"
    >
      {children}
    </button>
  );
}

function NuevaCita({
  dia,
  servicios,
  sillas,
  barberos,
  yoId,
  clientes,
  onClose,
  onCrear,
}: {
  dia: Date;
  servicios: { id: string; nombre: string }[];
  sillas: { id: string; nombre: string }[];
  barberos: { id: string; nombre: string }[];
  yoId: string | null;
  clientes: { id: string; nombre: string }[];
  onClose: () => void;
  onCrear: (datos: {
    clienteId: string;
    servicioId: string;
    hora: string;
    sillaId: string | null;
    barberoId: string | null;
    cadaSemanas: number;
    veces: number;
  }) => Promise<void>;
}) {
  const [clienteId, setClienteId] = useState('');
  const [servicioId, setServicioId] = useState('');
  const [hora, setHora] = useState('10:00');
  const [sillaId, setSillaId] = useState('');
  const [barberoId, setBarberoId] = useState(yoId ?? '');
  const [cadaSemanas, setCadaSemanas] = useState(0);
  const [veces, setVeces] = useState(6);
  const [guardando, setGuardando] = useState(false);

  const valido = !!clienteId && !!servicioId && /^\d{2}:\d{2}$/.test(hora);

  const guardar = async () => {
    if (!valido || guardando) return;
    setGuardando(true);
    try {
      await onCrear({
        clienteId,
        servicioId,
        hora,
        sillaId: sillaId || null,
        barberoId: barberoId || null,
        cadaSemanas,
        veces,
      });
    } finally {
      setGuardando(false);
    }
  };

  return (
    <Sheet
      open
      onClose={onClose}
      titulo="Nueva cita"
      descripcion={`Para el ${dia.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' })}.`}
      pie={
        <Btn className="w-full" disabled={!valido || guardando} onClick={() => void guardar()}>
          {cadaSemanas > 0 ? 'Crear serie' : 'Crear cita'}
        </Btn>
      }
    >
      <div className="space-y-4">
        <Field label="Cliente" requerido>
          <select
            value={clienteId}
            onChange={(e) => setClienteId(e.target.value)}
            className={inputClases}
          >
            <option value="">Elige un cliente…</option>
            {clientes
              .slice()
              .sort((a, b) => a.nombre.localeCompare(b.nombre))
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nombre}
                </option>
              ))}
          </select>
        </Field>

        <Field label="Servicio" requerido>
          <select
            value={servicioId}
            onChange={(e) => setServicioId(e.target.value)}
            className={inputClases}
          >
            <option value="">Elige un servicio…</option>
            {servicios.map((s) => (
              <option key={s.id} value={s.id}>
                {s.nombre}
              </option>
            ))}
          </select>
        </Field>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Hora" requerido>
            <input
              type="time"
              value={hora}
              onChange={(e) => setHora(e.target.value)}
              step={300}
              className={inputClases}
            />
          </Field>
          <Field label="Puesto">
            <select
              value={sillaId}
              onChange={(e) => setSillaId(e.target.value)}
              className={inputClases}
            >
              <option value="">El que quede libre</option>
              {sillas.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.nombre}
                </option>
              ))}
            </select>
          </Field>
        </div>

        {barberos.length > 1 && (
          <Field label="Profesional">
            <select
              value={barberoId}
              onChange={(e) => setBarberoId(e.target.value)}
              className={inputClases}
            >
              <option value="">Sin asignar</option>
              {barberos.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.nombre}
                </option>
              ))}
            </select>
          </Field>
        )}

        <Field label="Repetir">
          <select
            value={cadaSemanas}
            onChange={(e) => setCadaSemanas(Number(e.target.value))}
            className={inputClases}
          >
            <option value={0}>Una sola vez</option>
            <option value={1}>Cada semana</option>
            <option value={2}>Cada 2 semanas</option>
            <option value={3}>Cada 3 semanas</option>
            <option value={4}>Cada 4 semanas</option>
          </select>
        </Field>

        {cadaSemanas > 0 && (
          <>
            <Field label="Cuántas citas en total">
              <select
                value={veces}
                onChange={(e) => setVeces(Number(e.target.value))}
                className={inputClases}
              >
                {[2, 3, 4, 5, 6, 8, 10, 12].map((n) => (
                  <option key={n} value={n}>
                    {n} citas
                  </option>
                ))}
              </select>
            </Field>
            <p className="text-[11.5px] leading-relaxed text-muted">
              Se repiten la misma hora, el mismo puesto y el mismo profesional. Si una fecha ya
              está ocupada, se salta y se te avisa.
            </p>
          </>
        )}
      </div>
    </Sheet>
  );
}

function EditarCita({
  cita,
  barberia,
  servicios,
  sillas,
  barberos,
  onClose,
  onCancelarSerie,
}: {
  cita: Cita;
  barberia: Barberia;
  servicios: { id: string; nombre: string }[];
  sillas: { id: string; nombre: string; activa: boolean }[];
  barberos: { id: string; nombre: string }[];
  onClose: () => void;
  onCancelarSerie: () => void;
}) {
  const [fecha, setFecha] = useState(fechaInput(new Date(cita.inicio)));
  const [hora, setHora] = useState(fmtHora(cita.inicio));
  const [servicioId, setServicioId] = useState(cita.servicioId);
  const [sillaId, setSillaId] = useState(cita.sillaId ?? '');
  const [barberoId, setBarberoId] = useState(cita.barberoId ?? '');
  const [guardando, setGuardando] = useState(false);

  const guardar = async () => {
    if (guardando || !servicioId || !/^\d{2}:\d{2}$/.test(hora)) return;
    setGuardando(true);
    try {
      const inicio = instanteEnZona(diaDesdeInput(fecha), hora, barberia.zona).toISOString();
      const ok = await editarCita({
        citaId: cita.id,
        inicio,
        servicioId,
        sillaId: sillaId || null,
        barberoId: barberoId || null,
      });
      if (ok) {
        onClose();
        toast('Cita movida', 'ok');
      }
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudo mover la cita', 'aviso');
    } finally {
      setGuardando(false);
    }
  };

  return (
    <Sheet
      open
      onClose={onClose}
      titulo="Editar cita"
      descripcion="Cambia la hora, el servicio o el puesto. El cliente no recibe aviso automático."
      pie={
        <Btn className="w-full" disabled={guardando} onClick={() => void guardar()}>
          Guardar cambios
        </Btn>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Día" requerido>
            <input
              type="date"
              value={fecha}
              onChange={(e) => setFecha(e.target.value)}
              className={inputClases}
            />
          </Field>
          <Field label="Hora" requerido>
            <input
              type="time"
              value={hora}
              onChange={(e) => setHora(e.target.value)}
              step={300}
              className={inputClases}
            />
          </Field>
        </div>

        <Field label="Servicio" requerido>
          <select
            value={servicioId}
            onChange={(e) => setServicioId(e.target.value)}
            className={inputClases}
          >
            {servicios.map((s) => (
              <option key={s.id} value={s.id}>
                {s.nombre}
              </option>
            ))}
          </select>
        </Field>

        <Field label="Puesto">
          <select
            value={sillaId}
            onChange={(e) => setSillaId(e.target.value)}
            className={inputClases}
          >
            <option value="">El que quede libre</option>
            {sillas
              .filter((s) => s.activa || s.id === cita.sillaId)
              .map((s) => (
                <option key={s.id} value={s.id}>
                  {s.nombre}
                  {s.activa ? '' : ' (retirado)'}
                </option>
              ))}
          </select>
        </Field>

        {barberos.length > 1 && (
          <Field label="Profesional">
            <select
              value={barberoId}
              onChange={(e) => setBarberoId(e.target.value)}
              className={inputClases}
            >
              <option value="">Sin asignar</option>
              {barberos.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.nombre}
                </option>
              ))}
            </select>
          </Field>
        )}

        {cita.serieId && (
          <div className="rounded-[3px] border border-line bg-paper px-3.5 py-3">
            <p className="flex items-center gap-1.5 text-[11.5px] font-semibold text-ink">
              <Repeat size={12} /> Forma parte de una serie
            </p>
            <p className="mt-1 text-[11.5px] leading-relaxed text-muted">
              Este cambio solo mueve esta cita. Las demás siguen como estaban.
            </p>
            <button
              onClick={onCancelarSerie}
              className="mt-2 text-[10.5px] font-semibold uppercase tracking-[0.06em] text-danger underline decoration-line underline-offset-4"
            >
              Cancelar toda la serie
            </button>
          </div>
        )}
      </div>
    </Sheet>
  );
}

function DarCita({
  espera,
  dia,
  barberia,
  servicios,
  clientes,
  onClose,
}: {
  espera: Espera;
  dia: Date;
  barberia: Barberia;
  servicios: { id: string; nombre: string; minutos: number }[];
  clientes: Cliente[];
  onClose: () => void;
}) {
  const [servicioId, setServicioId] = useState(espera.servicioId ?? servicios[0]?.id ?? '');
  const [slots, setSlots] = useState<string[] | null>(null);
  const [hora, setHora] = useState('');
  const [guardando, setGuardando] = useState(false);

  const minutos = servicios.find((s) => s.id === servicioId)?.minutos ?? 30;

  useEffect(() => {
    let vivo = true;
    setSlots(null);
    setHora('');
    huecosPublicos(barberia.slug, dia, minutos, barberia.zona)
      .then((h) => {
        if (!vivo) return;
        setSlots(h);
        setHora(h[0] ?? '');
      })
      .catch(() => {
        if (vivo) setSlots([]);
      });
    return () => {
      vivo = false;
    };
  }, [barberia.slug, barberia.zona, dia, minutos]);

  const guardar = async () => {
    if (!servicioId || !hora || guardando) return;
    setGuardando(true);
    try {
      const existente = clientes.find(
        (c) =>
          c.id === espera.clienteId ||
          c.telefono.replace(/\D/g, '').slice(-9) === espera.telefono.slice(-9),
      );
      const clienteId =
        existente?.id ??
        (
          await crearCliente({
            nombre: espera.nombre || 'Cliente de la lista de espera',
            telefono: espera.telefono,
            comoCorta: '',
            notas: 'Llegó desde la lista de espera.',
            preferencias: '',
            consentimientos: {
              datos: true,
              avisos: true,
              marketing: false,
              fidelidad: false,
              preferencias: false,
              promociones: false,
            },
          })
        ).id;

      await crearCita({
        clienteId,
        servicioId,
        inicio: instanteEnZona(dia, hora, barberia.zona).toISOString(),
        origen: 'manual',
      });
      await marcarEspera(espera.id, 'resuelto');
      toast('Cita creada desde la lista de espera', 'ok');
      onClose();
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudo crear la cita', 'aviso');
    } finally {
      setGuardando(false);
    }
  };

  return (
    <Sheet
      open
      onClose={onClose}
      titulo="Dar cita"
      descripcion={`${espera.nombre} · ${espera.telefono} · ${etiquetaDia(dia)}.`}
      pie={
        <Btn
          className="w-full"
          disabled={!servicioId || !hora || guardando}
          onClick={() => void guardar()}
        >
          Crear cita
        </Btn>
      }
    >
      <div className="space-y-4">
        <Field label="Servicio" requerido>
          <select
            value={servicioId}
            onChange={(e) => setServicioId(e.target.value)}
            className={inputClases}
          >
            {servicios.map((s) => (
              <option key={s.id} value={s.id}>
                {s.nombre}
              </option>
            ))}
          </select>
        </Field>

        <Field label="Hora libre" requerido>
          {slots === null ? (
            <p className="text-[12px] text-muted">Buscando huecos…</p>
          ) : slots.length === 0 ? (
            <p className="rounded-[3px] border border-dashed border-line px-3 py-2.5 text-[12px] text-muted">
              Ese día ya no quedan huecos para este servicio.
            </p>
          ) : (
            <select value={hora} onChange={(e) => setHora(e.target.value)} className={inputClases}>
              {slots.map((h) => (
                <option key={h} value={h}>
                  {h}
                </option>
              ))}
            </select>
          )}
        </Field>

        <p className="text-[11px] leading-relaxed text-muted">
          Al crear la cita, {primerNombre(espera.nombre)} sale de la lista de espera. Si no es
          cliente todavía, se crea su ficha con estos datos.
        </p>
      </div>
    </Sheet>
  );
}
