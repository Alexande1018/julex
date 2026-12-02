import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  Check,
  Copy,
  Gift,
  MessageCircle,
  Package,
  Share2,
  Smartphone,
} from 'lucide-react';
import { useDb } from '../lib/store';
import { barberiaActiva } from '../lib/derive';
import {
  cargarEntreColegas,
  enlaceInvitacion,
  mensajeInvitacion,
  solicitarLlaveros,
  textoEstado,
  type PanelEntreColegas,
  type RecomendacionPanel,
} from '../lib/entreColegas';
import { fmtEuros } from '../lib/format';
import { PRECIO_LLAVERO } from '../lib/precios';
import { Shell } from '../components/Shell';
import { LlaveroArte } from '../components/LlaveroArte';
import {
  Btn,
  EmptyState,
  Eyebrow,
  Field,
  Pill,
  Rule,
  Sheet,
  Stat,
  cn,
  inputClases,
  toast,
} from '../components/ui';

const ETIQUETA_PEDIDO: Record<string, string> = {
  pedido: 'En preparación',
  enviado: 'Enviado',
  entregado: 'Entregado',
  cancelado: 'Cancelado',
};

/** Sumas acumuladas de bloques disponibles, en el mismo orden que el canje. */
function opcionesRecompensa(recomendaciones: RecomendacionPanel[], disponibles: number): number[] {
  const bloques = recomendaciones
    .filter((r) => r.estado === 'disponible')
    .slice()
    .sort((a, b) => {
      const da = a.disponible_en ? new Date(a.disponible_en).getTime() : Number.MAX_SAFE_INTEGER;
      const db = b.disponible_en ? new Date(b.disponible_en).getTime() : Number.MAX_SAFE_INTEGER;
      if (da !== db) return da - db;
      return new Date(a.creada_en).getTime() - new Date(b.creada_en).getTime();
    });

  const salida: number[] = [];
  let total = 0;
  for (const b of bloques) {
    total += b.llaveros;
    if (total <= disponibles && !salida.includes(total)) salida.push(total);
  }
  if (!salida.includes(disponibles)) salida.push(disponibles);
  return salida.filter((n) => n > 0).sort((a, b) => b - a);
}

