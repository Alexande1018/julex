import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, MessageCircle, Sparkles, TrendingUp, UserMinus } from 'lucide-react';
import { useDb } from '../lib/store';
import { haySupabase, supabase } from '../lib/supabase';
import type { Cliente } from '../lib/types';
import { peticionBajaCliente, registrarMensaje } from '../lib/actions';
import {
  actividadSemanal,
  barberiaActiva,
  clientesActivos,
  clientesInactivos,
  ingresosDelMes,
  llaverosActivos,
  resumenLlaveros,
} from '../lib/derive';
import { fmtEuros, primerNombre, telefonoBonito } from '../lib/format';
import { enlaceWhatsapp, resumenCompanero, type Sugerencia } from '../lib/companero';
import { Shell } from '../components/Shell';
import { TarjetaEntreColegas } from '../components/TarjetaEntreColegas';
import {
  Btn,
  Eyebrow,
  Pill,
  Rule,
  Sheet,
  Stat,
  cn,
  inputClases,
  toast,
} from '../components/ui';

const ETIQUETA_SUGERENCIA: Record<Sugerencia['tipo'], string> = {
  recordatorio: 'Recordatorio',
  hueco: 'Hueco libre',
  reactivacion: 'Vuelve',
  resena: 'Reseña',
  cumple: 'Cumpleaños',
};

