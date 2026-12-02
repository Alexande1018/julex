import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Check, Circle, Download, LogOut, Plus, RotateCcw, Trash2, UserPlus } from 'lucide-react';
import { useDb } from '../lib/store';
import {
  actualizarBarberia,
  actualizarServicio,
  actualizarSilla,
  crearServicio,
  crearSilla,
  guardarHorario,
  quitarSilla,
  reiniciarDemo,
  salir,
} from '../lib/actions';
import { barberiaActiva, cuotaMensual, resumenLlaveros, sillasDe } from '../lib/derive';
import { CUOTA_MENSUAL, LLAVEROS_INCLUIDOS, MINIMO_PEDIDO, PRECIO_LLAVERO } from '../lib/precios';
import { TIPOS, vocabulario } from '../lib/vocabulario';
import type { Barberia } from '../lib/types';
import { NOMBRE_DIA, horarioSemanal, validarHorario, type DiaHorario } from '../lib/horario';
import { fmtEuros } from '../lib/format';
import { Shell } from '../components/Shell';
import { haySupabase, supabase } from '../lib/supabase';
import { subirLogo } from '../lib/repo';
import { Logotipo } from '../components/Logotipo';
import { AsistenteAjustes } from '../components/AsistenteAjustes';
import { imagenAWebp, imagenAWebpBlob } from '../lib/imagen';
import {
  Btn,
  Confirmar,
  Sheet,
  btnClases,
  Eyebrow,
  Field,
  Pill,
  Rule,
  cn,
  inputClases,
  toast,
} from '../components/ui';

const COLORES = [
  { hex: '#3E4A35', nombre: 'Oliva' },
  { hex: '#8A6A46', nombre: 'Bronce' },
  { hex: '#A2553C', nombre: 'Arcilla' },
  { hex: '#20211F', nombre: 'Carbón' },
  { hex: '#6E7B5F', nombre: 'Salvia' },
];

/** Los campos de hora del horario, pequeños para que la fila quepa en el móvil. */
const horaClases =
  'num w-[74px] shrink-0 rounded-[2px] border border-line bg-paper px-1 py-1 text-center text-[12.5px] text-ink focus:border-ink/40 focus:outline-none';