export default function EntreColegas() {
  const db = useDb();
  const barberia = barberiaActiva(db);
  const [params] = useSearchParams();
  const quiereSolicitar = params.get('solicitar') === '1';

  const [panel, setPanel] = useState<PanelEntreColegas | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [mensaje, setMensaje] = useState('');
  const [mensajeTocado, setMensajeTocado] = useState(false);
  const [copiado, setCopiado] = useState('');
  const [reclamar, setReclamar] = useState(false);
  const [recompensa, setRecompensa] = useState(0);
  const [pagados, setPagados] = useState(0);
  const [enviando, setEnviando] = useState(false);

  const cargar = async () => {
    setCargando(true);
    setError('');
    try {
      const p = await cargarEntreColegas();
      setPanel(p);
      if (!mensajeTocado) setMensaje(mensajeInvitacion(p.codigo));
      if (quiereSolicitar && p.resumen.disponibles > 0) {
        setRecompensa(p.resumen.disponibles);
        setReclamar(true);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo cargar Entre colegas.');
    } finally {
      setCargando(false);
    }
  };

  useEffect(() => {
    void cargar();
    // Solo al entrar. Las acciones refrescan a mano.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [barberia.id]);

  const enlace = panel ? enlaceInvitacion(panel.codigo) : '';
  const disponibles = panel?.resumen.disponibles ?? 0;
  const opciones = useMemo(
    () => (panel ? opcionesRecompensa(panel.recomendaciones, disponibles) : []),
    [panel, disponibles],
  );

  const total = recompensa + pagados;
  const importe = pagados * PRECIO_LLAVERO;
  const pedidoValido = total >= 5 && total <= 200;

  if (cargando) {
    return (
      <Shell barberia={barberia} activo="/barbero/panel">
        <div className="pt-8">
          <span className="eyebrow">JULEX Entre Colegas</span>
          <p className="mt-2 font-serif text-[20px] text-ink">Cargando tus recomendaciones…</p>
        </div>
      </Shell>
    );
  }

  if (error || !panel) {
    return (
      <Shell barberia={barberia} activo="/barbero/panel">
        <div className="pt-6">
          <Link
            to="/barbero/panel"
            className="inline-flex items-center gap-1.5 text-[11px] font-medium text-muted hover:text-ink"
          >
            <ArrowLeft size={13} /> Volver al panel
          </Link>
          <div className="mt-5">
            <EmptyState
              titulo="Entre colegas no está disponible"
              texto={error || 'Vuelve a intentarlo en un momento.'}
              accion={
                <Btn v="outline" t="sm" onClick={() => void cargar()}>
                  Reintentar
                </Btn>
              }
            />
          </div>
        </div>
      </Shell>
    );
  }

  const copiar = async (texto: string, etiqueta: string) => {
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(etiqueta);
      toast(`${etiqueta} copiado`, 'ok');
      window.setTimeout(() => setCopiado(''), 2000);
    } catch {
      toast('No se pudo copiar en este navegador', 'aviso');
    }
  };

  const abrirWhatsapp = () => {
    const texto = mensaje.trim() || mensajeInvitacion(panel.codigo);
    window.open(`https://wa.me/?text=${encodeURIComponent(texto)}`, '_blank', 'noopener');
  };

  const compartir = async () => {
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title: 'JULEX Entre Colegas',
          text: mensaje,
          url: enlace,
        });
        return;
      } catch {
        /* el usuario cerró el diálogo: no es un error */
      }
    }
    await copiar(enlace, 'Enlace');
  };

  const abrirReclamo = () => {
    setRecompensa(disponibles);
    setPagados(0);
    setReclamar(true);
  };

  const solicitar = async () => {
    if (!pedidoValido || enviando) return;
    setEnviando(true);
    try {
      const r = await solicitarLlaveros(recompensa, pagados);
      setReclamar(false);
      toast(
        `Pedido creado: ${r.cantidad} ${r.cantidad === 1 ? 'llavero' : 'llaveros'}.`,
        'ok',
      );
      await cargar();
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudo crear el pedido', 'aviso');
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Shell barberia={barberia} activo="/barbero/panel">
      <div className="pt-5">
        <Link
          to="/barbero/panel"
          className="inline-flex items-center gap-1.5 text-[11px] font-medium text-muted hover:text-ink"
        >
          <ArrowLeft size={13} /> Panel
        </Link>
        <Eyebrow className="mt-4">JULEX Entre Colegas</Eyebrow>
        <h1 className="mt-1.5 max-w-[28ch] font-serif text-[28px] leading-[1.08] tracking-tight text-ink sm:text-[32px]">
          Los buenos negocios se recomiendan entre colegas.
        </h1>
        <p className="mt-2 max-w-[52ch] text-[12.5px] leading-relaxed text-muted">
          Recomienda JULEX a otro negocio. Cuando se una con tu enlace y complete su primer pago,
          tú ganas 5 llaveros para tus clientes.
        </p>
      </div>

      {!panel.activo && (
        <div className="mt-4 rounded-[3px] border border-bronze/40 bg-bronze/5 px-3.5 py-3">
          <p className="text-[12px] leading-relaxed text-ink-soft">
            El programa está en pausa. Puedes seguir solicitando los llaveros que ya hayas ganado.
          </p>
        </div>
      )}

      {disponibles > 0 && (
        <section className="mt-5 overflow-hidden rounded-[5px] border border-sage/40 bg-sage/5">
          <div className="flex items-center gap-3 px-4 py-4">
            <span className="grid size-10 shrink-0 place-items-center rounded-full border border-sage/40 bg-paper text-olive">
              <Gift size={17} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-serif text-[20px] leading-tight text-ink">
                Tienes {disponibles} {disponibles === 1 ? 'llavero esperando' : 'llaveros esperando'} por ti.
              </p>
              <p className="mt-0.5 text-[11.5px] leading-relaxed text-muted">
                Solicítalos cuando quieras; se preparan y se envían como cualquier otro pedido.
              </p>
            </div>
          </div>
          <div className="border-t border-sage/30 bg-paper/60 px-4 py-2.5">
            <Btn t="sm" onClick={abrirReclamo}>
              Solicitar mis llaveros
            </Btn>
          </div>
        </section>
      )}

      <div className="mt-5 grid grid-cols-2 gap-4 rounded-[4px] border border-line bg-paper px-4 py-4 sm:grid-cols-4">
        <Stat valor={panel.resumen.incorporados} etiqueta="Se han unido" nota="Con tu enlace" />
        <Stat valor={panel.resumen.pendientes} etiqueta="Pendientes" nota="Aún sin completar" />
        <Stat valor={panel.resumen.ganados} etiqueta="Llaveros ganados" nota="En total" />
        <Stat valor={panel.resumen.disponibles} etiqueta="Para solicitar" nota="Ahora mismo" />
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-[1.05fr_0.95fr]">
        <section className="rounded-[4px] border border-line bg-paper px-4 py-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <Eyebrow>Tu invitación</Eyebrow>
              <p className="mt-1.5 text-[12px] leading-relaxed text-muted">
                Comparte este enlace. El código es permanente y solo puede atribuirse a un negocio.
              </p>
            </div>
            <div className="hidden shrink-0 sm:block">
              <LlaveroArte className="h-[72px] w-[84px]" />
            </div>
          </div>

          <div className="mt-3 rounded-[3px] border border-line bg-ivory px-3 py-2.5">
            <div className="flex items-center gap-2">
              <span className="num truncate text-[12.5px] text-ink-soft">{enlace}</span>
              <button
                onClick={() => void copiar(enlace, 'Enlace')}
                className="ml-auto inline-flex shrink-0 items-center gap-1 text-[10px] font-bold uppercase tracking-[0.06em] text-ink-soft hover:text-ink"
              >
                {copiado === 'Enlace' ? <Check size={11} /> : <Copy size={11} />}
                {copiado === 'Enlace' ? 'Copiado' : 'Copiar'}
              </button>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="eyebrow">Código</span>
            <button
              onClick={() => void copiar(panel.codigo, 'Código')}
              className="num rounded-[2px] border border-line bg-ivory px-2.5 py-1.5 text-[16px] font-semibold tracking-[0.18em] text-ink hover:border-ink/30"
            >
              {panel.codigo}
            </button>
            <span className="text-[10.5px] text-faint">Se puede escribir a mano en el alta.</span>
          </div>

          <div className="mt-4">
            <Field label="Mensaje para WhatsApp" hint="Puedes cambiarlo antes de enviarlo">
              <textarea
                value={mensaje}
                onChange={(e) => {
                  setMensaje(e.target.value);
                  setMensajeTocado(true);
                }}
                rows={4}
                className={cn(inputClases, 'resize-none text-[12.5px] leading-relaxed')}
              />
            </Field>
          </div>

          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
            <Btn t="sm" onClick={abrirWhatsapp} className="w-full">
              <MessageCircle size={13} /> WhatsApp
            </Btn>
            <Btn v="outline" t="sm" onClick={() => void compartir()} className="w-full">
              <Share2 size={13} /> Compartir
            </Btn>
            <Btn
              v="ghost"
              t="sm"
              onClick={() => void copiar(enlace, 'Enlace')}
              className="w-full"
            >
              <Copy size={13} /> Copiar enlace
            </Btn>
          </div>

          <p className="mt-2 flex items-start gap-1.5 text-[10px] leading-relaxed text-faint">
            <Smartphone size={11} className="mt-[2px] shrink-0" />
            En el móvil, «Compartir» abre las opciones del sistema. En el ordenador copia el enlace.
          </p>
        </section>

        <section className="rounded-[4px] border border-line bg-paper px-4 py-4">
          <Eyebrow>Así de fácil</Eyebrow>
          <ol className="mt-2.5 space-y-3">
            {[
              ['Comparte tu enlace', 'Por WhatsApp o como prefieras.'],
              ['Tu colega se da de alta', 'Con tu código, desde el enlace.'],
              ['Llega su primer pago', 'Cuando se confirma, empieza la validación.'],
              ['Ganas 5 llaveros', 'Se suman a los que ya tengas.'],
            ].map(([titulo, texto], i) => (
              <li key={titulo} className="flex gap-3">
                <span className="num mt-0.5 grid size-6 shrink-0 place-items-center rounded-full border border-line bg-ivory text-[11px] text-ink-soft">
                  {i + 1}
                </span>
                <span>
                  <span className="block text-[12.5px] font-semibold text-ink">{titulo}</span>
                  <span className="mt-0.5 block text-[11.5px] leading-relaxed text-muted">{texto}</span>
                </span>
              </li>
            ))}
          </ol>
          <Rule className="my-3.5" />
          <p className="text-[10.5px] leading-relaxed text-faint">
            La validación es de {panel.dias_validacion} días y protege a los dos: si el negocio
            cancelara o devolviera el pago, la recompensa no se genera. Tú no tienes que hacer nada.
          </p>
        </section>
      </div>

      <section className="mt-6">
        <div className="flex items-baseline justify-between">
          <Eyebrow>Tus recomendaciones</Eyebrow>
          <span className="num text-[11px] text-faint">{panel.recomendaciones.length}</span>
        </div>

        {panel.recomendaciones.length === 0 ? (
          <div className="mt-2 rounded-[4px] border border-dashed border-line px-4 py-5">
            <p className="text-[12px] leading-relaxed text-muted">
              Todavía no has invitado a nadie. Cuando tu primer colega se una, lo verás aquí con su
              estado, sin datos de facturación ni detalles privados.
            </p>
          </div>
        ) : (
          <ul className="mt-2 divide-y divide-line-soft rounded-[4px] border border-line bg-paper px-4">
            {panel.recomendaciones.map((r) => {
              const estado = textoEstado(r.estado, r.llaveros);
              return (
                <li key={r.id} className="py-3.5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-[13px] font-semibold text-ink">
                        {r.origen === 'ajuste' ? 'Ajuste del equipo' : r.nombre || 'Negocio invitado'}
                      </p>
                      <p className="mt-0.5 text-[10.5px] text-faint">
                        {new Date(r.creada_en).toLocaleDateString('es-ES', {
                          day: 'numeric',
                          month: 'long',
                          year: 'numeric',
                        })}
                        {r.estado === 'disponible' && r.disponible_en
                          ? ` · disponible desde el ${new Date(r.disponible_en).toLocaleDateString('es-ES', {
                              day: 'numeric',
                              month: 'long',
                            })}`
                          : ''}
                      </p>
                    </div>
                    <Pill tono={estado.tono}>{estado.etiqueta}</Pill>
                  </div>
                  <p className="mt-1 text-[11.5px] leading-relaxed text-muted">
                    {estado.texto}
                    {r.estado === 'invalidada' ? '' : ` · ${r.llaveros} llaveros.`}
                  </p>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {panel.pedidos.length > 0 && (
        <section className="mt-6">
          <Eyebrow>Tus pedidos de recompensa</Eyebrow>
          <ul className="mt-2 divide-y divide-line-soft rounded-[4px] border border-line bg-paper px-4">
            {panel.pedidos.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-3 py-3">
                <Package size={15} className="shrink-0 text-faint" />
                <div className="min-w-0 flex-1">
                  <p className="text-[12.5px] font-semibold text-ink">
                    {p.llaveros_recompensa} de recompensa
                    {p.llaveros_pagados > 0 ? ` + ${p.llaveros_pagados} de pago` : ''}
                  </p>
                  <p className="text-[10.5px] text-muted">
                    {new Date(p.creado_en).toLocaleDateString('es-ES')}
                    {p.importe_material > 0 ? ` · ${fmtEuros(p.importe_material)} de material` : ' · sin coste'}
                  </p>
                </div>
                <Pill tono={p.estado === 'entregado' ? 'ok' : p.estado === 'cancelado' ? 'danger' : 'neutral'}>
                  {ETIQUETA_PEDIDO[p.estado] ?? p.estado}
                </Pill>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="mt-6 rounded-[4px] border border-line-soft bg-ivory px-4 py-3.5">
        <p className="text-[10.5px] leading-relaxed text-faint">
          Entre colegas no es un programa de afiliación económica: no hay comisiones, rankings ni
          niveles. Solo llaveros para que tus clientes vuelvan. Las recompensas no caducan mientras
          tu suscripción siga activa.
        </p>
      </div>

      <Sheet
        open={reclamar}
        onClose={() => setReclamar(false)}
        titulo="Solicitar mis llaveros"
        descripcion="Se preparan y se envían como cualquier pedido. Puedes combinar recompensa y llaveros de pago."
        pie={
          <Btn
            className="w-full"
            disabled={!pedidoValido || enviando}
            onClick={() => void solicitar()}
          >
            {enviando ? 'Creando pedido…' : `Solicitar ${total} ${total === 1 ? 'llavero' : 'llaveros'}`}
          </Btn>
        }
      >
        <div className="space-y-4">
          <Field label="Llaveros de recompensa" hint={`Disponibles: ${disponibles}`}>
            <select
              value={recompensa}
              onChange={(e) => setRecompensa(Number(e.target.value))}
              className={inputClases}
              disabled={disponibles === 0}
            >
              {opciones.length === 0 && <option value={0}>No tienes llaveros disponibles</option>}
              {opciones.map((n) => (
                <option key={n} value={n}>
                  {n === disponibles ? `Todos (${n}) · 0 €` : `${n} · 0 €`}
                </option>
              ))}
              {disponibles > 0 && !opciones.includes(0) && (
                <option value={0}>Ninguno de recompensa</option>
              )}
            </select>
          </Field>

          <Field label="Llaveros adicionales" hint={`${fmtEuros(PRECIO_LLAVERO)} por llavero`}>
            <div className="flex items-center justify-between rounded-[3px] border border-line bg-paper px-3.5 py-3">
              <button
                onClick={() => setPagados((n) => Math.max(0, n - 5))}
                className="inline-flex size-8 items-center justify-center rounded-[2px] border border-line text-[16px] text-ink-soft"
                aria-label="Quitar cinco llaveros"
              >
                −
              </button>
              <span className="num font-serif text-[24px] leading-none text-ink">{pagados}</span>
              <button
                onClick={() => setPagados((n) => Math.min(50, n + 5))}
                className="inline-flex size-8 items-center justify-center rounded-[2px] border border-line text-[16px] text-ink-soft"
                aria-label="Añadir cinco llaveros"
              >
                +
              </button>
            </div>
          </Field>

          <div className="rounded-[3px] border border-line bg-paper px-3.5 py-3">
            <div className="flex items-baseline justify-between text-[12px] text-ink-soft">
              <span>Llaveros de recompensa</span>
              <span className="num">{recompensa} × 0 €</span>
            </div>
            <div className="mt-1.5 flex items-baseline justify-between text-[12px] text-ink-soft">
              <span>Llaveros adicionales</span>
              <span className="num">
                {pagados} × {fmtEuros(PRECIO_LLAVERO)}
              </span>
            </div>
            <div className="mt-2 flex items-baseline justify-between border-t border-line-soft pt-2">
              <span className="text-[12px] font-semibold text-ink">Total</span>
              <span className="num font-serif text-[19px] leading-none text-ink">
                {total} {total === 1 ? 'llavero' : 'llaveros'}
              </span>
            </div>
            <div className="mt-1 flex items-baseline justify-between text-[11.5px] text-muted">
              <span>Subtotal material</span>
              <span className="num">{fmtEuros(importe)}</span>
            </div>
            <p className="mt-1 text-[10px] text-faint">Antes de impuestos y gastos de envío.</p>
          </div>

          {!pedidoValido && (
            <p className="text-[11px] leading-relaxed text-clay">
              El pedido mínimo es de 5 llaveros en total.
            </p>
          )}

          <p className="text-[10.5px] leading-relaxed text-faint">
            Los llaveros de recompensa quedan reservados al crear el pedido. Si se cancela antes de
            prepararse, vuelven a tu saldo. No se descuentan definitivamente hasta que el pedido se
            confirma.
          </p>
        </div>
      </Sheet>
    </Shell>
  );
}
