import { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowUpRight, Clock3, MapPin, Phone, Share2 } from 'lucide-react';
import {
  cargarEscaparate,
  registrarEvento,
  sesionEscaparate,
  type EscaparatePublico,
} from '../lib/escaparate';
import { huecosPublicos } from '../lib/publico';
import { fmtDuracion, fmtEuros } from '../lib/format';
import { vocabulario } from '../lib/vocabulario';
import { Wordmark } from '../components/ui';

const DIAS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

function contraste(hex: string): string {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.replace(/(.)/g, '$1$1') : h, 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return (r * 299 + g * 587 + b * 114) / 1000 > 150 ? '#16170f' : '#ffffff';
}

function meta(nombre: string, contenido: string, propiedad = false) {
  if (!contenido) return;
  const selector = propiedad ? `meta[property="${nombre}"]` : `meta[name="${nombre}"]`;
  let el = document.querySelector(selector) as HTMLMetaElement | null;
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(propiedad ? 'property' : 'name', nombre);
    document.head.appendChild(el);
  }
  el.setAttribute('content', contenido);
}

function accionDe(tipo: string): string {
  if (tipo === 'barberia') return 'Quiero este corte';
  if (tipo === 'unas') return 'Quiero este diseño';
  if (tipo === 'tatuaje') return 'Quiero algo parecido';
  if (tipo === 'estetica' || tipo === 'depilacion') return 'Quiero este tratamiento';
  if (tipo === 'canina') return 'Quiero este servicio';
  return 'Quiero esto';
}

function iniciales(nombre: string): string {
  return nombre
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('');
}

function Cargando() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-ivory">
      <p className="font-serif text-[20px] text-ink">Abriendo el escaparate…</p>
    </div>
  );
}

function NoExiste() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-ivory px-6 text-center">
      <Wordmark />
      <h1 className="mt-5 font-serif text-[28px] text-ink">Este escaparate no está disponible</h1>
      <p className="mt-2 max-w-[42ch] text-[13px] leading-relaxed text-muted">
        Puede que el negocio todavía no lo haya publicado o que el enlace esté incompleto.
      </p>
      <Link to="/" className="mt-5 text-[12px] font-semibold text-ink underline underline-offset-4">
        Volver al inicio
      </Link>
    </div>
  );
}