export default function Ajustes() {
  const db = useDb();
  const navegar = useNavigate();
  const barberia = barberiaActiva(db);
  const v = vocabulario(barberia.tipo);

  const [nombre, setNombre] = useState(barberia.nombre);
  const [telefono, setTelefono] = useState(barberia.telefono);
  const [direccion, setDireccion] = useState(barberia.direccion);
  const [meta, setMeta] = useState(String(barberia.fidelidadMeta));
  const [subiendoLogo, setSubiendoLogo] = useState(false);
  const inputLogo = useRef<HTMLInputElement>(null);
  const [reset, setReset] = useState(false);
  const [salirConfirm, setSalirConfirm] = useState(false);
  const [suscripcion, setSuscripcion] = useState<{
    estado: string;
    periodo_fin: string | null;
    pausa_hasta: string | null;
    pago_estado: string | null;
    pago_recibido_en: string | null;
    checkout_session_id: string | null;
    stripe_subscription_id: string | null;
  } | null>(null);
  const [cobrando, setCobrando] = useState(false);
  const [diasPausa, setDiasPausa] = useState(30);
  const [resenaUrl, setResenaUrl] = useState(barberia.googleResenaUrl);
  const [pedir, setPedir] = useState(false);
  const [cantidadPedido, setCantidadPedido] = useState(5);
  const [domicilioLegal, setDomicilioLegal] = useState(barberia.domicilioLegal);
  const [correoLegal, setCorreoLegal] = useState(barberia.correoLegal);
  const [nif, setNif] = useState(barberia.nif);
  const [razonSocial, setRazonSocial] = useState(barberia.razonSocial);
  const [direccionFiscal, setDireccionFiscal] = useState(barberia.direccionFiscal);
  const [cpFiscal, setCpFiscal] = useState(barberia.cpFiscal);
  const [ciudadFiscal, setCiudadFiscal] = useState(barberia.ciudadFiscal);
  const [invitarEmail, setInvitarEmail] = useState('');
  const [invitarNombre, setInvitarNombre] = useState('');
  const [invitado, setInvitado] = useState<{ email: string; password_temporal: string } | null>(null);
  const [params] = useSearchParams();
  const pagoOk = params.get('pago') === 'ok';
  const [bienvenidaColega, setBienvenidaColega] = useState(() => {
    try {
      return sessionStorage.getItem('julex.colegas.bienvenida') === '1';
    } catch {
      return false;
    }
  });
  const [solicitudes, setSolicitudes] = useState<
    { id: string; estado: string; creada_en: string; accion: string | null; clientes: { nombre: string; codigo: string } | null }[]
  >([]);

  const llaveros = resumenLlaveros(db, barberia.id);
  const cuota = cuotaMensual(db, barberia.id);
  const pedirLlaveros = async () => {
    if (!haySupabase || !supabase) {
      toast('En la demo no hay pedidos de verdad', 'info');
      setPedir(false);
      return;
    }
    const { error } = await supabase.rpc('pedir_llaveros', { p_cantidad: cantidadPedido });
    if (error) {
      toast(error.message, 'aviso');
      return;
    }
    setPedir(false);
    toast(`Pedido enviado: ${cantidadPedido} llaveros`, 'ok');
  };

  const cargarSuscripcion = useCallback(async () => {
    if (!haySupabase || !supabase) return;
    const { data } = await supabase
      .from('suscripciones')
      .select('estado, periodo_fin, pausa_hasta, pago_estado, pago_recibido_en, checkout_session_id, stripe_subscription_id')
      .eq('barberia_id', barberia.id)
      .maybeSingle();
    setSuscripcion((data ?? null) as typeof suscripcion);
  }, [barberia.id]);

  useEffect(() => {
    void cargarSuscripcion();
  }, [cargarSuscripcion]);

  // Al volver de Stripe, el webhook puede tardar unos segundos. Se
  // comprueba el estado sin ofrecer un segundo pago.
  useEffect(() => {
    if (!pagoOk) return;
    let vivo = true;
    let intentos = 0;
    const t = setInterval(() => {
      if (!vivo) return;
      intentos += 1;
      void cargarSuscripcion();
      if (intentos >= 10) clearInterval(t);
    }, 3000);
    return () => {
      vivo = false;
      clearInterval(t);
    };
  }, [pagoOk, cargarSuscripcion]);

  const irAStripe = async (funcion: string, cuerpo?: Record<string, unknown>) => {
    if (!haySupabase || !supabase) {
      toast('En la demo no hay cobros', 'info');
      return;
    }
    setCobrando(true);
    try {
      const { data, error } = await supabase.functions.invoke(funcion, { body: cuerpo ?? {} });
      if (error) throw new Error(error.message);
      if (data?.url) {
        window.location.href = data.url as string;
        return;
      }
      if (data?.estado === 'procesando') {
        toast('Pago recibido. Estamos activando tu cuenta; no vuelvas a pagar.', 'info');
        await cargarSuscripcion();
        return;
      }
      if (data?.error === 'suscripcion_activa') {
        toast('Tu suscripción ya está activa.', 'info');
        await cargarSuscripcion();
        return;
      }
      if (data?.pausada_hasta || data?.reanudada) {
        toast(
          data.pausada_hasta
            ? `Pausada hasta el ${new Date(`${data.pausada_hasta}T12:00:00`).toLocaleDateString('es-ES')}`
            : 'Suscripción reanudada',
          'ok',
        );
        await cargarSuscripcion();
      }
    } catch (e) {
      await cargarSuscripcion();
      let mensaje = e instanceof Error ? e.message : 'No se pudo abrir el pago';
      const contexto = (e as { context?: Response })?.context;
      if (contexto) {
        try {
          const cuerpo = await contexto.clone().json();
          if (cuerpo?.error === 'nif_requerido') {
            mensaje = 'Añade tu NIF/CIF y dirección fiscal en Cumplimiento antes de pagar.';
          } else if (cuerpo?.error === 'suscripcion_activa') {
            mensaje = 'Tu suscripción ya está activa.';
          } else if (cuerpo?.error === 'solo_dueno') {
            mensaje = 'Solo el dueño del negocio puede gestionar el pago.';
          } else if (cuerpo?.error) {
            mensaje = String(cuerpo.error);
          }
        } catch {
          /* el cuerpo no era JSON */
        }
      }
      toast(mensaje, 'aviso');
    } finally {
      setCobrando(false);
    }
  };

  const cargarSolicitudes = useCallback(async () => {
    if (!haySupabase || !supabase) return;
    const { data } = await supabase
      .from('solicitudes_baja')
      .select('id, estado, creada_en, accion, clientes(nombre, codigo)')
      .order('creada_en', { ascending: false });
    setSolicitudes((data ?? []) as unknown as typeof solicitudes);
  }, []);

  useEffect(() => {
    void cargarSolicitudes();
  }, [cargarSolicitudes]);

  const resolverBaja = async (id: string, accion: 'anonimizar' | 'bloquear') => {
    if (!supabase) return;
    const { error } = await supabase.rpc('resolver_solicitud_baja', {
      p_solicitud: id,
      p_accion: accion,
      p_nota: '',
    });
    if (error) {
      toast('No se pudo resolver la solicitud', 'aviso');
      return;
    }
    toast(accion === 'anonimizar' ? 'Datos anonimizados' : 'Ficha bloqueada', 'ok');
    await cargarSolicitudes();
  };

  const servicios = db.servicios.filter((s) => s.barberiaId === barberia.id);
  const sillas = sillasDe(db, barberia.id);

  /* El horario se edita en local y se guarda entero: así una semana a medias
     no llega a la base, y el aviso de «sin guardar» no miente. */
  const guardado = useMemo(() => horarioSemanal(db, barberia.id), [db.horarios, barberia.id]);
  const [dias, setDias] = useState<DiaHorario[]>(guardado);
  const [sucio, setSucio] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const loc = useLocation();

  useEffect(() => {
    const id = loc.hash.replace('#', '');
    if (!id) return;
    const t = setTimeout(() => document.getElementById(id)?.scrollIntoView({ block: 'start' }), 80);
    return () => clearTimeout(t);
  }, [loc.hash]);

  useEffect(() => {
    if (!sucio) setDias(guardado);
  }, [guardado, sucio]);

  const cambiarDia = (dia: number, patch: Partial<DiaHorario>) => {
    setSucio(true);
    setDias((prev) => prev.map((d) => (d.dia === dia ? { ...d, ...patch } : d)));
  };

  const guardarSemana = async () => {
    const error = validarHorario(dias);
    if (error) {
      toast(error, 'aviso');
      return;
    }
    setGuardando(true);
    try {
      if (await guardarHorario(dias)) setSucio(false);
    } finally {
      setGuardando(false);
    }
  };

  const guardarDatos = () => {
    const m = Math.max(2, Math.min(30, Number(meta) || 10));
    actualizarBarberia({
      nombre: nombre.trim() || barberia.nombre,
      telefono: telefono.trim(),
      direccion: direccion.trim(),
      fidelidadMeta: m,
      googleResenaUrl: resenaUrl.trim(),
    });
    setMeta(String(m));
    toast('Datos del local guardados', 'ok');
  };

  const cambiarLogo = async (file: File) => {
    setSubiendoLogo(true);
    try {
      if (haySupabase) {
        const blob = await imagenAWebpBlob(file);
        const url = await subirLogo(barberia.id, blob);
        await actualizarBarberia({ logo: url });
      } else {
        const dataUrl = await imagenAWebp(file);
        await actualizarBarberia({ logo: dataUrl });
      }
      toast('Logo actualizado', 'ok');
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudo leer la imagen', 'aviso');
    } finally {
      setSubiendoLogo(false);
    }
  };

  const exportarDatos = async () => {
    if (!supabase) {
      toast('En la demo los datos ya están en este navegador', 'info');
      return;
    }
    const datos: Record<string, unknown> = {};
    const { data: local } = await supabase.from('barberias').select('*').eq('id', barberia.id).maybeSingle();
    datos.local = local ?? {};
    for (const tabla of [
      'barberos', 'sillas', 'horarios', 'servicios', 'clientes', 'llaveros',
      'citas', 'cola', 'visitas', 'movimientos_fidelizacion', 'recompensas',
      'mensajes_log', 'eventos', 'solicitudes_baja',
    ]) {
      const { data } = await supabase.from(tabla).select('*').eq('barberia_id', barberia.id);
      datos[tabla] = data ?? [];
    }
    const blob = new Blob([JSON.stringify(datos, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `julex-${barberia.slug}-datos.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const invitar = async () => {
    if (!supabase) {
      toast('En la demo no se pueden añadir empleados', 'info');
      return;
    }
    if (!invitarEmail.includes('@') || invitarNombre.trim().length < 2) {
      toast('Escribe un nombre y un correo válidos', 'aviso');
      return;
    }
    const { data, error } = await supabase.rpc('invitar_barbero', {
      p_email: invitarEmail.trim(),
      p_nombre: invitarNombre.trim(),
    });
    if (error) {
      toast(error.message, 'aviso');
      return;
    }
    setInvitado(data as { email: string; password_temporal: string });
    setInvitarEmail('');
    setInvitarNombre('');
    toast('Empleado añadido', 'ok');
    window.setTimeout(() => window.location.reload(), 600);
  };

  const quitar = async (id: string) => {
    if (!supabase) return;
    const { error } = await supabase.rpc('quitar_barbero', { p_id: id });
    if (error) {
      toast(error.message, 'aviso');
      return;
    }
    toast('Empleado fuera', 'ok');
    window.setTimeout(() => window.location.reload(), 600);
  };

  const yo = db.barberos.find((b) => b.id === db.sesion?.barberoId);
  const esDueno = !yo || yo.rol === 'dueno';
  const pagoEnCurso = Boolean(
    suscripcion?.pago_estado === 'procesando' ||
      (pagoOk && suscripcion?.estado !== 'activa') ||
      (suscripcion?.pago_estado === 'pagado' && suscripcion?.estado !== 'activa'),
  );

  useEffect(() => {
    if (yo && yo.rol !== 'dueno') navegar('/barbero/cola', { replace: true });
  }, [yo, navegar]);

  if (!esDueno) return null;

  return (
    <Shell barberia={barberia} activo="/barbero/ajustes">
      <div className="pt-5">
        <Eyebrow>Ajustes</Eyebrow>
        <h1 className="mt-1.5 font-serif text-[27px] leading-none tracking-tight text-ink">
          {barberia.nombre}
        </h1>
      </div>

      {bienvenidaColega && (
        <div className="mt-4 rounded-[4px] border border-sage/40 bg-sage/5 px-4 py-3.5">
          <p className="font-serif text-[18px] leading-tight text-ink">
            Los buenos negocios se recomiendan entre colegas.
          </p>
          <p className="mt-1 text-[11.5px] leading-relaxed text-ink-soft">
            Has llegado a JULEX por un colega. Cuando tu negocio esté en marcha, tú también podrás
            recomendar y ganar llaveros.
          </p>
          <button
            onClick={() => {
              setBienvenidaColega(false);
              try {
                sessionStorage.removeItem('julex.colegas.bienvenida');
              } catch {
                /* sin almacenamiento */
              }
            }}
            className="mt-2 text-[10px] font-semibold uppercase tracking-[0.08em] text-ink-soft underline decoration-line underline-offset-4"
          >
            Entendido
          </button>
        </div>
      )}

      {/* LOCAL */}
      <section className="mt-7 scroll-mt-24" id="local">
        <div className="flex items-baseline justify-between gap-3">
          <Eyebrow>Local</Eyebrow>
          <span className="text-[10.5px] text-faint">Así te ve el cliente</span>
        </div>

        <div className="mt-3 space-y-4">
          <div className="flex items-center gap-3.5 rounded-[3px] border border-line bg-paper px-3.5 py-3">
            <span className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-[2px] border border-line bg-ivory">
              {barberia.logo ? (
                <img src={barberia.logo} alt="" className="max-h-full max-w-full object-contain" />
              ) : (
                <Logotipo nombre={barberia.nombre} logo={null} tamano={38} />
              )}
            </span>

            <div className="min-w-0 flex-1">
              <p className="text-[12.5px] font-semibold text-ink">Logo del local</p>
              <p className="mt-0.5 max-w-[34ch] text-[10.5px] leading-relaxed text-muted">
                PNG o SVG con fondo transparente. Se reduce a 512 px.
              </p>
            </div>

            <div className="flex shrink-0 flex-col items-end gap-1.5">
              <button
                onClick={() => inputLogo.current?.click()}
                disabled={subiendoLogo}
                className={btnClases('outline', 'sm')}
              >
                {subiendoLogo ? 'Leyendo…' : barberia.logo ? 'Cambiar' : 'Subir'}
              </button>
              {barberia.logo && (
                <button
                  onClick={() => {
                    actualizarBarberia({ logo: null });
                    toast('Logo quitado', 'info');
                  }}
                  className="text-[10px] font-semibold text-faint underline decoration-line underline-offset-2 hover:text-clay"
                >
                  Quitar
                </button>
              )}
            </div>

            <input
              ref={inputLogo}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/svg+xml"
              className="sr-only"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void cambiarLogo(file);
                e.target.value = '';
              }}
            />
          </div>

          <Field label="Nombre del local">
            <input value={nombre} onChange={(e) => setNombre(e.target.value)} className={inputClases} />
          </Field>

          <Field
            label="Tipo de negocio"
            hint="cambia los nombres de la app, no tus servicios"
          >
            <select
              value={barberia.tipo}
              onChange={(e) => void actualizarBarberia({ tipo: e.target.value as Barberia['tipo'] })}
              className={inputClases}
            >
              {TIPOS.map((t) => (
                <option key={t.tipo} value={t.tipo}>
                  {t.etiqueta}
                </option>
              ))}
            </select>
          </Field>

          <Field label="Teléfono" hint="opcional">
            <input
              value={telefono}
              onChange={(e) => setTelefono(e.target.value)}
              className={inputClases}
              inputMode="tel"
              placeholder="600 000 000"
            />
          </Field>

          <Field label="Dirección" hint="el cliente la ve al pedir cita">
            <input
              value={direccion}
              onChange={(e) => setDireccion(e.target.value)}
              className={inputClases}
              placeholder="Calle Mayor 14, 28013 Madrid"
            />
          </Field>

          <Field
            label="Enlace de reseñas de Google"
            hint="el que abre «Escribir reseña» en tu ficha de Google"
          >
            <input
              value={resenaUrl}
              onChange={(e) => setResenaUrl(e.target.value)}
              className={inputClases}
              placeholder="https://g.page/r/…/review"
              inputMode="url"
            />
          </Field>
          <p className="-mt-1 text-[10.5px] leading-relaxed text-faint">
            Una hora después de cerrar un servicio, el cliente aparece en «Reseñas pendientes» y en tu
            compañero, listo para mandarle este enlace por WhatsApp o SMS.
          </p>

          <div>
            <Eyebrow>Color de marca</Eyebrow>
            <div className="mt-2 flex items-center gap-2">
              {COLORES.map((c) => (
                <button
                  key={c.hex}
                  onClick={() => {
                    actualizarBarberia({ color: c.hex });
                    toast(`Color ${c.nombre.toLowerCase()} aplicado`, 'ok');
                  }}
                  aria-label={c.nombre}
                  className={cn(
                    'size-8 rounded-[3px] border-2 transition-transform',
                    barberia.color.toLowerCase() === c.hex.toLowerCase()
                      ? 'border-ink'
                      : 'border-transparent hover:scale-105',
                  )}
                  style={{ backgroundColor: c.hex }}
                />
              ))}
              <span className="ml-1 text-[11px] text-muted">{barberia.color.toUpperCase()}</span>
            </div>
          </div>

          <Field label="Meta de fidelización" hint={`${v.serviciosMin} para un premio gratis`}>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min={2}
                max={30}
                value={meta}
                onChange={(e) => setMeta(e.target.value)}
                className={cn(inputClases, 'num w-24 text-center')}
              />
              <span className="text-[12px] text-muted">+ 1 gratis</span>
            </div>
          </Field>

          <Btn t="md" onClick={guardarDatos}>
            Guardar cambios
          </Btn>
        </div>
      </section>

      <Rule className="my-6" />

      {/* HORARIO */}
      <section className="scroll-mt-24" id="horario">
        <div className="flex items-baseline justify-between gap-3">
          <Eyebrow>Horario</Eyebrow>
          {sucio && <span className="text-[10.5px] font-semibold text-bronze">sin guardar</span>}
        </div>
        <p className="mt-1.5 text-[11.5px] leading-relaxed text-muted">
          Es lo que se ofrece al reservar. Un día cerrado no da citas y el descanso no se puede
          coger. Lo que ya esté reservado se queda: se mueve desde la agenda.
        </p>

        <div className="mt-2">
          {dias.map((d) => (
            <div key={d.dia} className="border-b border-line-soft py-2.5">
              <div className="flex items-center gap-2">
                <button
                  onClick={() => cambiarDia(d.dia, { abierto: !d.abierto })}
                  aria-label={`${d.abierto ? 'Cerrar' : 'Abrir'} ${NOMBRE_DIA[d.dia].toLowerCase()}`}
                  className={cn(
                    'shrink-0 rounded-full border p-1 transition-colors',
                    d.abierto
                      ? 'border-[var(--brand)] text-[var(--brand)]'
                      : 'border-line text-faint hover:text-muted',
                  )}
                >
                  {d.abierto ? <Check size={11} /> : <Circle size={11} />}
                </button>

                <span
                  className={cn(
                    'w-[66px] shrink-0 text-[13px]',
                    d.abierto ? 'text-ink' : 'text-faint',
                  )}
                >
                  {NOMBRE_DIA[d.dia]}
                </span>

                {d.abierto ? (
                  <>
                    <input
                      type="time"
                      value={d.abre}
                      aria-label={`Apertura del ${NOMBRE_DIA[d.dia].toLowerCase()}`}
                      onChange={(e) => cambiarDia(d.dia, { abre: e.target.value })}
                      className={horaClases}
                    />
                    <span className="text-[11px] text-faint">–</span>
                    <input
                      type="time"
                      value={d.cierra}
                      aria-label={`Cierre del ${NOMBRE_DIA[d.dia].toLowerCase()}`}
                      onChange={(e) => cambiarDia(d.dia, { cierra: e.target.value })}
                      className={horaClases}
                    />
                    {!d.descanso && (
                      <button
                        onClick={() => cambiarDia(d.dia, { descanso: true })}
                        aria-label={`Añadir descanso al ${NOMBRE_DIA[d.dia].toLowerCase()}`}
                        className="ml-auto text-[10.5px] font-semibold text-faint underline decoration-line underline-offset-2 hover:text-ink"
                      >
                        Descanso
                      </button>
                    )}
                  </>
                ) : (
                  <span className="text-[11.5px] text-faint">Cerrado</span>
                )}
              </div>

              {d.abierto && d.descanso && (
                <div className="mt-1.5 flex items-center gap-2 pl-[30px]">
                  <span className="w-[66px] shrink-0 text-[11px] text-muted">Descanso</span>
                  <input
                    type="time"
                    value={d.descansoDesde}
                    aria-label={`Inicio del descanso del ${NOMBRE_DIA[d.dia].toLowerCase()}`}
                    onChange={(e) => cambiarDia(d.dia, { descansoDesde: e.target.value })}
                    className={horaClases}
                  />
                  <span className="text-[11px] text-faint">–</span>
                  <input
                    type="time"
                    value={d.descansoHasta}
                    aria-label={`Fin del descanso del ${NOMBRE_DIA[d.dia].toLowerCase()}`}
                    onChange={(e) => cambiarDia(d.dia, { descansoHasta: e.target.value })}
                    className={horaClases}
                  />
                  <button
                    onClick={() => cambiarDia(d.dia, { descanso: false })}
                    aria-label={`Quitar el descanso del ${NOMBRE_DIA[d.dia].toLowerCase()}`}
                    className="ml-auto text-[10.5px] font-semibold text-faint underline decoration-line underline-offset-2 hover:text-ink"
                  >
                    Quitar
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>

        <Btn
          t="md"
          className="mt-3 w-full"
          disabled={!sucio || guardando}
          onClick={() => void guardarSemana()}
        >
          {guardando ? 'Guardando…' : 'Guardar horario'}
        </Btn>
        <p className="mt-2 text-[10.5px] text-faint">
          Cambiar el horario no cancela citas: solo cambia lo que se ofrece a partir de ahora.
        </p>
      </section>

      <Rule className="my-6" />

      {/* SERVICIOS */}
      <section className="scroll-mt-24" id="servicios">
        <div className="flex items-baseline justify-between">
          <Eyebrow>Servicios</Eyebrow>
          <span className="num text-[11px] text-faint">{servicios.length}</span>
        </div>

        <div className="mt-2">
          {servicios.map((s) => (
            <div
              key={s.id}
              className="grid grid-cols-[1fr_58px_58px_26px] items-center gap-2 border-b border-line-soft py-2.5"
            >
              <input
                defaultValue={s.nombre}
                onBlur={(e) => {
                  const nombre = e.target.value.trim();
                  if (nombre && nombre !== s.nombre) actualizarServicio(s.id, { nombre });
                }}
                className={cn(
                  'min-w-0 truncate rounded-[2px] border border-transparent bg-transparent px-1 py-1 text-[13px] hover:border-line focus:border-ink/40 focus:bg-paper focus:outline-none',
                  s.activo ? 'text-ink' : 'text-faint line-through',
                )}
              />
              <div className="relative">
                <input
                  type="number"
                  min={0}
                  value={s.precio}
                  onChange={(e) => actualizarServicio(s.id, { precio: Number(e.target.value) || 0 })}
                  className="num w-full rounded-[2px] border border-transparent bg-transparent py-1 pl-1 pr-3 text-right text-[12.5px] text-ink-soft hover:border-line focus:border-ink/40 focus:bg-paper focus:outline-none"
                />
                <span className="pointer-events-none absolute right-1 top-1/2 -translate-y-1/2 text-[10px] text-faint">
                  €
                </span>
              </div>
              <div className="relative">
                <input
                  type="number"
                  min={5}
                  step={5}
                  value={s.minutos}
                  onChange={(e) => actualizarServicio(s.id, { minutos: Number(e.target.value) || 0 })}
                  className="num w-full rounded-[2px] border border-transparent bg-transparent py-1 pl-1 pr-3 text-right text-[12.5px] text-ink-soft hover:border-line focus:border-ink/40 focus:bg-paper focus:outline-none"
                />
                <span className="pointer-events-none absolute right-1 top-1/2 -translate-y-1/2 text-[10px] text-faint">
                  m
                </span>
              </div>
              <button
                onClick={() => actualizarServicio(s.id, { activo: !s.activo })}
                aria-label={s.activo ? `Ocultar ${s.nombre}` : `Volver a ofrecer ${s.nombre}`}
                className={cn(
                  'justify-self-end rounded-full border p-1 transition-colors',
                  s.activo
                    ? 'border-[var(--brand)] text-[var(--brand)]'
                    : 'border-line text-faint hover:text-muted',
                )}
              >
                {s.activo ? <Check size={11} /> : <Circle size={11} />}
              </button>
            </div>
          ))}
        </div>

        <Btn v="outline" t="sm" className="mt-3 w-full border-dashed" onClick={() => crearServicio()}>
          <Plus size={13} /> Añadir servicio
        </Btn>
        <p className="mt-2 text-[10.5px] text-faint">
          Los cambios se aplican al instante en la agenda, la cola y la tarjeta del cliente. Lo que
          ocultes deja de ofrecerse al reservar, pero no borra su historial.
        </p>
      </section>

      <Rule className="my-6" />

      {/* PUESTOS */}
      <section className="scroll-mt-24" id="puestos">
        <div className="flex items-end justify-between">
          <Eyebrow>{v.puestos}</Eyebrow>
          <span className="num text-[11px] text-faint">
            {sillas.filter((x) => x.activa).length} activos
          </span>
        </div>
        <p className="mt-1.5 text-[11.5px] leading-relaxed text-muted">
          Cada {v.puestoMin} es un puesto de trabajo. Con más de uno, el mismo tramo admite varias
          citas a la vez y cada {v.puestoMin} lleva su propia cuenta.
        </p>

        <div className="mt-2">
          {sillas.map((silla) => (
            <div
              key={silla.id}
              className="flex items-center gap-2 border-b border-line-soft py-2.5"
            >
              <button
                onClick={() => actualizarSilla(silla.id, { activa: !silla.activa })}
                aria-label={silla.activa ? `Desactivar ${silla.nombre}` : `Activar ${silla.nombre}`}
                className={cn(
                  'shrink-0 rounded-full border p-1 transition-colors',
                  silla.activa
                    ? 'border-[var(--brand)] text-[var(--brand)]'
                    : 'border-line text-faint hover:text-muted',
                )}
              >
                {silla.activa ? <Check size={11} /> : <Circle size={11} />}
              </button>

              <input
                defaultValue={silla.nombre}
                onBlur={(e) => {
                  const nombre = e.target.value.trim();
                  if (nombre && nombre !== silla.nombre) actualizarSilla(silla.id, { nombre });
                }}
                className={cn(
                  'min-w-0 flex-1 rounded-[2px] border border-transparent bg-transparent px-1 py-1 text-[13px] hover:border-line focus:border-ink/40 focus:bg-paper focus:outline-none',
                  silla.activa ? 'text-ink' : 'text-faint line-through',
                )}
              />

              <button
                onClick={() => quitarSilla(silla.id)}
                aria-label={`Quitar ${silla.nombre}`}
                className="shrink-0 rounded-[2px] p-1 text-faint hover:bg-paper-2 hover:text-danger"
              >
                <Trash2 size={13} />
              </button>
            </div>
          ))}
        </div>

        <Btn v="outline" t="sm" className="mt-3 w-full border-dashed" onClick={() => crearSilla('')}>
          <Plus size={13} /> Añadir {v.puestoMin}
        </Btn>
        <p className="mt-2 text-[10.5px] text-faint">
          Desactivar un puesto deja de ofrecer huecos en él; su historial no se pierde.
        </p>
      </section>

      <Rule className="my-6" />

      {/* CUOTA JULEX */}
      <section className="scroll-mt-24" id="cuota">
        <Eyebrow>Tu cuota JULEX</Eyebrow>
        <div className="mt-2 rounded-[4px] border border-line bg-paper px-4 py-3.5">
          <div className="flex items-end justify-between">
            <div>
              <p className="num font-serif text-[26px] leading-none text-ink">{fmtEuros(cuota.cuota)}</p>
              <p className="eyebrow mt-1.5">al mes</p>
            </div>
            <div className="text-right">
              <p className="num text-[12.5px] text-ink">{llaveros.activos} activos</p>
              <p className="mt-0.5 text-[10.5px] text-faint">de {llaveros.total} llaveros</p>
            </div>
          </div>
          <p className="mt-2.5 text-[11px] leading-relaxed text-muted">
            Cuota plana: no sube con los llaveros. Los {LLAVEROS_INCLUIDOS} del alta van incluidos y
            cada llavero de más cuesta {fmtEuros(PRECIO_LLAVERO)} una sola vez.
          </p>
          {llaveros.sinAsignar > 0 && (
            <p className="mt-1.5 text-[11px] text-bronze">
              Te quedan {llaveros.sinAsignar} llaveros sin asignar.
            </p>
          )}
          <Btn v="outline" t="sm" className="mt-2.5" onClick={() => setPedir(true)}>
            Pedir más llaveros
          </Btn>

          <p className="mt-1.5 text-[11px] leading-relaxed text-muted">
            ¿Necesitas más? Se piden de {MINIMO_PEDIDO} en {MINIMO_PEDIDO} como mínimo: escríbenos y
            te los preparamos. Cada uno cuesta {fmtEuros(PRECIO_LLAVERO)} una sola vez y no cambia tu
            cuota.
          </p>
        </div>
      </section>

      <Rule className="my-6" />

      {/* ASISTENTE DEL LLAVERO */}
      <div className="scroll-mt-24" id="avisos" />
      {haySupabase && <AsistenteAjustes barberiaId={barberia.id} />}

      <Rule className="my-6" />

      {/* AVISOS */}
      <section>
        <Eyebrow>Avisos y mensajes</Eyebrow>
        <p className="mt-1.5 text-[12px] leading-relaxed text-ink-soft">
          A quien lleva más de 60 días sin venir le puedes escribir desde el panel, en «Mensaje»: abre
          tu aplicación de SMS o el chat de WhatsApp con el texto y el enlace de reserva ya escritos. El
          mensaje sale de tu número y queda registrado en su historial.
        </p>
        <p className="mt-1.5 text-[11px] leading-relaxed text-muted">
          Solo se ofrece a quien aceptó promociones. El envío automático, sin que lo mandes tú, llegará
          más adelante.
        </p>
      </section>

      <Rule className="my-6" />

      {/* PAGO AUTOMÁTICO */}
      <section>
        <div className="flex items-baseline justify-between gap-3">
          <Eyebrow>Pago automático</Eyebrow>
          <Pill
            tono={
              pagoEnCurso
                ? 'warn'
                : barberia.estadoCobro === 'lectura' || barberia.estadoCobro === 'suspendido'
                  ? 'danger'
                  : suscripcion?.estado === 'activa'
                    ? 'ok'
                : suscripcion?.estado === 'pausada'
                  ? 'warn'
                  : suscripcion?.estado === 'impagada'
                    ? 'danger'
                    : 'neutral'
            }
          >
            {pagoEnCurso
              ? 'PAGO RECIBIDO · ACTIVANDO'
              : barberia.estadoCobro === 'suspendido'
                ? 'SUSPENDIDA'
                : barberia.estadoCobro === 'lectura'
                  ? 'PAGO PENDIENTE'
                  : suscripcion?.estado === 'activa'
                    ? 'AL DÍA'
                    : suscripcion?.estado === 'pausada'
                      ? 'PAUSADA'
                      : suscripcion?.estado === 'impagada'
                        ? 'PAGO PENDIENTE'
                        : suscripcion?.estado === 'cancelada'
                          ? 'CANCELADA'
                          : 'SIN ACTIVAR'}
          </Pill>
        </div>

        <p className="mt-1.5 text-[11.5px] leading-relaxed text-muted">
          {pagoEnCurso
            ? 'Hemos recibido el pago. Estamos activando tu cuenta; no hace falta pagar otra vez. Si tarda, pulsa «Comprobar de nuevo».'
            : barberia.estadoCobro === 'lectura' || barberia.estadoCobro === 'suspendido'
              ? 'La cuota está pendiente. Puedes seguir consultando tus datos y regularizar el pago aquí mismo; la escritura y las páginas públicas se reactivan al cobrar.'
              : suscripcion?.estado === 'activa'
            ? `Se cobra sola cada mes con la tarjeta que diste. Próximo cobro: ${
                suscripcion.periodo_fin
                  ? new Date(suscripcion.periodo_fin).toLocaleDateString('es-ES', {
                      day: 'numeric',
                      month: 'long',
                    })
                  : '—'
              }.`
            : suscripcion?.estado === 'pausada'
              ? `Pausada hasta el ${
                  suscripcion.pausa_hasta
                    ? new Date(`${suscripcion.pausa_hasta}T12:00:00`).toLocaleDateString('es-ES')
                    : '—'
                }. No se cobra mientras dure.`
              : suscripcion?.estado === 'impagada'
                ? 'El último cobro no pasó. Actualiza la tarjeta para no perder el acceso.'
                : `Activa el cobro automático: ${fmtEuros(CUOTA_MENSUAL)} de la primera mensualidad, sin alta, con los ${LLAVEROS_INCLUIDOS} llaveros incluidos. Después, ${fmtEuros(CUOTA_MENSUAL)}/mes.`}
        </p>

        <div className="mt-2.5 flex flex-wrap gap-2">
          {pagoEnCurso ? (
            <>
              <Btn onClick={() => void cargarSuscripcion()} disabled={cobrando}>
                Comprobar de nuevo
              </Btn>
              {suscripcion?.stripe_subscription_id ? (
                <Btn v="outline" onClick={() => void irAStripe('stripe-portal')} disabled={cobrando}>
                  Gestionar suscripción
                </Btn>
              ) : null}
            </>
          ) : !suscripcion || suscripcion.estado === 'sin_activar' || suscripcion.estado === 'cancelada' ? (
            <Btn onClick={() => void irAStripe('stripe-checkout')} disabled={cobrando}>
              {cobrando ? 'Abriendo…' : 'Activar pago automático'}
            </Btn>
          ) : (
            <>
              <Btn v="outline" onClick={() => void irAStripe('stripe-portal')} disabled={cobrando}>
                Gestionar suscripción
              </Btn>
              {suscripcion.estado === 'pausada' ? (
                <Btn
                  v="quiet"
                  onClick={() => void irAStripe('stripe-pausa', { accion: 'reanudar' })}
                  disabled={cobrando}
                >
                  Reanudar ahora
                </Btn>
              ) : (
                <>
                  <label className="inline-flex items-center gap-1.5">
                    <input
                      type="number"
                      min={1}
                      max={30}
                      value={diasPausa}
                      onChange={(e) => setDiasPausa(Number(e.target.value))}
                      onBlur={() => setDiasPausa((n) => Math.min(30, Math.max(1, Math.round(n) || 1)))}
                      className={cn(inputClases, 'h-9 w-16 text-center text-[11.5px]')}
                      aria-label="Días de pausa"
                    />
                    <span className="text-[11px] text-muted">días</span>
                  </label>
                  <Btn
                    v="quiet"
                    onClick={() =>
                      void irAStripe('stripe-pausa', {
                        accion: 'pausar',
                        dias: Math.min(30, Math.max(1, diasPausa)),
                      })
                    }
                    disabled={cobrando}
                  >
                    Pausar
                  </Btn>
                </>
              )}
            </>
          )}
        </div>

        <p className="mt-2 text-[10.5px] leading-relaxed text-faint">
          La pausa es para vacaciones o un cierre: elige entre 1 y 30 días, deja de cobrarse y se
          reanuda sola el día que toque. Los cobros los gestiona Stripe; JULEX no guarda tu
          tarjeta.
        </p>
      </section>

      <Rule className="my-6" />

      {/* ESCAPARATE */}
      <section className="scroll-mt-24" id="escaparate">
        <div className="flex items-baseline justify-between gap-3">
          <Eyebrow>Mi Escaparate</Eyebrow>
          <Pill tono="neutral">5 €/mes + IVA</Pill>
        </div>
        <p className="mt-1.5 text-[12px] leading-relaxed text-ink-soft">
          Una página web propia, con tus servicios, tus trabajos y tu agenda. Incluye recomendaciones
          discretas entre comercios cercanos. Se añade a tu suscripción; no es otra cuenta.
        </p>
        <Link to="/barbero/escaparate" className={cn(btnClases('outline', 'sm'), 'mt-2.5 inline-flex')}>
          Configurar Mi Escaparate
        </Link>
      </section>

      <Rule className="my-6" />

      {/* CUMPLIMIENTO */}
      <section className="scroll-mt-24" id="cumplimiento">
        <Eyebrow>Cumplimiento</Eyebrow>
        <p className="mt-1.5 text-[11.5px] leading-relaxed text-muted">
          Estos datos identifican al local en sus páginas legales. Si faltan, las reservas siguen
          funcionando, pero la página de identidad sale incompleta.
        </p>

        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <Field label="Domicilio legal" hint="puede ser solo la ciudad">
            <input
              value={domicilioLegal}
              onChange={(e) => setDomicilioLegal(e.target.value)}
              className={inputClases}
              placeholder="Alicante"
            />
          </Field>
          <Field label="Correo legal" hint="para derechos y reclamaciones">
            <input
              value={correoLegal}
              onChange={(e) => setCorreoLegal(e.target.value)}
              className={inputClases}
              inputMode="email"
              placeholder="hola@ellocal.com"
            />
          </Field>
          <Field label="NIF / CIF" hint="obligatorio para la factura con IVA">
            <input
              value={nif}
              onChange={(e) => setNif(e.target.value)}
              className={inputClases}
              placeholder="12345678Z"
            />
          </Field>
          <Field label="Razón social" hint="si es distinta del nombre comercial">
            <input
              value={razonSocial}
              onChange={(e) => setRazonSocial(e.target.value)}
              className={inputClases}
              placeholder="Tu nombre o sociedad"
            />
          </Field>
          <Field label="Dirección fiscal" hint="si es distinta de la de envío">
            <input
              value={direccionFiscal}
              onChange={(e) => setDireccionFiscal(e.target.value)}
              className={inputClases}
              placeholder="Calle, número"
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="CP fiscal">
              <input
                value={cpFiscal}
                onChange={(e) => setCpFiscal(e.target.value)}
                className={inputClases}
                inputMode="numeric"
                placeholder="28013"
              />
            </Field>
            <Field label="Ciudad fiscal">
              <input
                value={ciudadFiscal}
                onChange={(e) => setCiudadFiscal(e.target.value)}
                className={inputClases}
                placeholder="Madrid"
              />
            </Field>
          </div>
        </div>
        <Btn
          v="outline"
          t="sm"
          className="mt-2.5"
          onClick={() =>
            void actualizarBarberia({
              domicilioLegal: domicilioLegal.trim(),
              correoLegal: correoLegal.trim(),
              nif: nif.trim().toUpperCase(),
              razonSocial: razonSocial.trim(),
              direccionFiscal: direccionFiscal.trim(),
              cpFiscal: cpFiscal.trim(),
              ciudadFiscal: ciudadFiscal.trim(),
            }).then(() => toast('Datos legales y fiscales guardados', 'ok'))
          }
        >
          Guardar datos legales y fiscales
        </Btn>

        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[11px]">
          <Link to={`/local/${barberia.slug}/legal`} className="text-ink-soft underline decoration-line underline-offset-4 hover:text-ink">
            Aviso legal del local
          </Link>
          <Link to={`/local/${barberia.slug}/privacidad`} className="text-ink-soft underline decoration-line underline-offset-4 hover:text-ink">
            Privacidad del local
          </Link>
          <Link to={`/local/${barberia.slug}/reservas`} className="text-ink-soft underline decoration-line underline-offset-4 hover:text-ink">
            Reservas y cancelaciones
          </Link>
        </div>
      </section>

      <Rule className="my-6" />

      {/* SOLICITUDES DE BAJA */}
      <section>
        <div className="flex items-baseline justify-between gap-3">
          <Eyebrow>Solicitudes de baja</Eyebrow>
          <span className="num text-[11px] text-faint">
            {solicitudes.filter((x) => x.estado !== 'resuelta').length} pendientes
          </span>
        </div>
        <p className="mt-1.5 text-[11.5px] leading-relaxed text-muted">
          Un cliente pidió que se borren sus datos. Tienes un mes para responder: anonimizar la ficha
          (se conservan las visitas sin sus datos) o bloquearla (no se puede abrir, se conserva).
          En los dos casos el llavero se retira.
        </p>

        {solicitudes.length === 0 ? (
          <p className="mt-2 text-[11.5px] text-faint">No hay solicitudes.</p>
        ) : (
          <ul className="mt-2 divide-y divide-line-soft rounded-[3px] border border-line bg-paper px-3.5">
            {solicitudes.map((x) => (
              <li key={x.id} className="flex flex-wrap items-center gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <p className="text-[12.5px] font-semibold text-ink">
                    {x.clientes?.nombre ?? 'Cliente'}{' '}
                    <span className="num text-[10.5px] font-normal text-faint">{x.clientes?.codigo}</span>
                  </p>
                  <p className="text-[10.5px] text-muted">
                    {new Date(x.creada_en).toLocaleDateString('es-ES')} · {x.estado}
                    {x.accion ? ` · ${x.accion}` : ''}
                  </p>
                </div>
                {x.estado !== 'resuelta' && (
                  <div className="flex gap-2">
                    <Btn v="outline" t="sm" onClick={() => void resolverBaja(x.id, 'anonimizar')}>
                      Anonimizar
                    </Btn>
                    <Btn v="quiet" t="sm" onClick={() => void resolverBaja(x.id, 'bloquear')}>
                      Bloquear
                    </Btn>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <Rule className="my-6" />

      {/* EQUIPO */}
      <section className="scroll-mt-24" id="equipo">
        <Eyebrow>Equipo</Eyebrow>
        <p className="mt-1.5 text-[11.5px] leading-relaxed text-muted">
          Los empleados entran con su propia cuenta y trabajan la cola, la agenda y las fichas.
          No ven los ajustes ni el cobro.
        </p>

        <ul className="mt-2 divide-y divide-line-soft rounded-[3px] border border-line bg-paper px-3.5">
          {db.barberos.map((b) => (
            <li key={b.id} className="flex items-center justify-between gap-3 py-2.5">
              <div className="min-w-0">
                <p className="truncate text-[12.5px] font-semibold text-ink">{b.nombre}</p>
                <p className="text-[10.5px] text-muted">{b.rol === 'dueno' ? 'Dueño' : 'Empleado'}</p>
              </div>
              {b.rol === 'barbero' && (
                <Btn v="quiet" t="sm" onClick={() => void quitar(b.id)}>
                  <Trash2 size={12} /> Quitar
                </Btn>
              )}
            </li>
          ))}
        </ul>

        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <Field label="Nombre del empleado">
            <input
              value={invitarNombre}
              onChange={(e) => setInvitarNombre(e.target.value)}
              className={inputClases}
              placeholder="Nombre"
            />
          </Field>
          <Field label="Correo del empleado">
            <input
              value={invitarEmail}
              onChange={(e) => setInvitarEmail(e.target.value)}
              className={inputClases}
              inputMode="email"
              placeholder="empleado@correo.com"
            />
          </Field>
        </div>
        <Btn v="outline" t="sm" className="mt-2.5" onClick={() => void invitar()}>
          <UserPlus size={13} /> Añadir empleado
        </Btn>

        {invitado && (
          <div className="mt-3 rounded-[3px] border border-sage/40 bg-sage/10 px-3.5 py-3">
            <p className="text-[11.5px] font-semibold text-ink">Cuenta creada para {invitado.email}</p>
            {invitado.password_temporal ? (
              <>
                <p className="mt-1 text-[11px] text-ink-soft">
                  Contraseña temporal:{' '}
                  <code className="font-mono text-[12px]">{invitado.password_temporal}</code>
                </p>
                <p className="mt-1 text-[10.5px] text-muted">
                  Compártela por un canal privado. Puede cambiarla con «¿Olvidaste tu contraseña?» en
                  la pantalla de acceso.
                </p>
              </>
            ) : (
              <p className="mt-1 text-[11px] text-ink-soft">
                Esa cuenta ya existía. Que entre con su contraseña o la recupere desde el acceso.
              </p>
            )}
          </div>
        )}
      </section>

      <Rule className="my-6" />

      {/* DATOS */}
      <section className="pb-6 scroll-mt-24" id="datos">
        <Eyebrow>Datos</Eyebrow>
        <div className="mt-2.5 flex flex-wrap gap-2">
          {!haySupabase && (
            <Btn v="outline" t="md" onClick={() => setReset(true)}>
              <RotateCcw size={13} /> Reiniciar demo
            </Btn>
          )}
          {haySupabase && (
            <Btn v="outline" t="md" onClick={() => void exportarDatos()}>
              <Download size={13} /> Descargar mis datos (JSON)
            </Btn>
          )}
          <Btn v="quiet" t="md" onClick={() => setSalirConfirm(true)}>
            <LogOut size={13} /> Cerrar sesión
          </Btn>
        </div>
        <p className="mt-3 text-[10.5px] leading-relaxed text-faint">
          {haySupabase
            ? 'Los datos viven en nuestra base de datos, aislados por local. Puedes descargar una copia completa en JSON cuando quieras.'
            : 'Todo se guarda en este navegador. La demo está aislada: no comparte datos con ningún local real ni con ningún servicio externo.'}
        </p>
      </section>

      <Confirmar
        open={reset}
        titulo="¿Reiniciar la demo?"
        texto="Se borran los cambios de esta sesión y vuelven los datos de ejemplo. No se puede deshacer."
        etiquetaConfirmar="Reiniciar"
        peligro
        onClose={() => setReset(false)}
        onConfirm={() => {
          reiniciarDemo();
          toast('Demo reiniciada', 'info');
        }}
      />

      <Confirmar
        open={salirConfirm}
        titulo="¿Cerrar la sesión?"
        texto="Se cierra la sesión en este navegador: la cola y las fichas volverán a pedir acceso."
        etiquetaConfirmar="Cerrar sesión"
        nota={null}
        onClose={() => setSalirConfirm(false)}
        onConfirm={() => {
          void salir().finally(() => navegar('/'));
        }}
      />
      <Sheet
        open={pedir}
        onClose={() => setPedir(false)}
        titulo="Pedir llaveros"
        descripcion="De 5 en 5. Te los preparamos y te los enviamos."
        pie={
          <Btn className="w-full" onClick={() => void pedirLlaveros()}>
            Enviar pedido
          </Btn>
        }
      >
        <div className="space-y-4">
          <div className="flex items-center justify-between rounded-[3px] border border-line bg-paper px-3.5 py-3">
            <button
              onClick={() => setCantidadPedido((n) => Math.max(5, n - 5))}
              className="inline-flex size-8 items-center justify-center rounded-[2px] border border-line text-[16px] text-ink-soft"
              aria-label="Quitar cinco"
            >
              −
            </button>
            <span className="num font-serif text-[24px] leading-none text-ink">{cantidadPedido}</span>
            <button
              onClick={() => setCantidadPedido((n) => n + 5)}
              className="inline-flex size-8 items-center justify-center rounded-[2px] border border-line text-[16px] text-ink-soft"
              aria-label="Añadir cinco"
            >
              +
            </button>
          </div>

          <div className="space-y-1.5 text-[11.5px] leading-relaxed text-muted">
            <p>
              Activos ahora: <span className="text-ink-soft">{cuota.activos}</span>
            </p>
            <p>
              Tu cuota no cambia:{' '}
              <span className="font-semibold text-ink">{fmtEuros(CUOTA_MENSUAL)}</span> al mes
            </p>
            <p className="text-clay">
              {cantidadPedido} llaveros a {fmtEuros(PRECIO_LLAVERO)} ={' '}
              {fmtEuros(cantidadPedido * PRECIO_LLAVERO)} una sola vez, por el llavero.
            </p>
            <p>Se te avisa cuando salgan y cuando lleguen. El importe aparece en tu factura.</p>
          </div>
        </div>
      </Sheet>

    </Shell>
  );
}
