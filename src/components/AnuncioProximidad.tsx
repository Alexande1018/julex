import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import {
  cargarAnuncio,
  registrarEvento,
  sesionEscaparate,
  type EscaparateAnuncio,
} from '../lib/escaparate';
import { vocabulario } from '../lib/vocabulario';

/** La única recomendación comercial del panel del cliente. */
export function AnuncioProximidad({ token, localSlug }: { token: string; localSlug: string }) {
  const [anuncio, setAnuncio] = useState<EscaparateAnuncio | null>(null);
  const [visto, setVisto] = useState(false);
  const registrado = useRef(false);

  useEffect(() => {
    let vivo = true;
    cargarAnuncio(token)
      .then((a) => {
        if (vivo) setAnuncio(a);
      })
      .catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, [token]);

  useEffect(() => {
    if (!anuncio || registrado.current) return;
    registrado.current = true;
    setVisto(true);
    void registrarEvento({
      tipo: 'impresion',
      slug: anuncio.slug,
      origen: 'publicidad',
      anunciante: localSlug,
      sesion: sesionEscaparate(),
    });
  }, [anuncio, localSlug]);

  if (!anuncio || !visto) return null;

  const v = vocabulario(anuncio.tipo);
  const distancia =
    anuncio.distancia_metros < 1000
      ? `${anuncio.distancia_metros} m`
      : `${(anuncio.distancia_metros / 1000).toFixed(1)} km`;
  const enlace = `/local/${anuncio.slug}?ref=${encodeURIComponent(localSlug)}&desde=${encodeURIComponent(token)}`;

  return (
    <section className="mt-7" aria-label="Publicidad de comercios cercanos">
      <p className="text-[9px] font-bold uppercase tracking-[0.2em] text-faint">
        Publicidad · Comercios cercanos
      </p>
      <Link
        to={enlace}
        className="mt-1.5 flex items-center gap-3 border border-line-soft bg-paper px-3 py-2.5 transition-colors hover:border-line"
      >
        {anuncio.portada_url ? (
          <img
            src={anuncio.portada_url}
            alt=""
            className="size-12 shrink-0 object-cover"
            loading="lazy"
          />
        ) : (
          <span className="flex size-12 shrink-0 items-center justify-center bg-paper-2 font-serif text-[15px] text-ink-soft">
            {anuncio.nombre.slice(0, 1)}
          </span>
        )}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[12.5px] font-semibold text-ink">{anuncio.nombre}</span>
          <span className="mt-0.5 block text-[10.5px] text-muted">
            {v.etiqueta} a {distancia} de tu negocio
          </span>
          {(anuncio.promo || anuncio.descripcion) && (
            <span className="mt-0.5 line-clamp-1 block text-[10.5px] text-ink-soft">
              {anuncio.promo ?? anuncio.descripcion}
            </span>
          )}
        </span>
        <ArrowUpRight size={14} className="shrink-0 text-faint" />
      </Link>
    </section>
  );
}