export default function Panel() {
  const db = useDb();
  const barberia = barberiaActiva(db);
  const [recordar, setRecordar] = useState<string | null>(null);
  const [pedidas, setPedidas] = useState<Set<string>>(new Set());
  const [resenas, setResenas] = useState<
    {
      id: string;
      cliente_id: string;
      programada_para: string;
      clientes: { nombre: string; telefono: string | null } | null;
    }[]
  >([]);
  const [resenasHist, setResenasHist] = useState<{ cliente_id: string; enviada_en: string | null }[]>([]);
  const [sugerencia, setSugerencia] = useState<Sugerencia | null>(null);

  const clientes = db.clientes.filter((c) => c.barberiaId === barberia.id);
  const activos = clientesActivos(db, barberia.id, 30);
  const llaveros = resumenLlaveros(db, barberia.id);
  const activosLlavero = llaverosActivos(db, barberia.id);
  const semanas = actividadSemanal(db, barberia.id, 8);
  const inactivos = clientesInactivos(db, barberia.id, 60);
  const ingresos = ingresosDelMes(db, barberia.id);
  const companero = resumenCompanero(db, barberia.id, db.mensajes, resenasHist);

  const ahora = new Date();
  const citasMes = db.citas.filter((c) => {
    if (c.barberiaId !== barberia.id) return false;
    if (c.estado === 'cancelada') return false;
    const d = new Date(c.inicio);
    return d.getMonth() === ahora.getMonth() && d.getFullYear() === ahora.getFullYear();
  });
  const porOrigen = (origen: string) => citasMes.filter((c) => c.origen === origen).length;

  const maxSemana = Math.max(1, ...semanas.map((s) => s.visitas));
  const totalSemanas = semanas.reduce((s, w) => s + w.visitas, 0);

  useEffect(() => {
    if (!haySupabase || !supabase) return;
    void supabase
      .from('resenas')
      .select('id, cliente_id, programada_para, clientes(nombre, telefono)')
      .eq('estado', 'pendiente')
      .lte('programada_para', new Date().toISOString())
      .order('programada_para')
      .then(({ data }) => setResenas((data ?? []) as unknown as typeof resenas));

    // Historial de reseñas para medir el resultado del compañero.
    const desde = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString();
    void supabase
      .from('resenas')
      .select('cliente_id, enviada_en')
      .eq('barberia_id', barberia.id)
      .gte('creada_en', desde)
      .then(({ data }) => setResenasHist((data ?? []) as { cliente_id: string; enviada_en: string | null }[]));
  }, [barberia.id]);

  const textoResena = (nombre: string) =>
    `Hola ${nombre.split(' ')[0]}, gracias por tu visita a ${barberia.nombre}. Si te apetece, déjanos una reseña: ${barberia.googleResenaUrl}`;

  const enviarResena = async (r: (typeof resenas)[number], canal: 'sms' | 'whatsapp') => {
    const nombre = r.clientes?.nombre ?? '';
    const tel = (r.clientes?.telefono ?? '').replace(/[^\d+]/g, '');
    const texto = textoResena(nombre || 'hola');

    if (!barberia.googleResenaUrl) {
      toast('Pon antes el enlace de reseñas en Ajustes', 'aviso');
      return;
    }
    if (tel.length < 6) {
      toast('Ese cliente no tiene teléfono', 'aviso');
      return;
    }

    if (canal === 'whatsapp') {
      const t = tel.startsWith('34') && tel.length >= 11 ? tel : tel.length === 9 ? `34${tel}` : tel;
      window.open(`https://wa.me/${t}?text=${encodeURIComponent(texto)}`, '_blank', 'noopener');
    } else {
      const movil = /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);
      if (!movil) {
        await navigator.clipboard.writeText(texto).catch(() => undefined);
        toast('Texto copiado: pégalo en un SMS', 'info');
      } else {
        const sep = /iPhone|iPad/i.test(navigator.userAgent) ? '&' : '?';
        window.location.href = `sms:${tel}${sep}body=${encodeURIComponent(texto)}`;
      }
    }

    if (supabase) {
      await supabase
        .from('resenas')
        .update({ estado: 'enviada', enviada_en: new Date().toISOString(), canal })
        .eq('id', r.id);
      setResenas((x) => x.filter((y) => y.id !== r.id));
    }
    // Se registra también como mensaje del compañero para medir el resultado.
    void registrarMensaje({
      clienteId: r.cliente_id,
      tipo: 'resena',
      canal,
      texto,
      motivo: 'resena',
    });
  };

  const descartarResena = async (id: string) => {
    if (!supabase) return;
    await supabase.from('resenas').update({ estado: 'descartada' }).eq('id', id);
    setResenas((x) => x.filter((y) => y.id !== id));
  };

  const enlaceCita = `${window.location.origin}/cita/${barberia.slug}`;
  const mensajeCita = (c: Cliente) =>
    `En ${barberia.nombre} te están esperando. ¿Quieres apartar tu cita? Pide la tuya aquí: ${enlaceCita}`;

  /** WhatsApp necesita el número en formato internacional, sin signos. */
  const telInternacional = (tel: string) => {
    const d = tel.replace(/\D/g, '');
    if (d.startsWith('34') && d.length >= 11) return d;
    if (d.startsWith('0')) return `34${d.slice(1)}`;
    if (d.length === 9) return `34${d}`;
    return d;
  };

  const abrirWhatsapp = (c: Cliente) => {
    const tel = telInternacional(c.telefono);
    if (tel.length < 9) {
      toast('Este cliente no tiene un teléfono válido', 'aviso');
      return;
    }
    window.open(`https://wa.me/${tel}?text=${encodeURIComponent(mensajeCita(c))}`, '_blank', 'noopener');
  };

  const abrirSms = (c: Cliente) => {
    const texto = mensajeCita(c);
    const tel = c.telefono.replace(/[^\d+]/g, '');
    const movil = /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent) && tel.length > 5;
    if (!movil) {
      void navigator.clipboard
        .writeText(texto)
        .then(() => toast('Texto copiado: pégalo en un SMS', 'info'))
        .catch(() => toast('No se pudo copiar el texto', 'aviso'));
      return;
    }
    const sep = /iPhone|iPad/i.test(navigator.userAgent) ? '&' : '?';
    window.location.href = `sms:${tel}${sep}body=${encodeURIComponent(texto)}`;
  };

  const clienteRecordar = recordar ? clientes.find((c) => c.id === recordar) : undefined;

  const pedirBaja = async (clienteId: string) => {
    const enviada = await peticionBajaCliente(clienteId);
    if (!enviada) {
      toast('No se pudo enviar la petición', 'aviso');
      return;
    }
    setPedidas((x) => new Set(x).add(clienteId));
    toast('Solicitud enviada al administrador', 'ok');
  };

  /** Abre WhatsApp o la app de SMS, registra el envío y marca la reseña. */
  const enviarSugerencia = (s: Sugerencia, canal: 'whatsapp' | 'sms') => {
    const tel = s.cliente.telefono.replace(/\D/g, '');
    if (tel.length < 6) {
      toast('Ese cliente no tiene teléfono', 'aviso');
      return;
    }

    if (canal === 'whatsapp') {
      const url = enlaceWhatsapp(s.cliente, s.mensaje);
      if (!url) {
        toast('Ese cliente no tiene teléfono', 'aviso');
        return;
      }
      window.open(url, '_blank', 'noopener');
    } else {
      const movil = /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);
      if (!movil) {
        void navigator.clipboard
          .writeText(s.mensaje)
          .then(() => toast('Texto copiado: pégalo en un SMS', 'info'))
          .catch(() => toast('No se pudo copiar', 'aviso'));
      } else {
        const sep = /iPhone|iPad/i.test(navigator.userAgent) ? '&' : '?';
        window.location.href = `sms:${tel}${sep}body=${encodeURIComponent(s.mensaje)}`;
      }
    }

    void registrarMensaje({
      clienteId: s.cliente.id,
      tipo: s.tipoMensaje,
      canal,
      texto: s.mensaje,
      motivo: s.tipo,
      inicio: s.inicio ?? null,
    });

    if (supabase && s.tipo === 'resena') {
      void supabase
        .from('resenas')
        .update({ estado: 'enviada', enviada_en: new Date().toISOString(), canal })
        .eq('barberia_id', barberia.id)
        .eq('cliente_id', s.cliente.id)
        .eq('estado', 'pendiente');
      setResenas((x) => x.filter((r) => r.cliente_id !== s.cliente.id));
    }

    setSugerencia(null);
    toast(
      canal === 'sms'
        ? 'SMS preparado. Queda registrado para medir el resultado.'
        : 'Abierto WhatsApp. Queda registrado para medir el resultado.',
      'ok',
    );
  };

  return (
    <Shell barberia={barberia} activo="/barbero/panel">
      <div className="pt-5">
        <Eyebrow>Panel</Eyebrow>
        <h1 className="mt-1.5 font-serif text-[27px] leading-none tracking-tight text-ink">
          Tu negocio en números
        </h1>
        <p className="mt-2 text-[12px] leading-relaxed text-muted">
          Todo sale de las visitas y citas registradas en JULEX. Nada estimado a ojo.
        </p>
      </div>

      <TarjetaEntreColegas />

      <section className="mt-5 rounded-[4px] border border-line bg-paper px-4 py-[18px]">
        <div className="flex items-start justify-between gap-3">
          <h2 className="max-w-[34ch] font-serif text-[22px] leading-[1.15] text-ink">
            {companero.saludo}
          </h2>
          <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full border border-line text-[var(--brand)]">
            <Sparkles size={13} strokeWidth={1.8} />
          </span>
        </div>
        <p className="mt-1.5 text-[12.5px] leading-relaxed text-ink-soft">{companero.briefing}</p>

        {companero.sugerencias.length > 0 && (
          <div className="mt-3.5 space-y-2">
            {companero.sugerencias.slice(0, 5).map((s) => (
              <article key={s.id} className="rounded-[3px] border border-line bg-ivory px-3.5 py-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[12.5px] font-semibold leading-snug text-ink">{s.titulo}</p>
                    <p className="mt-0.5 text-[11.5px] leading-relaxed text-muted">{s.texto}</p>
                  </div>
                  <span className="shrink-0 rounded-[2px] border border-line bg-paper px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-[0.08em] text-muted">
                    {ETIQUETA_SUGERENCIA[s.tipo]}
                  </span>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <Btn t="sm" v="outline" onClick={() => setSugerencia(s)}>
                    <MessageCircle size={12} /> Preparar mensaje
                  </Btn>
                  <Link
                    to={`/barbero/clientes/${s.cliente.id}`}
                    className="text-[10.5px] font-semibold text-muted underline decoration-line underline-offset-4 hover:text-ink"
                  >
                    Ver ficha
                  </Link>
                </div>
              </article>
            ))}
          </div>
        )}

        <div className="mt-4 border-t border-line-soft pt-3">
          <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-faint">
            Lo que ha hecho tu compañero este mes
          </p>
          <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2.5 sm:grid-cols-5">
            <div>
              <p className="num font-serif text-[18px] leading-none text-ink">{companero.impacto.recordatorios}</p>
              <p className="mt-1 text-[10px] leading-tight text-faint">recordatorios</p>
            </div>
            <div>
              <p className="num font-serif text-[18px] leading-none text-ink">
                {companero.impacto.huecosOcupados}
                <span className="text-[11px] text-faint">/{companero.impacto.huecosOfrecidos}</span>
              </p>
              <p className="mt-1 text-[10px] leading-tight text-faint">huecos ocupados</p>
            </div>
            <div>
              <p className="num font-serif text-[18px] leading-none text-ink">{companero.impacto.recuperados}</p>
              <p className="mt-1 text-[10px] leading-tight text-faint">clientes que volvieron</p>
            </div>
            <div>
              <p className="num font-serif text-[18px] leading-none text-ink">{companero.impacto.resenas}</p>
              <p className="mt-1 text-[10px] leading-tight text-faint">reseñas conseguidas</p>
            </div>
            <div>
              <p className="num font-serif text-[18px] leading-none text-ink">
                {fmtEuros(companero.impacto.facturacion)}
              </p>
              <p className="mt-1 text-[10px] leading-tight text-faint">facturación atribuible</p>
            </div>
          </div>
          <p className="mt-2 text-[10px] leading-relaxed text-faint">
            Solo se cuenta lo comprobable: un mensaje cuenta como recuperación si ese cliente vuelve
            después; un hueco, si la cita se crea en ese mismo rato. Ventana de 30 días.
          </p>
        </div>
      </section>

      <Link
        to="/panel/recepcion"
        className="mt-5 flex items-center gap-3.5 rounded-[4px] border border-line bg-paper px-4 py-3.5 transition-colors hover:border-ink/25"
      >
        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-paper-2 text-[var(--brand)]">
          <MessageCircle size={18} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className="text-[13px] font-semibold text-ink">Recepción por WhatsApp</span>
            <Pill tono="brand">10 €/mes</Pill>
          </span>
          <span className="mt-0.5 block text-[11.5px] leading-relaxed text-muted">
            Contesta, pide citas y toma recados mientras estás con un cliente.
          </span>
        </span>
        <ArrowUpRight size={15} className="shrink-0 text-faint" />
      </Link>

      <section className="mt-6 grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-4">
        <Stat valor={clientes.length} etiqueta="Clientes" nota={`${activos.length} activos en 30 días`} />
        <Stat
          valor={llaveros.activos}
          etiqueta="Llaveros activos"
          nota={`${llaveros.sinAsignar} sin asignar`}
        />
        <Stat valor={citasMes.length} etiqueta="Citas del mes" nota={`${porOrigen('qr')} por QR`} />
        <Stat
          valor={fmtEuros(ingresos)}
          etiqueta="Ingresos del mes"
          nota="A precio de tarifa"
          grande={false}
        />
      </section>

      <Rule className="my-6" />

      <section>
        <div className="flex items-baseline justify-between">
          <Eyebrow>Actividad · 8 semanas</Eyebrow>
          <span className="num text-[11px] text-muted">{totalSemanas} visitas</span>
        </div>

        <div className="mt-4 flex items-end gap-1.5">
          {semanas.map((s, i) => {
            const alto = Math.max(3, Math.round((s.visitas / maxSemana) * 78));
            const ultima = i === semanas.length - 1;
            return (
              <div key={s.etiqueta} className="flex flex-1 flex-col items-center justify-end gap-1">
                <span className="num text-[9.5px] leading-none text-faint">{s.visitas || ''}</span>
                <div
                  className={cn(
                    'w-full rounded-t-[1px] transition-[height] duration-300',
                    s.visitas === 0 ? 'bg-line' : ultima ? 'bg-[var(--brand)]' : 'bg-ink/35',
                  )}
                  style={{ height: `${alto}px` }}
                  title={`${s.etiqueta}: ${s.visitas} visitas`}
                />
                <span className="num text-[8.5px] leading-none text-faint">{s.etiqueta}</span>
              </div>
            );
          })}
        </div>
        <p className="mt-2 text-[10.5px] text-faint">
          Cada barra es una semana. La última, la que termina hoy.
        </p>
      </section>

      <Rule className="my-6" />

      <section id="resenas">
        {resenas.length > 0 && (
          <>
            <div className="flex items-baseline justify-between">
              <Eyebrow>Reseñas pendientes</Eyebrow>
              <span className="num text-[11px] text-clay">{resenas.length}</span>
            </div>
            <p className="mt-1.5 text-[11.5px] leading-relaxed text-muted">
              Estos clientes salieron hace más de dos horas. Un mensaje con el enlace de tu ficha de
              Google y listo.
            </p>
            <ul className="mt-1">
              {resenas.map((r) => (
                <li
                  key={r.id}
                  className="flex flex-wrap items-center gap-2 border-b border-line-soft py-2.5 last:border-0"
                >
                  <span className="min-w-0 flex-1 truncate text-[13px] text-ink">
                    {r.clientes?.nombre}
                  </span>
                  <div className="flex gap-1.5">
                    <button
                      onClick={() => void enviarResena(r, 'whatsapp')}
                      className="inline-flex items-center gap-1 rounded-[2px] border border-line px-2 py-1 text-[9.5px] font-bold uppercase tracking-[0.08em] text-ink-soft hover:border-ink/30 hover:text-ink"
                    >
                      WhatsApp
                    </button>
                    <button
                      onClick={() => void enviarResena(r, 'sms')}
                      className="inline-flex items-center gap-1 rounded-[2px] border border-line px-2 py-1 text-[9.5px] font-bold uppercase tracking-[0.08em] text-ink-soft hover:border-ink/30 hover:text-ink"
                    >
                      SMS
                    </button>
                    <button
                      onClick={() => void descartarResena(r.id)}
                      className="rounded-[2px] px-2 py-1 text-[9.5px] font-bold uppercase tracking-[0.08em] text-faint hover:text-clay"
                    >
                      Descartar
                    </button>
                  </div>
                </li>
              ))}
            </ul>
            <Rule className="my-6" />
          </>
        )}

        <div id="sin-venir" className="flex items-baseline justify-between scroll-mt-24">
          <Eyebrow>Sin venir más de 60 días</Eyebrow>
          <span className="num text-[11px] text-faint">{inactivos.length}</span>
        </div>

        {inactivos.length === 0 ? (
          <p className="mt-2 text-[12.5px] leading-relaxed text-muted">
            No hay nadie perdido ahora mismo. Es buena señal.
          </p>
        ) : (
          <ul className="mt-1">
            {inactivos.map(({ cliente, dias }) => {
              const consentimiento = cliente.consentimientos.promociones || cliente.consentimientos.marketing;
              return (
                <li
                  key={cliente.id}
                  className="flex items-center gap-3 border-b border-line-soft py-2.5 last:border-0"
                >
                  <span className="num w-9 shrink-0 font-serif text-[14px] text-clay">{dias} d</span>
                  <Link
                    to={`/barbero/clientes/${cliente.id}`}
                    className="min-w-0 flex-1 truncate text-[13px] text-ink hover:underline"
                  >
                    {cliente.nombre}
                  </Link>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      onClick={() => void pedirBaja(cliente.id)}
                      disabled={pedidas.has(cliente.id)}
                      title={
                        pedidas.has(cliente.id)
                          ? 'Solicitud enviada al administrador'
                          : 'Pedir al administrador que retire su llavero'
                      }
                      className="inline-flex items-center gap-1 rounded-[2px] border border-line px-2 py-1 text-[9.5px] font-bold uppercase tracking-[0.08em] text-ink-soft transition-colors enabled:hover:border-clay/50 enabled:hover:text-clay disabled:opacity-35"
                    >
                      <UserMinus size={10} /> {pedidas.has(cliente.id) ? 'Pedida' : 'Baja'}
                    </button>
                    <button
                      onClick={() => setRecordar(cliente.id)}
                      disabled={!consentimiento}
                      title={
                        consentimiento
                          ? 'Enviar un mensaje con el enlace para pedir cita'
                          : 'Sin consentimiento para promociones'
                      }
                      className="inline-flex items-center gap-1 rounded-[2px] border border-line px-2 py-1 text-[9.5px] font-bold uppercase tracking-[0.08em] text-ink-soft transition-colors enabled:hover:border-ink/30 enabled:hover:text-ink disabled:opacity-35"
                    >
                      <MessageCircle size={10} /> Mensaje
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        <p className="mt-2 text-[10.5px] leading-relaxed text-faint">
          «Baja» pide al administrador que retire el llavero; no se ejecuta solo. «Mensaje» abre tu
          aplicación de SMS con el texto y el enlace listos, y solo está disponible si el cliente
          aceptó promociones.
        </p>
      </section>

      <Rule className="my-6" />

      <section className="grid gap-4 sm:grid-cols-2">
        <div className="rounded-[4px] border border-line bg-paper px-4 py-3.5">
          <Eyebrow>Origen de las citas</Eyebrow>
          <div className="mt-2.5 flex gap-4">
            <div>
              <p className="num font-serif text-[20px] leading-none text-ink">{porOrigen('qr')}</p>
              <p className="eyebrow mt-1">QR</p>
            </div>
            <div>
              <p className="num font-serif text-[20px] leading-none text-ink">{porOrigen('llavero')}</p>
              <p className="eyebrow mt-1">Llavero</p>
            </div>
            <div>
              <p className="num font-serif text-[20px] leading-none text-ink">
                {porOrigen('manual') + porOrigen('web')}
              </p>
              <p className="eyebrow mt-1">Otros</p>
            </div>
          </div>
        </div>

        <div className="rounded-[4px] border border-line bg-paper px-4 py-3.5">
          <Eyebrow>Llaveros</Eyebrow>
          <div className="mt-2.5 flex items-center justify-between">
            <div>
              <p className="num font-serif text-[20px] leading-none text-ink">{llaveros.activos}</p>
              <p className="eyebrow mt-1">activos de {llaveros.total}</p>
            </div>
            <Link
              to="/barbero/clientes"
              className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-muted hover:text-ink"
            >
              Asignar <ArrowUpRight size={11} />
            </Link>
          </div>
          <div className="mt-3 h-1 w-full overflow-hidden rounded-full bg-line">
            <div
              className="h-full rounded-full bg-[var(--brand)]"
              style={{ width: `${(llaveros.activos / Math.max(1, llaveros.total)) * 100}%` }}
            />
          </div>
        </div>
      </section>

      <p className="mt-4 flex items-start gap-1.5 text-[10.5px] leading-relaxed text-faint">
        <TrendingUp size={12} className="mt-0.5 shrink-0" />
        Los ingresos se calculan con las visitas registradas a precio de tarifa. La caja real —efectivo,
        tarjeta, bonos— llega en la siguiente entrega.
      </p>

      <Sheet
        open={!!sugerencia}
        onClose={() => setSugerencia(null)}
        titulo="Mensaje preparado"
        descripcion={
          sugerencia
            ? `${sugerencia.cliente.nombre} · ${telefonoBonito(sugerencia.cliente.telefono)}`
            : ''
        }
        pie={
          <div className="flex flex-col gap-2">
            <Btn onClick={() => sugerencia && enviarSugerencia(sugerencia, 'whatsapp')}>
              <MessageCircle size={14} /> Abrir WhatsApp
            </Btn>
            <Btn v="outline" onClick={() => sugerencia && enviarSugerencia(sugerencia, 'sms')}>
              Enviar por SMS
            </Btn>
            <Btn
              v="quiet"
              onClick={() => {
                if (!sugerencia) return;
                void navigator.clipboard
                  .writeText(sugerencia.mensaje)
                  .then(() => toast('Texto copiado', 'info'))
                  .catch(() => toast('No se pudo copiar', 'aviso'));
              }}
            >
              Copiar el texto
            </Btn>
          </div>
        }
      >
        {sugerencia && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <Pill tono="brand">{ETIQUETA_SUGERENCIA[sugerencia.tipo]}</Pill>
              <span className="text-[11px] text-muted">
                {sugerencia.cliente.consentimientos.avisos || sugerencia.cliente.consentimientos.marketing
                  ? 'Con consentimiento'
                  : 'Sin consentimiento'}
              </span>
            </div>
            <p className="rounded-[3px] border border-line bg-paper px-3.5 py-3 font-serif text-[14px] italic leading-relaxed text-ink">
              {sugerencia.mensaje}
            </p>
            <p className="text-[11px] leading-relaxed text-faint">
              Se envía desde tu WhatsApp o tu app de mensajes, con tu número. JULEX no usa la API de
              Meta ni guarda la conversación: solo registra que has preparado el mensaje para poder medir
              si funciona. En el ordenador, SMS copia el texto para que lo pegues.
            </p>
          </div>
        )}
      </Sheet>

      <Sheet
        open={!!recordar}
        onClose={() => setRecordar(null)}
        titulo="Recordatorio de visita"
        descripcion={
          clienteRecordar
            ? `${clienteRecordar.nombre} · ${telefonoBonito(clienteRecordar.telefono)}`
            : ''
        }
        pie={
          <div className="flex flex-col gap-2">
            <div className="flex gap-2">
              <Btn
                v="outline"
                className="flex-1"
                onClick={() => {
                  if (!clienteRecordar) return;
                  abrirSms(clienteRecordar);
                  registrarMensaje({
                    clienteId: clienteRecordar.id,
                    tipo: 'reactivacion',
                    canal: 'sms',
                    texto: mensajeCita(clienteRecordar),
                  });
                  setRecordar(null);
                }}
              >
                SMS
              </Btn>
              <Btn
                className="flex-1"
                onClick={() => {
                  if (!clienteRecordar) return;
                  abrirWhatsapp(clienteRecordar);
                  registrarMensaje({
                    clienteId: clienteRecordar.id,
                    tipo: 'reactivacion',
                    canal: 'whatsapp',
                    texto: mensajeCita(clienteRecordar),
                  });
                  setRecordar(null);
                }}
              >
                WhatsApp
              </Btn>
            </div>
            <Btn
              v="quiet"
              onClick={() => {
                if (!clienteRecordar) return;
                void navigator.clipboard
                  .writeText(mensajeCita(clienteRecordar))
                  .then(() => toast('Texto copiado', 'info'))
                  .catch(() => toast('No se pudo copiar', 'aviso'));
              }}
            >
              Copiar el texto
            </Btn>
          </div>
        }
      >
        {clienteRecordar && (
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <Pill tono="ok">Con consentimiento</Pill>
              <span className="text-[11px] text-muted">Promociones aceptadas</span>
            </div>
            <p className="rounded-[3px] border border-line bg-paper px-3.5 py-3 font-serif text-[14px] italic leading-relaxed text-ink">
              {mensajeCita(clienteRecordar)}
            </p>
            <p className="break-all rounded-[3px] border border-line bg-ivory px-3 py-2 text-[11px] text-muted">
              {enlaceCita}
            </p>
            <p className="text-[11px] leading-relaxed text-faint">
              SMS abre la aplicación de mensajes del móvil; WhatsApp abre el chat en la app o en
              WhatsApp Web. En los dos casos el mensaje sale de tu número y queda registrado aquí. En
              el ordenador, el SMS no puede abrirse: usa WhatsApp o «Copiar el texto».
            </p>
          </div>
        )}
      </Sheet>
    </Shell>
  );
}
