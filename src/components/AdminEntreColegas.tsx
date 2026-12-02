import { useEffect, useState } from 'react';
import { AlertTriangle, Gift, RefreshCw, UserPlus } from 'lucide-react';
import { fmtEuros } from '../lib/format';
import {
  ajustarLlaveros,
  aprobarRecomendacion,
  cargarAdminEntreColegas,
  guardarConfigEntreColegas,
  invalidarRecomendacion,
  moverPedidoRecompensa,
  type AdminRecomendacion,
  type DatosAdminEntreColegas,
} from '../lib/entreColegasAdmin';
import {
  Btn,
  Eyebrow,
  Field,
  Pill,
  Sheet,
  Stat,
  cn,
  inputClases,
  toast,
} from './ui';

const ESTADO: Record<string, { etiqueta: string; tono: 'neutral' | 'ok' | 'warn' | 'danger' }> = {
  pendiente: { etiqueta: 'Pendiente', tono: 'warn' },
  pago_confirmado: { etiqueta: 'Pago confirmado', tono: 'warn' },
  en_validacion: { etiqueta: 'En validación', tono: 'warn' },
  disponible: { etiqueta: 'Disponible', tono: 'ok' },
  reservada: { etiqueta: 'Reservada', tono: 'ok' },
  canjeada: { etiqueta: 'Canjeada', tono: 'neutral' },
  invalidada: { etiqueta: 'Invalidada', tono: 'danger' },
};

const ESTADO_PEDIDO: Record<string, string> = {
  pedido: 'En preparación',
  enviado: 'Enviado',
  entregado: 'Entregado',
  cancelado: 'Cancelado',
};

