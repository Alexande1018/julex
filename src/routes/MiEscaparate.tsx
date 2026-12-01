import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  ExternalLink,
  ImagePlus,
  Loader2,
  MapPin,
  Plus,
  Share2,
  Trash2,
} from 'lucide-react';
import { useDb } from '../lib/store';
import { haySupabase, supabase } from '../lib/supabase';
import { cargarEstadisticas, type EscaparateFoto, type EscaparatePromo, type EscaparateStats } from '../lib/escaparate';
import { imagenAWebpBlob } from '../lib/imagen';
import { fmtEuros } from '../lib/format';
import { TIPOS, vocabulario } from '../lib/vocabulario';
import { CodigoQr } from '../components/CodigoQr';
import {
  Btn,
  Confirmar,
  Eyebrow,
  Field,
  Pill,
  Rule,
  Switch,
  btnClases,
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

interface Config {
  publicado: boolean;
  descripcion: string;
  portada_url: string | null;
  color: string;
  instagram: string;
  facebook: string;
  tiktok: string;
  web: string;
  mostrar_publicidad: boolean;
  radio_metros: number;
  categorias: string[];
  permitir_competencia: boolean;
  lat: number | null;
  lng: number | null;
}

const CONFIG_INICIAL: Config = {
  publicado: false,
  descripcion: '',
  portada_url: null,
  color: '#3E4A35',
  instagram: '',
  facebook: '',
  tiktok: '',
  web: '',
  mostrar_publicidad: true,
  radio_metros: 1000,
  categorias: [],
  permitir_competencia: false,
  lat: null,
  lng: null,
};

const DEMO_FOTOS: EscaparateFoto[] = [
  {
    id: 'demo-1', url: '/img/manos.webp', titulo: 'Corte y barba', descripcion: 'Un trabajo del día a día.',
    servicio_id: null, servicio: 'Corte', barbero_id: null, barbero: null, precio: 18, orden: 0,
  },
  {
    id: 'demo-2', url: '/img/oficios/barberia.webp', titulo: 'El local', descripcion: 'Luz natural y dos sillones.',
    servicio_id: null, servicio: null, barbero_id: null, barbero: null, precio: null, orden: 1,
  },
];

const DEMO_PROMOS: EscaparatePromo[] = [
  { id: 'demo-p1', titulo: 'Corte + barba', texto: 'Esta semana, 25 € en vez de 30 €.', imagen_url: null, desde: null, hasta: null },
];

const DEMO_STATS: EscaparateStats = {
  desde: new Date().toISOString(),
  visitas: 128, impresiones: 42, clics: 9, reservas: 4,
  reservas_confirmadas: 3, reservas_atendidas: 2, reservas_canceladas: 1,
  reservas_publicidad: 1, clientes_nuevos: 2,
};

export default function MiEscaparate() {
  const db = useDb();
  const barberiaId = db.sesion?.barberiaId ?? db.barberias[0]?.id ?? '';
  const barberia = db.barberias.find((b) => b.id === barberiaId);
  const v = vocabulario(barberia?.tipo);
  const [config, setConfig] = useState<Config>(CONFIG_INICIAL);
  const [fotos, setFotos] = useState<EscaparateFoto[]>([]);
  const [promos, setPromos] = useState<EscaparatePromo[]>([]);
  const [stats, setStats] = useState<EscaparateStats | null>(null);
  const [activo, setActivo] = useState(false);
  const [precioListo, setPrecioListo] = useState(false);
  const [suscripcion, setSuscripcion] = useState<string | null>(null);
  const [cortesia, setCortesia] = useState(false);
  const [mensajeComplemento, setMensajeComplemento] = useState('');
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [subiendo, setSubiendo] = useState(false);
  const [bloqueados, setBloqueados] = useState<{ id: string; nombre: string; slug: string }[]>([]);
  const [bloqueoSlug, setBloqueoSlug] = useState('');
  const [nuevaFoto, setNuevaFoto] = useState({ titulo: '', descripcion: '', servicio: '', barbero: '', precio: '' });
  const [nuevaPromo, setNuevaPromo] = useState({ titulo: '', texto: '', desde: '', hasta: '' });
  const [fotoFile, setFotoFile] = useState<File | null>(null);
  const [portadaFile, setPortadaFile] = useState<File | null>(null);
  const fileFoto = useRef<HTMLInputElement>(null);
  const filePortada = useRef<HTMLInputElement>(null);
  const [confirmarBaja, setConfirmarBaja] = useState(false);

  const servicios = db.servicios.filter((s) => s.barberiaId === barberiaId && s.activo);
  const equipo = db.barberos.filter((p) => p.barberiaId === barberiaId);
  const urlPublica = barberia ? `${window.location.origin}/local/${barberia.slug}` : '';
  const demo = !haySupabase;

  useEffect(() => {
    let vivo = true;
    (async () => {
      setCargando(true);
      if (demo) {
        if (!vivo) return;
        setConfig({
          ...CONFIG_INICIAL,
          publicado: true,
          descripcion: 'Cortes clásicos, arreglo de barba y un rato de conversación. Sin prisas y sin ruido.',
          portada_url: '/img/oficios/barberia.webp',
          color: barberia?.color ?? '#3E4A35',
          lat: 38.345,
          lng: -0.481,
          instagram: 'https://instagram.com/',
        });
        setFotos(DEMO_FOTOS);
        setPromos(DEMO_PROMOS);
        setStats(DEMO_STATS);
        setActivo(true);
        setCortesia(true);
        setPrecioListo(false);
        setCargando(false);
        return;
      }
      if (!barberiaId || !supabase) {
        setCargando(false);
        return;
      }
      const { data: cfg, error } = await supabase
        .from('escaparates')
        .select('*')
        .eq('barberia_id', barberiaId)
        .maybeSingle();
      if (!vivo) return;
      if (error) {
        toast('Falta aplicar la migración del Escaparate en este entorno', 'aviso');
        setCargando(false);
        return;
      }
      if (cfg) {
        setConfig({
          publicado: Boolean(cfg.publicado),
          descripcion: String(cfg.descripcion ?? ''),
          portada_url: cfg.portada_url ? String(cfg.portada_url) : null,
          color: String(cfg.color ?? '#3E4A35'),
          instagram: String(cfg.instagram ?? ''),
          facebook: String(cfg.facebook ?? ''),
          tiktok: String(cfg.tiktok ?? ''),
          web: String(cfg.web ?? ''),
          mostrar_publicidad: Boolean(cfg.mostrar_publicidad),
          radio_metros: Number(cfg.radio_metros ?? 1000),
          categorias: Array.isArray(cfg.categorias_permitidas) ? cfg.categorias_permitidas : [],
          permitir_competencia: Boolean(cfg.permitir_competencia),
          lat: cfg.lat == null ? null : Number(cfg.lat),
          lng: cfg.lng == null ? null : Number(cfg.lng),
        });
      }
      const { data: local } = await supabase
        .from('barberias')
        .select('escaparate_activo')
        .eq('id', barberiaId)
        .maybeSingle();
      if (!vivo) return;
      setActivo(Boolean(local?.escaparate_activo));

      const { data: fs } = await supabase
        .from('escaparate_fotos')
        .select('*, servicios(nombre), barberos(nombre)')
        .eq('barberia_id', barberiaId)
        .eq('activo', true)
        .order('orden');
      const { data: ps } = await supabase
        .from('escaparate_promos')
        .select('*')
        .eq('barberia_id', barberiaId)
        .order('creada_en', { ascending: false });
      if (!vivo) return;
      setFotos(
        (fs ?? []).map((f: any) => ({
          id: f.id,
          url: f.url,
          titulo: f.titulo ?? '',
          descripcion: f.descripcion ?? '',
          servicio_id: f.servicio_id,
          servicio: f.servicios?.nombre ?? null,
          barbero_id: f.barbero_id,
          barbero: f.barberos?.nombre ?? null,
          precio: f.precio == null ? null : Number(f.precio),
          orden: f.orden ?? 0,
        })),
      );
      setPromos((ps ?? []) as EscaparatePromo[]);
      setStats(await cargarEstadisticas(barberiaId));
      const { data: bl } = await supabase.rpc('escaparate_bloqueados');
      if (vivo && Array.isArray(bl)) setBloqueados(bl as any);

      try {
        const { data: est } = await supabase.functions.invoke('stripe-escaparate', {
          body: { accion: 'estado' },
        });
        if (vivo && est) {
          setPrecioListo(Boolean(est.precio_listo));
          setSuscripcion(est.suscripcion ?? null);
          setCortesia(Boolean(est.cortesia));
          setMensajeComplemento(String(est.mensaje ?? ''));
          if (typeof est.pagada === 'boolean') setActivo(est.pagada);
        }
      } catch {
        /* la función puede no estar desplegada todavía */
      }
      if (vivo) setCargando(false);
    })();
    return () => {
      vivo = false;
    };
  }, [barberiaId, barberia?.color, demo]);

  const guardar = async (parcial: Partial<Config> = {}) => {
    const c = { ...config, ...parcial };
    setConfig(c);
    if (!haySupabase || !supabase || !barberiaId) return;
    setGuardando(true);
    const { error } = await supabase
      .from('escaparates')
      .update({
        publicado: c.publicado,
        descripcion: c.descripcion,
        portada_url: c.portada_url,
        color: c.color,
        instagram: c.instagram,
        facebook: c.facebook,
        tiktok: c.tiktok,
        web: c.web,
        mostrar_publicidad: c.mostrar_publicidad,
        radio_metros: c.radio_metros,
        categorias_permitidas: c.categorias,
        permitir_competencia: c.permitir_competencia,
        lat: c.lat,
        lng: c.lng,
        actualizado_en: new Date().toISOString(),
      })
      .eq('barberia_id', barberiaId);
    setGuardando(false);
    if (error) toast(error.message, 'aviso');
    else toast('Escaparate guardado', 'ok');
  };

  const alternarPublicado = async (v: boolean) => {
    if (!activo && v) {
      toast('Primero contrata el complemento', 'aviso');
      return;
    }
    await guardar({ publicado: v });
  };

  const subir = async (file: File, tipo: 'portada' | 'foto'): Promise<string | null> => {
    if (!haySupabase || !supabase || !barberiaId) {
      return tipo === 'portada' ? '/img/oficios/barberia.webp' : '/img/manos.webp';
    }
    try {
      const blob = await imagenAWebpBlob(file);
      const nombre = `${tipo}-${Date.now()}.webp`;
      const ruta = `${barberiaId}/escaparate/${nombre}`;
      const { error } = await supabase.storage.from('logos').upload(ruta, blob, {
        contentType: 'image/webp',
        upsert: false,
      });
      if (error) throw new Error(error.message);
      return supabase.storage.from('logos').getPublicUrl(ruta).data.publicUrl;
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudo subir la imagen', 'aviso');
      return null;
    }
  };

  const subirPortada = async () => {
    if (!portadaFile) return;
    setSubiendo(true);
    const url = await subir(portadaFile, 'portada');
    setSubiendo(false);
    if (url) {
      setPortadaFile(null);
      if (filePortada.current) filePortada.current.value = '';
      await guardar({ portada_url: url });
    }
  };

  const añadirFoto = async () => {
    if (!nuevaFoto.titulo.trim() || !fotoFile) {
      toast('Pon un título y elige una foto', 'aviso');
      return;
    }
    setSubiendo(true);
    const url = await subir(fotoFile, 'foto');
    setSubiendo(false);
    if (!url) return;
    const nueva: EscaparateFoto = {
      id: `local-${Date.now()}`,
      url,
      titulo: nuevaFoto.titulo.trim(),
      descripcion: nuevaFoto.descripcion.trim(),
      servicio_id: nuevaFoto.servicio || null,
      servicio: servicios.find((s) => s.id === nuevaFoto.servicio)?.nombre ?? null,
      barbero_id: nuevaFoto.barbero || null,
      barbero: equipo.find((p) => p.id === nuevaFoto.barbero)?.nombre ?? null,
      precio: nuevaFoto.precio ? Number(nuevaFoto.precio) : null,
      orden: fotos.length,
    };
    if (haySupabase && supabase && barberiaId) {
      const { data, error } = await supabase
        .from('escaparate_fotos')
        .insert({
          barberia_id: barberiaId,
          url,
          titulo: nueva.titulo,
          descripcion: nueva.descripcion,
          servicio_id: nueva.servicio_id,
          barbero_id: nueva.barbero_id,
          precio: nueva.precio,
          orden: nueva.orden,
        })
        .select('id')
        .single();
      if (error) {
        toast(error.message, 'aviso');
        return;
      }
      nueva.id = data.id;
    }
    setFotos((f) => [...f, nueva]);
    setNuevaFoto({ titulo: '', descripcion: '', servicio: '', barbero: '', precio: '' });
    setFotoFile(null);
    if (fileFoto.current) fileFoto.current.value = '';
    toast('Trabajo añadido', 'ok');
  };

  const borrarFoto = async (f: EscaparateFoto) => {
    if (haySupabase && supabase) {
      const { error } = await supabase.from('escaparate_fotos').update({ activo: false }).eq('id', f.id);
      if (error) {
        toast(error.message, 'aviso');
        return;
      }
    }
    setFotos((lista) => lista.filter((x) => x.id !== f.id));
    toast('Trabajo retirado', 'ok');
  };

  const añadirPromo = async () => {
    if (nuevaPromo.titulo.trim().length < 2) {
      toast('Pon un título a la promoción', 'aviso');
      return;
    }
    const p: EscaparatePromo = {
      id: `local-${Date.now()}`,
      titulo: nuevaPromo.titulo.trim(),
      texto: nuevaPromo.texto.trim(),
      imagen_url: null,
      desde: nuevaPromo.desde || null,
      hasta: nuevaPromo.hasta || null,
    };
    if (haySupabase && supabase && barberiaId) {
      const { data, error } = await supabase
        .from('escaparate_promos')
        .insert({
          barberia_id: barberiaId,
          titulo: p.titulo,
          texto: p.texto,
          desde: p.desde,
          hasta: p.hasta,
        })
        .select('id')
        .single();
      if (error) {
        toast(error.message, 'aviso');
        return;
      }
      p.id = data.id;
    }
    setPromos((lista) => [p, ...lista]);
    setNuevaPromo({ titulo: '', texto: '', desde: '', hasta: '' });
    toast('Promoción publicada', 'ok');
  };

  const borrarPromo = async (p: EscaparatePromo) => {
    if (haySupabase && supabase) {
      const { error } = await supabase.from('escaparate_promos').update({ activo: false }).eq('id', p.id);
      if (error) {
        toast(error.message, 'aviso');
        return;
      }
    }
    setPromos((lista) => lista.filter((x) => x.id !== p.id));
    toast('Promoción retirada', 'ok');
  };

  const usarUbicacion = () => {
    if (!navigator.geolocation) {
      toast('Este navegador no da la ubicación', 'aviso');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        void guardar({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        toast('Ubicación del local guardada', 'ok');
      },
      () => toast('No se pudo leer la ubicación. Revisa los permisos.', 'aviso'),
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  const bloquear = async (slug: string, poner: boolean) => {
    if (!slug.trim()) return;
    if (haySupabase && supabase) {
      const { error } = await supabase.rpc('escaparate_bloquear', { p_slug: slug.trim(), p_bloquear: poner });
      if (error) {
        toast(error.message, 'aviso');
        return;
      }
      const { data } = await supabase.rpc('escaparate_bloqueados');
      if (Array.isArray(data)) setBloqueados(data as any);
    } else {
      setBloqueados((lista) =>
        poner
          ? [...lista, { id: `bl-${slug}`, nombre: slug, slug }]
          : lista.filter((b) => b.slug !== slug),
      );
    }
    setBloqueoSlug('');
    toast(poner ? 'Establecimiento bloqueado' : 'Establecimiento desbloqueado', 'ok');
  };

  const accionSuscripcion = async (accion: 'activar' | 'cancelar') => {
    if (!haySupabase || !supabase) {
      setActivo(accion === 'activar');
      toast(accion === 'activar' ? 'En la demo el complemento queda activo' : 'En la demo el complemento queda inactivo', 'ok');
      return;
    }
    setGuardando(true);
    try {
      const { data, error } = await supabase.functions.invoke('stripe-escaparate', { body: { accion } });
      if (error) throw new Error(error.message);
      if (data?.estado === 'error') throw new Error(data.mensaje);
      setActivo(Boolean(data?.pagada));
      toast(data?.mensaje ?? 'Hecho', 'ok');
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudo cambiar el complemento', 'aviso');
    } finally {
      setGuardando(false);
      setConfirmarBaja(false);
    }
  };

  const compartir = async () => {
    try {
      if (navigator.share) await navigator.share({ title: barberia?.nombre ?? 'Mi escaparate', url: urlPublica });
      else {
        await navigator.clipboard.writeText(urlPublica);
        toast('Enlace copiado', 'ok');
      }
    } catch {
      /* cerrado por el usuario */
    }
  };

  const categorias = useMemo(
    () => TIPOS.filter((t) => t.tipo !== barberia?.tipo),
    [barberia?.tipo],
  );

  if (cargando) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-ivory">
        <Loader2 size={18} className="animate-spin text-muted" />
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-ivory">
      <div className="mx-auto w-full max-w-3xl px-5 pb-20 pt-6">
        <div className="flex items-center justify-between gap-3">
          <Link to="/barbero/ajustes" className="inline-flex items-center gap-1.5 text-[11px] font-medium text-muted hover:text-ink">
            <ArrowLeft size={13} /> Ajustes
          </Link>
          <Link to="/barbero/panel" className="text-[11px] text-muted hover:text-ink">Panel</Link>
        </div>

        <header className="mt-5 flex flex-wrap items-start justify-between gap-4">
          <div>
            <Eyebrow>Mi Escaparate</Eyebrow>
            <h1 className="mt-1 font-serif text-[31px] leading-tight text-ink">
              La página de {barberia?.nombre ?? 'tu negocio'}
            </h1>
            <p className="mt-1.5 max-w-[52ch] text-[12.5px] leading-relaxed text-muted">
              Una miniweb profesional con tus servicios, tus trabajos y tu agenda. Se actualiza sola
              con lo que ya tienes en JULEX.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link to={`/local/${barberia?.slug ?? ''}`} target="_blank" className={btnClases('outline', 'sm')}>
              Ver <ExternalLink size={12} />
            </Link>
            <button onClick={() => void compartir()} className={btnClases('outline', 'sm')}>
              <Share2 size={12} /> Compartir
            </button>
          </div>
        </header>

        <div className="mt-5 flex flex-wrap items-center gap-2">
          <Pill tono={activo ? 'ok' : 'neutral'}>
            {cortesia ? 'Acceso de prueba' : activo ? 'Complemento activo' : 'Complemento no activo'}
          </Pill>
          <Pill tono={config.publicado && activo ? 'ok' : 'warn'}>
            {config.publicado && activo ? 'Publicado' : 'No publicado'}
          </Pill>
          <span className="text-[11px] text-faint">
            {cortesia ? 'Acceso de prueba · sin cobro.' : '5 €/mes + IVA, dentro de tu suscripción.'}
          </span>
        </div>

        {!activo && (
          <section className="mt-5 border border-bronze/40 bg-bronze/5 px-4 py-4">
            <h2 className="font-serif text-[20px] text-ink">Tu escaparate, por 5 € más al mes</h2>
            <p className="mt-1 text-[12px] leading-relaxed text-ink-soft">
              Incluye la página pública y la red de comercios cercanos. Se añade a tu suscripción
              principal; si lo das de baja, dejas de publicar pero conservas la configuración.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Btn
                v="primary"
                t="sm"
                disabled={guardando || !precioListo || !suscripcion}
                onClick={() => void accionSuscripcion('activar')}
              >
                {guardando ? 'Activando…' : 'Activar por 5 €/mes + IVA'}
              </Btn>
              {!precioListo && (
                <span className="text-[11px] text-clay">
                  Falta el precio de Escaparate en Stripe; todavía no se puede contratar.
                </span>
              )}
              {precioListo && !suscripcion && (
                <span className="max-w-[42ch] text-[11px] leading-relaxed text-clay">
                  {mensajeComplemento ||
                    'Este local no tiene suscripción de Stripe. El complemento se cobra en la cuota con tarjeta; activa antes el cobro automático.'}
                </span>
              )}
            </div>
          </section>
        )}

        {activo && cortesia && (
          <div className="mt-4 border border-sage/40 bg-sage/5 px-3.5 py-3">
            <p className="text-[11.5px] leading-relaxed text-ink-soft">
              Acceso de prueba: este local puede usar Escaparate sin cobro. No hay ninguna
              suscripción de Stripe asociada; puedes publicar y configurar todo, pero no se cobra el
              complemento.
            </p>
          </div>
        )}

        {activo && !cortesia && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border border-line bg-paper px-3.5 py-3">
            <p className="text-[11.5px] text-ink-soft">
              {suscripcion ? `Suscripción ${suscripcion.slice(0, 18)}…` : 'Complemento activo en tu suscripción'}
            </p>
            <button onClick={() => setConfirmarBaja(true)} className="text-[11px] font-semibold text-clay underline underline-offset-4">
              Dar de baja
            </button>
          </div>
        )}

        <Rule className="my-7" />

        <section>
          <div className="flex items-center justify-between gap-3">
            <div>
              <Eyebrow>Publicación</Eyebrow>
              <h2 className="mt-0.5 font-serif text-[23px]">Apariencia y texto</h2>
            </div>
          </div>
          <div className="mt-3 border border-line bg-paper px-4 py-4">
            <Switch
              checked={config.publicado}
              onChange={(x) => void alternarPublicado(x)}
              label="Publicar mi escaparate"
              description="Mientras esté apagado, el enlace no existe para nadie."
              disabled={!activo}
            />
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <Field label="Descripción" hint={`${config.descripcion.length}/600`}>
                  <textarea
                    value={config.descripcion}
                    maxLength={600}
                    rows={3}
                    onChange={(e) => setConfig((c) => ({ ...c, descripcion: e.target.value }))}
                    className={inputClases}
                    placeholder="Qué haces, cómo trabajas y por qué venir."
                  />
                </Field>
              </div>
              <div>
                <Field label="Color">
                  <div className="flex flex-wrap gap-2">
                    {COLORES.map((c) => (
                      <button
                        key={c.hex}
                        type="button"
                        title={c.nombre}
                        onClick={() => setConfig((x) => ({ ...x, color: c.hex }))}
                        className={cn(
                          'size-8 rounded-full border-2',
                          config.color === c.hex ? 'border-ink' : 'border-transparent',
                        )}
                        style={{ backgroundColor: c.hex }}
                      />
                    ))}
                  </div>
                </Field>
              </div>
              <div>
                <Field label="Portada">
                  <input
                    ref={filePortada}
                    type="file"
                    accept="image/*"
                    onChange={(e) => setPortadaFile(e.target.files?.[0] ?? null)}
                    className="block w-full text-[12px] text-muted file:mr-3 file:border file:border-line file:bg-paper file:px-3 file:py-1.5 file:text-[11px] file:font-semibold"
                  />
                  {portadaFile && (
                    <Btn v="outline" t="sm" className="mt-2" onClick={() => void subirPortada()} disabled={subiendo}>
                      {subiendo ? 'Subiendo…' : 'Subir portada'}
                    </Btn>
                  )}
                  {config.portada_url && (
                    <img src={config.portada_url} alt="" className="mt-2 h-24 w-full object-cover" />
                  )}
                </Field>
              </div>
            </div>
            <div className="mt-3 grid gap-2 sm:grid-cols-3">
              <Field label="Instagram"><input value={config.instagram} onChange={(e) => setConfig((c) => ({ ...c, instagram: e.target.value }))} className={inputClases} placeholder="https://instagram.com/…" /></Field>
              <Field label="Facebook"><input value={config.facebook} onChange={(e) => setConfig((c) => ({ ...c, facebook: e.target.value }))} className={inputClases} placeholder="https://facebook.com/…" /></Field>
              <Field label="Web"><input value={config.web} onChange={(e) => setConfig((c) => ({ ...c, web: e.target.value }))} className={inputClases} placeholder="https://…" /></Field>
            </div>
            <div className="mt-4 flex justify-end">
              <Btn v="primary" t="sm" onClick={() => void guardar()} disabled={guardando}>
                {guardando ? 'Guardando…' : 'Guardar apariencia'}
              </Btn>
            </div>
          </div>
        </section>

        <section className="mt-8">
          <div className="flex items-baseline justify-between gap-3">
            <div>
              <Eyebrow>Trabajos</Eyebrow>
              <h2 className="mt-0.5 font-serif text-[23px]">La galería</h2>
            </div>
            <span className="text-[10.5px] text-faint">{fotos.length}/12</span>
          </div>
          <p className="mt-1 text-[10.5px] leading-relaxed text-faint">
            Sube solo fotos que puedas publicar. Se reducen a WebP antes de subirlas; máximo 12.
          </p>
          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
            {fotos.map((f) => (
              <article key={f.id} className="border border-line bg-paper">
                <img src={f.url} alt={f.titulo} className="aspect-[4/5] w-full object-cover" loading="lazy" />
                <div className="p-2.5">
                  <p className="truncate text-[12px] font-medium">{f.titulo || 'Sin título'}</p>
                  <p className="mt-0.5 truncate text-[10.5px] text-muted">
                    {[f.servicio, f.barbero, f.precio != null ? fmtEuros(f.precio) : null].filter(Boolean).join(' · ') || 'Sin servicio'}
                  </p>
                  <button onClick={() => void borrarFoto(f)} className="mt-1.5 inline-flex items-center gap-1 text-[10px] text-clay">
                    <Trash2 size={10} /> Retirar
                  </button>
                </div>
              </article>
            ))}
          </div>

          <div className="mt-3 border border-line bg-paper px-4 py-4">
            <p className="flex items-center gap-1.5 text-[12px] font-semibold text-ink">
              <ImagePlus size={13} /> Añadir un trabajo
            </p>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              <Field label="Título"><input value={nuevaFoto.titulo} onChange={(e) => setNuevaFoto((x) => ({ ...x, titulo: e.target.value }))} className={inputClases} maxLength={80} /></Field>
              <Field label="Foto"><input ref={fileFoto} type="file" accept="image/*" onChange={(e) => setFotoFile(e.target.files?.[0] ?? null)} className="block w-full text-[12px] text-muted file:mr-3 file:border file:border-line file:bg-paper file:px-3 file:py-1.5 file:text-[11px] file:font-semibold" /></Field>
              <Field label="Servicio"><select value={nuevaFoto.servicio} onChange={(e) => setNuevaFoto((x) => ({ ...x, servicio: e.target.value }))} className={inputClases}><option value="">Sin servicio</option>{servicios.map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}</select></Field>
              <Field label="Profesional"><select value={nuevaFoto.barbero} onChange={(e) => setNuevaFoto((x) => ({ ...x, barbero: e.target.value }))} className={inputClases}><option value="">Sin profesional</option>{equipo.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}</select></Field>
              <Field label="Precio (opcional)"><input type="number" min="0" step="0.5" value={nuevaFoto.precio} onChange={(e) => setNuevaFoto((x) => ({ ...x, precio: e.target.value }))} className={inputClases} /></Field>
              <Field label="Descripción"><input value={nuevaFoto.descripcion} onChange={(e) => setNuevaFoto((x) => ({ ...x, descripcion: e.target.value }))} className={inputClases} maxLength={300} /></Field>
            </div>
            <div className="mt-3 flex justify-end">
              <Btn v="primary" t="sm" onClick={() => void añadirFoto()} disabled={subiendo}>
                {subiendo ? 'Subiendo…' : 'Añadir a la galería'}
              </Btn>
            </div>
          </div>
        </section>

        <section className="mt-8">
          <Eyebrow>Novedades</Eyebrow>
          <h2 className="mt-0.5 font-serif text-[23px]">Promociones</h2>
          <div className="mt-3 space-y-2">
            {promos.map((p) => (
              <div key={p.id} className="flex items-start justify-between gap-3 border border-line bg-paper px-3.5 py-3">
                <div className="min-w-0">
                  <p className="text-[13px] font-medium">{p.titulo}</p>
                  {p.texto && <p className="mt-0.5 text-[11.5px] text-ink-soft">{p.texto}</p>}
                  <p className="mt-1 text-[10px] uppercase tracking-[0.12em] text-faint">
                    {p.hasta ? `Hasta el ${p.hasta}` : 'Sin fecha de fin'}
                  </p>
                </div>
                <button onClick={() => void borrarPromo(p)} className="text-[10px] text-clay"><Trash2 size={11} /></button>
              </div>
            ))}
            {promos.length === 0 && <p className="text-[12px] text-muted">Todavía no hay promociones.</p>}
            <p className="text-[10px] leading-relaxed text-faint">
              Las promociones con fecha de fin dejan de mostrarse solas en el escaparate; no hace falta
              borrarlas.
            </p>
          </div>
          <div className="mt-3 border border-line bg-paper px-4 py-4">
            <p className="text-[12px] font-semibold text-ink">Nueva promoción</p>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              <Field label="Título"><input value={nuevaPromo.titulo} onChange={(e) => setNuevaPromo((x) => ({ ...x, titulo: e.target.value }))} className={inputClases} maxLength={80} /></Field>
              <Field label="Texto"><input value={nuevaPromo.texto} onChange={(e) => setNuevaPromo((x) => ({ ...x, texto: e.target.value }))} className={inputClases} maxLength={300} /></Field>
              <Field label="Desde"><input type="date" value={nuevaPromo.desde} onChange={(e) => setNuevaPromo((x) => ({ ...x, desde: e.target.value }))} className={inputClases} /></Field>
              <Field label="Hasta"><input type="date" value={nuevaPromo.hasta} onChange={(e) => setNuevaPromo((x) => ({ ...x, hasta: e.target.value }))} className={inputClases} /></Field>
            </div>
            <div className="mt-3 flex justify-end">
              <Btn v="outline" t="sm" onClick={() => void añadirPromo()}><Plus size={12} /> Publicar</Btn>
            </div>
          </div>
        </section>

        <section className="mt-8">
          <Eyebrow>Comercios cercanos</Eyebrow>
          <h2 className="mt-0.5 font-serif text-[23px]">Recomendaciones</h2>
          <div className="mt-3 border border-line bg-paper px-4 py-3">
            <Switch
              checked={config.mostrar_publicidad}
              onChange={(x) => void guardar({ mostrar_publicidad: x })}
              label="Mostrar publicidad de otros comercios"
              description="Una sola recomendación discreta al final de la tarjeta de tus clientes. Nunca interrumpe."
            />
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <Field label="Radio" hint="metros">
                <input type="number" min={100} max={5000} step={50} value={config.radio_metros} onChange={(e) => setConfig((c) => ({ ...c, radio_metros: Number(e.target.value) }))} className={inputClases} />
              </Field>
              <Field label="Ubicación del local" hint={config.lat ? 'Lista' : 'Sin ubicación'}>
                <button type="button" onClick={usarUbicacion} className={btnClases('outline', 'sm')}>
                  <MapPin size={12} /> Usar mi ubicación actual
                </button>
              </Field>
            </div>
            <div className="mt-3">
              <p className="eyebrow">Categorías que permites</p>
              <p className="mt-0.5 text-[10.5px] text-faint">Si no marcas ninguna, se permiten todas las compatibles salvo la competencia directa.</p>
              <div className="mt-2 grid grid-cols-2 gap-1 sm:grid-cols-3">
                {categorias.map((t) => (
                  <label key={t.tipo} className="flex items-center gap-1.5 text-[11.5px] text-ink-soft">
                    <input
                      type="checkbox"
                      checked={config.categorias.includes(t.tipo)}
                      onChange={(e) =>
                        setConfig((c) => ({
                          ...c,
                          categorias: e.target.checked
                            ? [...c.categorias, t.tipo]
                            : c.categorias.filter((x) => x !== t.tipo),
                        }))
                      }
                    />
                    {t.etiqueta}
                  </label>
                ))}
              </div>
            </div>
            <div className="mt-3">
              <Switch
                checked={config.permitir_competencia}
                onChange={(x) => void guardar({ permitir_competencia: x })}
                label="Permitir competencia directa"
                description="Por defecto se excluye el mismo oficio y los servicios que se solapan."
              />
            </div>
            <div className="mt-3 flex justify-end">
              <Btn v="primary" t="sm" onClick={() => void guardar()} disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar recomendaciones'}</Btn>
            </div>
            <div className="mt-4 border-t border-line-soft pt-3">
              <p className="eyebrow">Establecimientos bloqueados</p>
              {bloqueados.length === 0 ? (
                <p className="mt-1 text-[11px] text-faint">Ninguno.</p>
              ) : (
                <ul className="mt-1 space-y-1">
                  {bloqueados.map((b) => (
                    <li key={b.id} className="flex items-center justify-between text-[11.5px]">
                      <span>{b.nombre}</span>
                      <button onClick={() => void bloquear(b.slug, false)} className="text-[10px] text-clay">Quitar</button>
                    </li>
                  ))}
                </ul>
              )}
              <div className="mt-2 flex gap-2">
                <input value={bloqueoSlug} onChange={(e) => setBloqueoSlug(e.target.value)} placeholder="enlace del comercio (slug)" className={inputClases} />
                <Btn v="outline" t="sm" onClick={() => void bloquear(bloqueoSlug, true)}>Bloquear</Btn>
              </div>
            </div>
          </div>
        </section>

        <section className="mt-8">
          <Eyebrow>Resultados</Eyebrow>
          <h2 className="mt-0.5 font-serif text-[23px]">Qué está pasando</h2>
          <p className="mt-1 text-[10.5px] text-faint">Últimos 30 días. Sin datos personales y sin atribuir ingresos que no se puedan comprobar.</p>
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[
              ['Visitas', stats?.visitas ?? 0],
              ['Veces anunciado', stats?.impresiones ?? 0],
              ['Clics desde otros', stats?.clics ?? 0],
              ['Reservas', stats?.reservas ?? 0],
              ['Confirmadas', stats?.reservas_confirmadas ?? 0],
              ['Atendidas', stats?.reservas_atendidas ?? 0],
              ['Canceladas', stats?.reservas_canceladas ?? 0],
              ['Desde publicidad', stats?.reservas_publicidad ?? 0],
              ['Clientes nuevos', stats?.clientes_nuevos ?? 0],
            ].map(([etiqueta, valor]) => (
              <div key={String(etiqueta)} className="border border-line bg-paper px-3.5 py-3">
                <p className="num font-serif text-[25px] leading-none">{valor}</p>
                <p className="mt-1 text-[10px] uppercase tracking-[0.14em] text-muted">{etiqueta}</p>
              </div>
            ))}
          </div>
          {demo && <p className="mt-2 text-[10px] text-faint">En la demo son cifras de ejemplo.</p>}
          <p className="mt-2 text-[10px] leading-relaxed text-faint">
            «Clientes nuevos» cuenta la primera visita atendida que consta en JULEX para ese cliente;
            si no hay historial suficiente, no se atribuye. Las cancelaciones y ausencias se cuentan
            aparte. No se atribuyen ingresos.
          </p>
        </section>

        <section className="mt-8">
          <Eyebrow>Enlace y QR</Eyebrow>
          <h2 className="mt-0.5 font-serif text-[23px]">Para compartir</h2>
          <div className="mt-3 grid gap-4 md:grid-cols-2">
            <div className="border border-line bg-paper px-4 py-4">
              <p className="text-[11px] text-ink-soft">Este es tu enlace público. Funciona sin cuenta y sin llavero.</p>
              <p className="mt-2 break-all border border-line-soft bg-ivory px-2.5 py-2 text-[11px] text-ink-soft">{urlPublica}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button onClick={() => void compartir()} className={btnClases('outline', 'sm')}><Share2 size={12} /> Compartir</button>
                <a href={urlPublica} target="_blank" rel="noopener noreferrer" className={btnClases('outline', 'sm')}><ExternalLink size={12} /> Abrir</a>
              </div>
            </div>
            <CodigoQr
              url={urlPublica}
              titulo="QR del escaparate"
              pie="Abre el escaparate"
              subtitulo="El QR del escaparate. Se puede imprimir en el mostrador o en una tarjeta; no lleva datos de ningún cliente."
              nombreFichero={`escaparate-${barberia?.slug ?? 'local'}`}
            />
          </div>
        </section>

        <p className="mt-8 text-[10.5px] leading-relaxed text-faint">
          Si el complemento deja de estar pagado, el escaparate deja de publicarse y deja de aparecer
          en las recomendaciones. La configuración se conserva para cuando vuelvas a activarlo. Los
          llaveros, las citas y el resto de JULEX siguen funcionando igual.
        </p>
      </div>

      <Confirmar
        open={confirmarBaja}
        titulo="¿Dar de baja Escaparate?"
        texto="Dejarás de tener página pública y de aparecer en comercios cercanos. La configuración se conserva. Tu suscripción principal no cambia."
        etiquetaConfirmar="Dar de baja"
        peligro
        onClose={() => setConfirmarBaja(false)}
        onConfirm={() => void accionSuscripcion('cancelar')}
      />
    </div>
  );
}