export default function Escaparate() {
  const { slug } = useParams();
  const [params] = useSearchParams();
  const [data, setData] = useState<EscaparatePublico | null>(null);
  const [cargando, setCargando] = useState(true);
  const [huecos, setHuecos] = useState<{ dia: Date; hora: string }[]>([]);
  const [copiado, setCopiado] = useState(false);

  const ref = params.get('ref');
  const desde = params.get('desde');

  useEffect(() => {
    let vivo = true;
    setCargando(true);
    cargarEscaparate(slug ?? '')
      .then((e) => {
        if (vivo) setData(e);
      })
      .catch(() => undefined)
      .finally(() => {
        if (vivo) setCargando(false);
      });
    return () => {
      vivo = false;
    };
  }, [slug]);

  useEffect(() => {
    if (!data) return;
    const v = vocabulario(data.tipo);
    const titulo = `${data.nombre} · ${v.etiqueta}${data.ciudad ? ` en ${data.ciudad}` : ''}`;
    document.title = titulo;
    meta('description', data.descripcion || `${data.nombre}, ${v.etiqueta.toLowerCase()} en ${data.ciudad || 'Alicante'}.`);
    meta('og:title', titulo, true);
    meta('og:description', data.descripcion || `${v.etiqueta} en ${data.ciudad || 'Alicante'}.`, true);
    meta('og:type', 'business.business', true);
    meta('og:url', window.location.href, true);
    if (data.portada_url) {
      const img = data.portada_url.startsWith('http')
        ? data.portada_url
        : `${window.location.origin}${data.portada_url}`;
      meta('og:image', img, true);
    }

    let canonical = document.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
    if (!canonical) {
      canonical = document.createElement('link');
      canonical.rel = 'canonical';
      document.head.appendChild(canonical);
    }
    canonical.href = `${window.location.origin}/local/${data.slug}`;

    const jsonld = document.createElement('script');
    jsonld.type = 'application/ld+json';
    jsonld.id = 'escaparate-jsonld';
    jsonld.textContent = JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'LocalBusiness',
      name: data.nombre,
      description: data.descripcion,
      image: data.portada_url
        ? data.portada_url.startsWith('http')
          ? data.portada_url
          : `${window.location.origin}${data.portada_url}`
        : undefined,
      url: `${window.location.origin}/local/${data.slug}`,
      telephone: data.telefono || undefined,
      address: data.direccion
        ? {
            '@type': 'PostalAddress',
            streetAddress: data.direccion,
            addressLocality: data.ciudad || 'Alicante',
            addressCountry: 'ES',
          }
        : undefined,
      openingHoursSpecification: data.horarios.map((h) => ({
        '@type': 'OpeningHoursSpecification',
        dayOfWeek: DIAS[h.dia],
        opens: h.abre,
        closes: h.cierra,
      })),
    });
    document.head.appendChild(jsonld);

    const sesion = sesionEscaparate();
    void registrarEvento({
      tipo: 'visita',
      slug: data.slug,
      origen: params.get('origen') === 'qr' ? 'qr' : 'directo',
      sesion,
    });
    if (ref) {
      void registrarEvento({
        tipo: 'clic',
        slug: data.slug,
        origen: 'publicidad',
        anunciante: ref,
        sesion,
      });
    }

    return () => {
      document.getElementById('escaparate-jsonld')?.remove();
    };
  }, [data, params, ref]);

  useEffect(() => {
    if (!data) return;
    let vivo = true;
    (async () => {
      const lista: { dia: Date; hora: string }[] = [];
      for (let i = 0; i < 8 && lista.length < 3; i++) {
        const d = new Date();
        d.setHours(0, 0, 0, 0);
        d.setDate(d.getDate() + i);
        try {
          const libres = await huecosPublicos(data.slug, d, 30, data.zona);
          for (const h of libres) {
            if (lista.length >= 3) break;
            lista.push({ dia: d, hora: h });
          }
        } catch {
          /* sin huecos: no se inventa nada */
        }
      }
      if (vivo) setHuecos(lista);
    })();
    return () => {
      vivo = false;
    };
  }, [data]);

  const v = vocabulario(data?.tipo);
  const color = data?.color || '#3E4A35';
  const sobreColor = contraste(color);
  const accion = accionDe(data?.tipo ?? 'barberia');

  const reserva = (origen: 'directo' | 'galeria', servicio?: string, barbero?: string) => {
    if (!data) return '#';
    const q = new URLSearchParams();
    if (servicio) q.set('servicio', servicio);
    if (barbero) q.set('barbero', barbero);
    q.set('escaparate', '1');
    q.set('origen', origen);
    if (ref) q.set('ref', ref);
    if (desde) q.set('desde', desde);
    return `/cita/${data.slug}?${q.toString()}`;
  };

  const wa = useMemo(() => {
    if (!data?.whatsapp_activo || !data.whatsapp_numero) return null;
    const numero = data.whatsapp_numero.length === 9 ? `34${data.whatsapp_numero}` : data.whatsapp_numero;
    return `https://wa.me/${numero}?text=${encodeURIComponent(`Hola ${data.nombre}, os escribo desde vuestro escaparate.`)}`;
  }, [data]);

  if (cargando) return <Cargando />;
  if (!data) return <NoExiste />;

  const mapa = data.direccion
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
        `${data.direccion}, ${data.ciudad || 'Alicante'}`,
      )}`
    : null;

  const compartir = async () => {
    const url = `${window.location.origin}/local/${data.slug}`;
    try {
      if (navigator.share) await navigator.share({ title: data.nombre, url });
      else {
        await navigator.clipboard.writeText(url);
        setCopiado(true);
        setTimeout(() => setCopiado(false), 1800);
      }
    } catch {
      /* el usuario ha cerrado el diálogo */
    }
  };

  return (
    <div className="min-h-dvh bg-ivory pb-20 text-ink md:pb-0" style={{ ['--local' as string]: color }}>
      <header className="mx-auto flex max-w-5xl items-center justify-between px-5 py-4">
        <div className="flex min-w-0 items-center gap-2.5">
          {data.logo_url ? (
            <img src={data.logo_url} alt={data.nombre} className="size-9 object-contain" />
          ) : (
            <span
              className="flex size-9 items-center justify-center rounded-full font-serif text-[15px]"
              style={{ backgroundColor: color, color: sobreColor }}
            >
              {iniciales(data.nombre)}
            </span>
          )}
          <span className="truncate font-serif text-[17px] leading-none">{data.nombre}</span>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => void compartir()}
            className="inline-flex size-8 items-center justify-center border border-line text-ink-soft hover:text-ink"
            aria-label="Compartir"
          >
            <Share2 size={13} />
          </button>
          <Link
            to={reserva('directo')}
            className="inline-flex h-8 items-center px-3 text-[11px] font-bold uppercase tracking-[0.12em]"
            style={{ backgroundColor: color, color: sobreColor }}
          >
            Reservar
          </Link>
        </div>
      </header>

      <main>
        <section className="mx-auto grid max-w-5xl gap-8 px-5 pb-10 pt-4 md:grid-cols-[1.05fr_0.95fr] md:items-end md:gap-12 md:pt-10">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-muted">
              {v.etiqueta}
              {data.ciudad ? ` · ${data.ciudad}` : ''}
            </p>
            <h1 className="mt-3 font-serif text-[42px] leading-[0.94] tracking-[-0.02em] md:text-[62px]">
              {data.nombre}
            </h1>
            <p className="mt-5 max-w-[48ch] text-[14px] leading-relaxed text-ink-soft md:text-[15px]">
              {data.descripcion ||
                `${v.etiqueta} en ${data.ciudad || 'Alicante'}. Consulta servicios, trabajos y disponibilidad.`}
            </p>
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <Link
                to={reserva('directo')}
                className="inline-flex h-11 items-center gap-1.5 px-5 text-[12px] font-bold uppercase tracking-[0.12em]"
                style={{ backgroundColor: color, color: sobreColor }}
              >
                Pedir cita <ArrowUpRight size={14} />
              </Link>
              {wa && (
                <a
                  href={wa}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-11 items-center gap-1.5 border border-line px-5 text-[12px] font-semibold text-ink"
                >
                  WhatsApp
                </a>
              )}
            </div>
            {data.direccion && (
              <a
                href={mapa ?? undefined}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-5 inline-flex items-start gap-1.5 text-[12px] leading-snug text-muted hover:text-ink"
              >
                <MapPin size={13} className="mt-0.5 shrink-0" />
                {data.direccion}
              </a>
            )}
          </div>

          <div className="relative">
            {data.portada_url ? (
              <img
                src={data.portada_url}
                alt={`Trabajo de ${data.nombre}`}
                className="aspect-[4/5] w-full object-cover md:aspect-[3/4]"
                fetchPriority="high"
              />
            ) : (
              <div
                className="flex aspect-[4/5] w-full items-center justify-center md:aspect-[3/4]"
                style={{ backgroundColor: color }}
              >
                <span className="font-serif text-[54px]" style={{ color: sobreColor }}>
                  {iniciales(data.nombre)}
                </span>
              </div>
            )}
          </div>
        </section>

        <section className="border-y border-line bg-paper">
          <div className="mx-auto max-w-5xl px-5 py-9">
            <div className="flex items-baseline justify-between gap-4">
              <h2 className="font-serif text-[27px]">{v.servicios}</h2>
              <Link to={reserva('directo')} className="text-[11px] font-semibold text-muted underline underline-offset-4">
                Ver disponibilidad
              </Link>
            </div>
            <div className="mt-3 divide-y divide-line-soft border-t border-line-soft">
              {data.servicios.map((s) => (
                <div key={s.id} className="flex items-center gap-3 py-3.5">
                  <div className="min-w-0 flex-1">
                    <p className="text-[14px] font-medium">{s.nombre}</p>
                    <p className="mt-0.5 flex items-center gap-1 text-[11px] text-muted">
                      <Clock3 size={10} /> {fmtDuracion(s.minutos)}
                    </p>
                  </div>
                  <span className="num text-[14px] font-semibold">{fmtEuros(s.precio)}</span>
                  <Link
                    to={reserva('directo', s.id)}
                    className="inline-flex h-8 items-center border border-line px-2.5 text-[10px] font-semibold uppercase tracking-[0.08em] hover:border-ink sm:px-3 sm:text-[10.5px]"
                  >
                    Reservar
                  </Link>
                </div>
              ))}
              {data.servicios.length === 0 && (
                <p className="py-4 text-[13px] text-muted">Este negocio todavía no ha publicado sus servicios.</p>
              )}
            </div>
          </div>
        </section>

        {huecos.length > 0 && (
          <section className="mx-auto max-w-5xl px-5 py-9">
            <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-muted">Esta semana</p>
            <h2 className="mt-1 font-serif text-[27px]">Próximos huecos</h2>
            <div className="mt-4 flex flex-wrap gap-2">
              {huecos.map((h, i) => (
                <Link
                  key={`${h.dia.toISOString()}-${h.hora}-${i}`}
                  to={reserva('directo')}
                  className="inline-flex items-baseline gap-2 border border-line bg-paper px-3 py-2 text-[12px] hover:border-ink"
                >
                  <span className="font-medium">
                    {new Intl.DateTimeFormat('es-ES', { weekday: 'short', day: 'numeric' }).format(h.dia)}
                  </span>
                  <span className="num text-muted">{h.hora}</span>
                </Link>
              ))}
            </div>
            <p className="mt-2 text-[10.5px] text-faint">Disponibilidad real de la agenda; puede cambiar mientras reservas.</p>
          </section>
        )}

        {data.promos.length > 0 && (
          <section className="border-y border-line bg-[#f1eee5]">
            <div className="mx-auto max-w-5xl px-5 py-9">
              <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-muted">Ahora en {data.nombre}</p>
              <div className="mt-4 grid gap-4 md:grid-cols-2">
                {data.promos.map((p) => (
                  <article key={p.id} className="flex gap-4 border border-line bg-paper p-3">
                    {p.imagen_url && (
                      <img src={p.imagen_url} alt="" className="size-20 shrink-0 object-cover" loading="lazy" />
                    )}
                    <div className="min-w-0">
                      <h3 className="font-serif text-[19px] leading-tight">{p.titulo}</h3>
                      {p.texto && <p className="mt-1 text-[12.5px] leading-relaxed text-ink-soft">{p.texto}</p>}
                      {p.hasta && (
                        <p className="mt-1.5 text-[10px] uppercase tracking-[0.12em] text-faint">
                          Hasta el {new Date(`${p.hasta}T12:00:00`).toLocaleDateString('es-ES', { day: 'numeric', month: 'long' })}
                        </p>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            </div>
          </section>
        )}

        {data.fotos.length > 0 && (
          <section className="mx-auto max-w-5xl px-5 py-10">
            <div className="flex items-baseline justify-between gap-4">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-muted">Trabajos</p>
                <h2 className="mt-1 font-serif text-[29px]">Lo que hacemos</h2>
              </div>
            </div>
            <div className="mt-5 grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-5">
              {data.fotos.map((f) => (
                <article key={f.id} className="group">
                  <div className="overflow-hidden bg-paper-2">
                    <img
                      src={f.url}
                      alt={f.titulo || 'Trabajo del establecimiento'}
                      className="aspect-[4/5] w-full object-cover transition-transform duration-500 group-hover:scale-[1.02]"
                      loading="lazy"
                    />
                  </div>
                  <div className="mt-2.5">
                    {f.titulo && <h3 className="text-[13px] font-medium leading-snug">{f.titulo}</h3>}
                    <p className="mt-0.5 text-[10.5px] text-muted">
                      {[f.servicio, f.barbero, f.precio != null ? fmtEuros(f.precio) : null]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                    {f.descripcion && <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-ink-soft">{f.descripcion}</p>}
                    {f.servicio_id && (
                      <Link
                        to={reserva('galeria', f.servicio_id, f.barbero_id ?? undefined)}
                        className="mt-2 inline-flex items-center gap-1 text-[10.5px] font-semibold underline decoration-line underline-offset-4 hover:decoration-ink"
                      >
                        {accion} <ArrowUpRight size={11} />
                      </Link>
                    )}
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}

        <section className="border-t border-line bg-paper">
          <div className="mx-auto grid max-w-5xl gap-8 px-5 py-9 md:grid-cols-2">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-muted">Equipo</p>
              <h2 className="mt-1 font-serif text-[25px]">Quién te atiende</h2>
              <div className="mt-4 space-y-3">
                {data.profesionales.map((p) => (
                  <div key={p.id} className="flex items-center gap-3">
                    <span
                      className="flex size-9 items-center justify-center rounded-full border text-[11px] font-bold"
                      style={{ borderColor: color, color }}
                    >
                      {iniciales(p.nombre)}
                    </span>
                    <div>
                      <p className="text-[13px] font-medium">{p.nombre}</p>
                      <p className="text-[10.5px] uppercase tracking-[0.1em] text-muted">
                        {p.rol === 'dueno' ? 'Al frente del negocio' : v.etiqueta}
                      </p>
                    </div>
                  </div>
                ))}
                {data.profesionales.length === 0 && (
                  <p className="text-[12.5px] text-muted">El equipo se presenta en la primera visita.</p>
                )}
              </div>
            </div>

            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-muted">Horario</p>
              <h2 className="mt-1 font-serif text-[25px]">Cuándo abrimos</h2>
              <dl className="mt-4 divide-y divide-line-soft border-t border-line-soft">
                {DIAS.map((nombre, dia) => {
                  const h = data.horarios.find((x) => x.dia === dia);
                  return (
                    <div key={dia} className="flex items-baseline justify-between py-2 text-[12.5px]">
                      <dt className={h ? 'text-ink' : 'text-faint'}>{nombre}</dt>
                      <dd className={h ? 'num text-ink-soft' : 'text-faint'}>
                        {h ? `${h.abre}–${h.cierra}${h.descanso_desde ? ` · ${h.descanso_desde}–${h.descanso_hasta}` : ''}` : 'Cerrado'}
                      </dd>
                    </div>
                  );
                })}
              </dl>
            </div>
          </div>
        </section>

        <section className="mx-auto grid max-w-5xl gap-8 px-5 py-10 md:grid-cols-2">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-muted">Dónde</p>
            <h2 className="mt-1 font-serif text-[25px]">Ven a vernos</h2>
            <p className="mt-3 text-[13.5px] leading-relaxed text-ink-soft">
              {data.direccion || data.domicilio_legal || 'La dirección está disponible al reservar.'}
              {data.ciudad && !data.direccion.toLowerCase().includes(data.ciudad.toLowerCase())
                ? `, ${data.ciudad}`
                : ''}
            </p>
            <div className="mt-4 flex flex-wrap gap-3">
              {mapa && (
                <a
                  href={mapa}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-9 items-center gap-1.5 border border-line px-3 text-[11px] font-semibold hover:border-ink"
                >
                  <MapPin size={12} /> Cómo llegar
                </a>
              )}
              {data.telefono && (
                <a
                  href={`tel:${data.telefono.replace(/\s/g, '')}`}
                  className="inline-flex h-9 items-center gap-1.5 border border-line px-3 text-[11px] font-semibold hover:border-ink"
                >
                  <Phone size={12} /> Llamar
                </a>
              )}
              {wa && (
                <a
                  href={wa}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-9 items-center gap-1.5 border border-line px-3 text-[11px] font-semibold hover:border-ink"
                >
                  WhatsApp
                </a>
              )}
            </div>
            {data.agente_activo && (
              <p className="mt-3 text-[11px] leading-relaxed text-faint">
                El asistente de WhatsApp de {data.nombre} está activo: puede responder dudas y ayudar a reservar.
              </p>
            )}
          </div>
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-muted">Comparte</p>
            <h2 className="mt-1 font-serif text-[25px]">Este es su escaparate</h2>
            <p className="mt-3 text-[13px] leading-relaxed text-ink-soft">
              Puedes compartirlo por WhatsApp, guardarlo o enseñarlo desde el móvil.
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <button
                onClick={() => void compartir()}
                className="inline-flex h-9 items-center gap-1.5 border border-line px-3 text-[11px] font-semibold hover:border-ink"
              >
                <Share2 size={12} /> {copiado ? 'Enlace copiado' : 'Compartir enlace'}
              </button>
              {data.instagram && (
                <a href={data.instagram} target="_blank" rel="noopener noreferrer" className="inline-flex h-9 items-center border border-line px-3 text-[11px] font-semibold hover:border-ink">
                  Instagram
                </a>
              )}
              {data.facebook && (
                <a href={data.facebook} target="_blank" rel="noopener noreferrer" className="inline-flex h-9 items-center border border-line px-3 text-[11px] font-semibold hover:border-ink">
                  Facebook
                </a>
              )}
              {data.google_resena_url && (
                <a href={data.google_resena_url} target="_blank" rel="noopener noreferrer" className="inline-flex h-9 items-center border border-line px-3 text-[11px] font-semibold hover:border-ink">
                  Google
                </a>
              )}
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-5xl flex-col gap-3 px-5 py-6 text-[11px] text-muted md:flex-row md:items-center md:justify-between">
          <p>
            © {new Date().getFullYear()} {data.nombre}
            {data.ciudad ? ` · ${data.ciudad}` : ''}
          </p>
          <div className="flex flex-wrap items-center gap-4">
            <Link to={`/local/${data.slug}/legal`} className="hover:text-ink">Aviso legal</Link>
            <Link to={`/local/${data.slug}/privacidad`} className="hover:text-ink">Privacidad</Link>
            <Link to={`/local/${data.slug}/reservas`} className="hover:text-ink">Reservas</Link>
            <span className="inline-flex items-center gap-1.5 text-faint">
              con <Wordmark className="h-[14px]" />
            </span>
          </div>
        </div>
      </footer>

      <div className="fixed inset-x-0 bottom-0 z-20 flex gap-2 border-t border-line bg-ivory/95 px-4 py-3 backdrop-blur md:hidden">
        <Link
          to={reserva('directo')}
          className="inline-flex h-11 flex-1 items-center justify-center text-[12px] font-bold uppercase tracking-[0.12em]"
          style={{ backgroundColor: color, color: sobreColor }}
        >
          Pedir cita
        </Link>
        {wa && (
          <a
            href={wa}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-11 items-center justify-center border border-line px-4 text-[12px] font-semibold"
          >
            WhatsApp
          </a>
        )}
      </div>

      {desde && (
        <div className="mx-auto max-w-5xl px-5 pb-6">
          <Link to={`/c/${desde}`} className="inline-flex items-center gap-1.5 text-[11px] text-muted hover:text-ink">
            <ArrowLeft size={12} /> Volver a mi tarjeta
          </Link>
        </div>
      )}
    </div>
  );
}