export function AdminEntreColegas() {
  const [datos, setDatos] = useState<DatosAdminEntreColegas | null>(null);
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [config, setConfig] = useState({
    activo: true,
    llaveros: 5,
    dias: 30,
    coste: 2,
  });

  const [invalidando, setInvalidando] = useState<AdminRecomendacion | null>(null);
  const [motivo, setMotivo] = useState('');
  const [ajustando, setAjustando] = useState<AdminRecomendacion | null>(null);
  const [llaverosAjuste, setLlaverosAjuste] = useState(5);
  const [motivoAjuste, setMotivoAjuste] = useState('');

  const cargar = async () => {
    setCargando(true);
    try {
      const d = await cargarAdminEntreColegas();
      setDatos(d);
      setConfig({
        activo: d.config.activo,
        llaveros: d.config.llaveros_por_recomendacion,
        dias: d.config.dias_validacion,
        coste: Number(d.config.coste_unitario),
      });
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudo cargar Entre colegas', 'aviso');
    } finally {
      setCargando(false);
    }
  };

  useEffect(() => {
    void cargar();
  }, []);

  const guardar = async () => {
    if (guardando) return;
    if (config.llaveros < 1 || config.llaveros > 50) {
      toast('Los llaveros por recomendación deben estar entre 1 y 50.', 'aviso');
      return;
    }
    if (config.dias < 0 || config.dias > 365) {
      toast('Los días de validación deben estar entre 0 y 365.', 'aviso');
      return;
    }
    setGuardando(true);
    try {
      await guardarConfigEntreColegas({
        activo: config.activo,
        llaveros: config.llaveros,
        dias: config.dias,
        coste: config.coste,
      });
      toast('Configuración guardada', 'ok');
      await cargar();
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudo guardar', 'aviso');
    } finally {
      setGuardando(false);
    }
  };

  const confirmarInvalidar = async () => {
    if (!invalidando || motivo.trim().length < 4) return;
    try {
      await invalidarRecomendacion(invalidando.id, motivo.trim());
      toast('Recomendación invalidada', 'info');
      setInvalidando(null);
      setMotivo('');
      await cargar();
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudo invalidar', 'aviso');
    }
  };

  const confirmarAjuste = async () => {
    if (!ajustando || llaverosAjuste <= 0 || motivoAjuste.trim().length < 4) return;
    try {
      await ajustarLlaveros(ajustando.recomendador_id, llaverosAjuste, motivoAjuste.trim());
      toast(`${llaverosAjuste} llaveros añadidos a ${ajustando.recomendador}`, 'ok');
      setAjustando(null);
      setMotivoAjuste('');
      await cargar();
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudo ajustar', 'aviso');
    }
  };

  const mover = async (id: string, estado: 'enviado' | 'entregado' | 'cancelado') => {
    try {
      await moverPedidoRecompensa(id, estado);
      toast(
        estado === 'cancelado'
          ? 'Pedido cancelado; las recompensas vuelven al saldo.'
          : estado === 'entregado'
            ? 'Pedido marcado como entregado.'
            : 'Pedido marcado como enviado.',
        'ok',
      );
      await cargar();
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudo mover el pedido', 'aviso');
    }
  };

  const m = datos?.metricas;
  const conversion = m && m.total > 0 ? Math.round((m.convertidas / m.total) * 100) : 0;
  const cac = m && m.convertidas > 0 ? m.coste_estimado / m.convertidas : 0;
  const porcentajeRecomiendan =
    m && m.locales_activos > 0 ? Math.round((m.recomendadores / m.locales_activos) * 100) : 0;

  return (
    <section className="mt-8 border-t border-line pt-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Eyebrow>Entre colegas</Eyebrow>
          <h2 className="mt-1.5 font-serif text-[22px] leading-tight text-ink">
            Recomendaciones y llaveros
          </h2>
          <p className="mt-1 max-w-[64ch] text-[11.5px] leading-relaxed text-muted">
            El programa premia con llaveros físicos. Los premios solo se generan con un pago
            confirmado y una suscripción activa al vencer la validación.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Pill tono={datos?.config.activo ? 'ok' : 'danger'}>
            {datos?.config.activo ? 'Activo' : 'En pausa'}
          </Pill>
          <Btn v="quiet" t="sm" onClick={() => void cargar()} disabled={cargando}>
            <RefreshCw size={12} className={cargando ? 'animate-spin' : ''} /> Actualizar
          </Btn>
        </div>
      </div>

      {!datos ? (
        <p className="mt-4 text-[12px] text-muted">
          {cargando ? 'Cargando…' : 'No se pudo cargar la sección.'}
        </p>
      ) : (
        <>
          {/* CONFIGURACIÓN */}
          <div className="mt-4 rounded-[4px] border border-line bg-paper px-4 py-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[12.5px] font-semibold text-ink">Configuración</p>
              <label className="flex items-center gap-2 text-[11.5px] text-ink-soft">
                <input
                  type="checkbox"
                  checked={config.activo}
                  onChange={(e) => setConfig((c) => ({ ...c, activo: e.target.checked }))}
                  className="size-4 accent-ink"
                />
                Programa activo
              </label>
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              <Field label="Llaveros por recomendación">
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={config.llaveros}
                  onChange={(e) => setConfig((c) => ({ ...c, llaveros: Number(e.target.value) }))}
                  className={inputClases}
                />
              </Field>
              <Field label="Días de validación">
                <input
                  type="number"
                  min={0}
                  max={365}
                  value={config.dias}
                  onChange={(e) => setConfig((c) => ({ ...c, dias: Number(e.target.value) }))}
                  className={inputClases}
                />
              </Field>
              <Field label="Coste estimado por llavero">
                <input
                  type="number"
                  min={0}
                  step={0.1}
                  value={config.coste}
                  onChange={(e) => setConfig((c) => ({ ...c, coste: Number(e.target.value) }))}
                  className={inputClases}
                />
              </Field>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <Btn t="sm" onClick={() => void guardar()} disabled={guardando}>
                {guardando ? 'Guardando…' : 'Guardar configuración'}
              </Btn>
              <p className="text-[10.5px] leading-relaxed text-faint">
                Los cambios solo afectan a recomendaciones nuevas. Las ya creadas conservan su
                bloque y sus días.
              </p>
            </div>
          </div>

          {/* MÉTRICAS */}
          <div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-4 rounded-[4px] border border-line bg-paper px-4 py-4 sm:grid-cols-4">
            <Stat valor={m?.total ?? 0} etiqueta="Recomendaciones" nota={`${conversion}% conversión`} />
            <Stat valor={m?.convertidas ?? 0} etiqueta="De pago" nota="Primer pago confirmado" />
            <Stat valor={m?.en_validacion ?? 0} etiqueta="En validación" nota="Aún sin premio" />
            <Stat valor={m?.llaveros_generados ?? 0} etiqueta="Llaveros generados" nota="Histórico" />
            <Stat valor={m?.llaveros_disponibles ?? 0} etiqueta="Disponibles" nota="Sin canjear" />
            <Stat valor={m?.llaveros_reservados ?? 0} etiqueta="Reservados" nota="En pedido" />
            <Stat valor={m?.llaveros_entregados ?? 0} etiqueta="Entregados" nota="Confirmados" />
            <Stat
              valor={fmtEuros(m?.coste_estimado ?? 0)}
              etiqueta="Coste estimado"
              nota={`${fmtEuros(config.coste)}/llavero`}
            />
            <Stat
              valor={fmtEuros(m?.mrr_recomendados ?? 0)}
              etiqueta="MRR recomendados"
              nota="Estimado, cuota mensual"
            />
            <Stat
              valor={fmtEuros(cac)}
              etiqueta="Coste por captado"
              nota="Recompensas / convertidos"
            />
            <Stat
              valor={`${porcentajeRecomiendan}%`}
              etiqueta="Locales que recomiendan"
              nota={`${m?.recomendadores ?? 0} de ${m?.locales_activos ?? 0}`}
            />
            <Stat
              valor={m?.recomendados_activos ?? 0}
              etiqueta="Siguen activos"
              nota={`${m && m.convertidas > 0 ? Math.round(((m.recomendados_activos ?? 0) / m.convertidas) * 100) : 0}% retención`}
            />
            <Stat
              valor={m?.llaveros_pendientes ?? 0}
              etiqueta="Pendientes de entrega"
              nota="En pedidos abiertos"
            />
            <Stat valor={m?.incidencias ?? 0} etiqueta="Incidencias" nota="Para revisar" />
          </div>

          {datos.recomendaciones.length === 0 ? (
            <p className="mt-5 rounded-[4px] border border-dashed border-line px-4 py-5 text-[12px] text-muted">
              Todavía no hay recomendaciones.
            </p>
          ) : (
            <div className="mt-5">
              <div className="flex items-baseline justify-between">
                <Eyebrow>Recomendaciones</Eyebrow>
                <span className="num text-[11px] text-faint">{datos.recomendaciones.length}</span>
              </div>
              <ul className="mt-2 divide-y divide-line-soft rounded-[4px] border border-line bg-paper px-4">
                {datos.recomendaciones.map((r) => {
                  const e = ESTADO[r.estado] ?? { etiqueta: r.estado, tono: 'neutral' as const };
                  const bloqueada = r.estado === 'reservada' || r.estado === 'canjeada';
                  return (
                    <li key={r.id} className="py-3.5">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-[12.5px] font-semibold text-ink">
                            {r.origen === 'ajuste' ? (
                              <span className="inline-flex items-center gap-1">
                                <UserPlus size={12} /> Ajuste a {r.recomendador}
                              </span>
                            ) : (
                              <>
                                {r.recomendador} <span className="text-faint">recomendó a</span>{' '}
                                {r.recomendado}
                              </>
                            )}
                          </p>
                          <p className="mt-0.5 text-[10.5px] text-faint">
                            {new Date(r.creada_en).toLocaleDateString('es-ES')}
                            {r.codigo ? ` · ${r.codigo}` : ''} · {r.llaveros} llaveros
                          </p>
                          {r.revisar && (
                            <p className="mt-1.5 flex items-start gap-1.5 rounded-[2px] border border-bronze/30 bg-bronze/5 px-2 py-1.5 text-[10.5px] leading-relaxed text-bronze">
                              <AlertTriangle size={11} className="mt-[1px] shrink-0" />
                              {r.revisar_motivo || 'Revisar esta recompensa.'}
                            </p>
                          )}
                          {r.motivo && r.estado === 'invalidada' && (
                            <p className="mt-1 text-[10.5px] leading-relaxed text-muted">
                              Motivo: {r.motivo}
                            </p>
                          )}
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <Pill tono={e.tono}>{e.etiqueta}</Pill>
                          {r.revisar && r.estado !== 'invalidada' && (
                            <button
                              onClick={() => {
                                void aprobarRecomendacion(r.id)
                                  .then(async () => {
                                    toast('Recomendación aprobada', 'ok');
                                    await cargar();
                                  })
                                  .catch((e) =>
                                    toast(e instanceof Error ? e.message : 'No se pudo aprobar', 'aviso'),
                                  );
                              }}
                              className="text-[10px] font-semibold uppercase tracking-[0.06em] text-olive underline decoration-line underline-offset-4"
                            >
                              Aprobar
                            </button>
                          )}
                          {!bloqueada && r.estado !== 'invalidada' && (
                            <button
                              onClick={() => {
                                setInvalidando(r);
                                setMotivo('');
                              }}
                              className="text-[10px] font-semibold uppercase tracking-[0.06em] text-clay underline decoration-line underline-offset-4"
                            >
                              Invalidar
                            </button>
                          )}
                          <button
                            onClick={() => {
                              setAjustando(r);
                              setLlaverosAjuste(5);
                              setMotivoAjuste('');
                            }}
                            className="text-[10px] font-semibold uppercase tracking-[0.06em] text-muted underline decoration-line underline-offset-4"
                          >
                            Ajuste
                          </button>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {/* PEDIDOS CON RECOMPENSA */}
          <div className="mt-5">
            <div className="flex items-baseline justify-between">
              <Eyebrow>Pedidos con recompensa</Eyebrow>
              <span className="num text-[11px] text-faint">{datos.pedidos.length}</span>
            </div>
            {datos.pedidos.length === 0 ? (
              <p className="mt-2 text-[11.5px] text-muted">No hay pedidos con llaveros de recompensa.</p>
            ) : (
              <ul className="mt-2 divide-y divide-line-soft rounded-[4px] border border-line bg-paper px-4">
                {datos.pedidos.map((p) => (
                  <li key={p.id} className="flex flex-wrap items-center gap-3 py-3">
                    <Gift size={14} className="shrink-0 text-faint" />
                    <div className="min-w-0 flex-1">
                      <p className="text-[12.5px] font-semibold text-ink">
                        {p.recompensa} de recompensa
                        {p.pagados > 0 ? ` + ${p.pagados} de pago` : ''} · {p.barberia}
                      </p>
                      <p className="text-[10.5px] text-muted">
                        {new Date(p.creado_en).toLocaleDateString('es-ES')} ·{' '}
                        {fmtEuros(Number(p.importe))} de material
                      </p>
                    </div>
                    <Pill tono={p.estado === 'entregado' ? 'ok' : p.estado === 'cancelado' ? 'danger' : 'neutral'}>
                      {ESTADO_PEDIDO[p.estado] ?? p.estado}
                    </Pill>
                    {p.estado === 'pedido' && (
                      <div className="flex gap-2">
                        <Btn t="sm" onClick={() => void mover(p.id, 'enviado')}>
                          Enviado
                        </Btn>
                        <Btn v="quiet" t="sm" onClick={() => void mover(p.id, 'cancelado')}>
                          Cancelar
                        </Btn>
                      </div>
                    )}
                    {p.estado === 'enviado' && (
                      <Btn t="sm" onClick={() => void mover(p.id, 'entregado')}>
                        Entregado
                      </Btn>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* MOVIMIENTOS */}
          <div className="mt-5">
            <div className="flex items-baseline justify-between">
              <Eyebrow>Historial de movimientos</Eyebrow>
              <span className="num text-[11px] text-faint">{datos.movimientos.length}</span>
            </div>
            {datos.movimientos.length === 0 ? (
              <p className="mt-2 text-[11.5px] text-muted">Sin movimientos todavía.</p>
            ) : (
              <ul className="mt-2 divide-y divide-line-soft rounded-[4px] border border-line bg-paper px-4">
                {datos.movimientos.slice(0, 12).map((mov) => (
                  <li key={mov.id} className="flex items-center gap-3 py-2.5">
                    <span className="num w-10 shrink-0 text-[11px] text-ink-soft">
                      {mov.cantidad > 0 ? `+${mov.cantidad}` : mov.cantidad === 0 ? '·' : mov.cantidad}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[11.5px] text-ink">{mov.nota || mov.tipo}</p>
                      <p className="text-[10px] text-faint">
                        {mov.barberia} · {new Date(mov.creado_en).toLocaleDateString('es-ES')}
                      </p>
                    </div>
                    <Pill tono="neutral">{mov.tipo}</Pill>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}

      <Sheet
        open={!!invalidando}
        onClose={() => setInvalidando(null)}
        titulo="Invalidar recomendación"
        descripcion={
          invalidando
            ? `${invalidando.recomendador} → ${invalidando.recomendado}. Los llaveros disponibles se retiran.`
            : ''
        }
        pie={
          <Btn
            v="danger"
            className="w-full"
            disabled={motivo.trim().length < 4}
            onClick={() => void confirmarInvalidar()}
          >
            Invalidar con motivo
          </Btn>
        }
      >
        <Field label="Motivo" requerido hint="queda en la auditoría">
          <textarea
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            rows={4}
            className={cn(inputClases, 'resize-none')}
            placeholder="Explica qué ha pasado para poder revisarlo después."
          />
        </Field>
      </Sheet>

      <Sheet
        open={!!ajustando}
        onClose={() => setAjustando(null)}
        titulo="Ajuste manual"
        descripcion={
          ajustando
            ? `Añadir llaveros de recompensa a ${ajustando.recomendador}.`
            : ''
        }
        pie={
          <Btn
            className="w-full"
            disabled={llaverosAjuste <= 0 || motivoAjuste.trim().length < 4}
            onClick={() => void confirmarAjuste()}
          >
            Añadir {llaverosAjuste} llaveros
          </Btn>
        }
      >
        <div className="space-y-4">
          <Field label="Llaveros" requerido>
            <input
              type="number"
              min={1}
              max={200}
              value={llaverosAjuste}
              onChange={(e) => setLlaverosAjuste(Number(e.target.value))}
              className={inputClases}
            />
          </Field>
          <Field label="Motivo" requerido>
            <textarea
              value={motivoAjuste}
              onChange={(e) => setMotivoAjuste(e.target.value)}
              rows={3}
              className={cn(inputClases, 'resize-none')}
              placeholder="Compensación, incidencia, acuerdo comercial…"
            />
          </Field>
          <p className="text-[10.5px] leading-relaxed text-faint">
            El ajuste crea un bloque disponible y queda registrado en la auditoría.
          </p>
        </div>
      </Sheet>
    </section>
  );
}
