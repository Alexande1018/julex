/**
 * Escaparate: la miniweb pública del local y la publicidad de proximidad.
 *
 * La página pública no necesita cuenta: habla con `escaparate_publico()` y
 * `escaparate_anuncio()`, dos funciones security definer que solo devuelven
 * datos de negocio publicados. En modo demo se construye con el almacén del
 * navegador para poder enseñar el diseño sin tocar producción.
 */
import { supabase, haySupabase } from './supabase';
import { store } from './store';
import { cargarLocal } from './publico';
import type { TipoNegocio } from './types';

export interface EscaparateServicio {
  id: string;
  nombre: string;
  precio: number;
  minutos: number;
}

export interface EscaparateProfesional {
  id: string;
  nombre: string;
  rol: string;
}

export interface EscaparateHorario {
  dia: number;
  abre: string;
  cierra: string;
  descanso_desde: string | null;
  descanso_hasta: string | null;
}

export interface EscaparateFoto {
  id: string;
  url: string;
  titulo: string;
  descripcion: string;
  servicio_id: string | null;
  servicio: string | null;
  barbero_id: string | null;
  barbero: string | null;
  precio: number | null;
  orden: number;
}

export interface EscaparatePromo {
  id: string;
  titulo: string;
  texto: string;
  imagen_url: string | null;
  desde: string | null;
  hasta: string | null;
}

export interface EscaparatePublico {
  id: string;
  nombre: string;
  slug: string;
  tipo: TipoNegocio;
  descripcion: string;
  logo_url: string | null;
  portada_url: string | null;
  color: string;
  direccion: string;
  domicilio_legal: string;
  ciudad: string;
  telefono: string;
  zona: string;
  instagram: string;
  facebook: string;
  tiktok: string;
  web: string;
  google_resena_url: string | null;
  whatsapp_activo: boolean;
  whatsapp_numero: string;
  agente_activo: boolean;
  servicios: EscaparateServicio[];
  profesionales: EscaparateProfesional[];
  horarios: EscaparateHorario[];
  fotos: EscaparateFoto[];
  promos: EscaparatePromo[];
}

export interface EscaparateAnuncio {
  id: string;
  nombre: string;
  slug: string;
  tipo: TipoNegocio;
  distancia_metros: number;
  descripcion: string;
  portada_url: string | null;
  promo: string | null;
}

export interface EscaparateStats {
  desde: string;
  visitas: number;
  impresiones: number;
  clics: number;
  reservas: number;
  reservas_confirmadas: number;
  reservas_atendidas: number;
  reservas_canceladas: number;
  reservas_publicidad: number;
  clientes_nuevos: number;
}

const DEMO_FOTOS: EscaparateFoto[] = [
  {
    id: 'demo-1',
    url: '/img/manos.webp',
    titulo: 'Corte y barba',
    descripcion: 'Un trabajo del día a día, sin filtros.',
    servicio_id: null,
    servicio: 'Corte',
    barbero_id: null,
    barbero: null,
    precio: 18,
    orden: 0,
  },
  {
    id: 'demo-2',
    url: '/img/oficios/barberia.webp',
    titulo: 'El local',
    descripcion: 'Luz natural, dos sillones y tiempo para cada cliente.',
    servicio_id: null,
    servicio: null,
    barbero_id: null,
    barbero: null,
    precio: null,
    orden: 1,
  },
  {
    id: 'demo-3',
    url: '/img/tienda.webp',
    titulo: 'Producto de casa',
    descripcion: 'Cera y aceite para llevarte el acabado a casa.',
    servicio_id: null,
    servicio: null,
    barbero_id: null,
    barbero: null,
    precio: null,
    orden: 2,
  },
];

export async function cargarEscaparate(slug: string): Promise<EscaparatePublico | null> {
  // En la demo, el anunciante de ejemplo también tiene escaparate para poder
  // recorrer el clic completo sin una segunda base de datos.
  if (!haySupabase && slug === DEMO_ANUNCIO.slug) {
    return {
      id: 'demo-black-ink',
      nombre: DEMO_ANUNCIO.nombre,
      slug: DEMO_ANUNCIO.slug,
      tipo: 'tatuaje',
      descripcion: 'Tatuaje fino, realismo y proyectos a medida. Cita previa para hablar del diseño.',
      logo_url: null,
      portada_url: '/img/oficios/tatuaje.webp',
      color: '#20211F',
      direccion: 'Calle de la Tinta 8, 28013 Madrid',
      domicilio_legal: 'Madrid',
      ciudad: 'Madrid',
      telefono: '600123123',
      zona: 'Europe/Madrid',
      instagram: '',
      facebook: '',
      tiktok: '',
      web: '',
      google_resena_url: null,
      whatsapp_activo: true,
      whatsapp_numero: '600123123',
      agente_activo: false,
      servicios: [
        { id: 'demo-t1', nombre: 'Sesión pequeña', precio: 60, minutos: 60 },
        { id: 'demo-t2', nombre: 'Sesión media', precio: 120, minutos: 120 },
      ],
      profesionales: [{ id: 'demo-p1', nombre: 'Black Ink', rol: 'dueno' }],
      horarios: [{ dia: 0, abre: '10:00', cierra: '14:00', descanso_desde: null, descanso_hasta: null }],
      fotos: [
        {
          id: 'demo-tf1',
          url: '/img/oficios/tatuaje.webp',
          titulo: 'Línea fina',
          descripcion: 'Un proyecto pequeño, bien resuelto.',
          servicio_id: 'demo-t1',
          servicio: 'Sesión pequeña',
          barbero_id: 'demo-p1',
          barbero: 'Black Ink',
          precio: 60,
          orden: 0,
        },
      ],
      promos: [{ id: 'demo-tp1', titulo: 'Primera sesión', texto: 'Diseño pequeño desde 60 €.', imagen_url: null, desde: null, hasta: null }],
    };
  }

  if (!haySupabase) {
    const local = await cargarLocal(slug);
    if (!local) return null;
    const db = store.read();
    const b = db.barberias.find((x) => x.slug === slug);
    if (!b) return null;
    return {
      id: local.id,
      nombre: local.nombre,
      slug: local.slug,
      tipo: local.tipo,
      descripcion:
        'Cortes clásicos, arreglo de barba y un rato de conversación. Sin prisas y sin ruido.',
      logo_url: local.logo,
      portada_url: '/img/oficios/barberia.webp',
      color: local.color,
      direccion: local.direccion,
      domicilio_legal: local.domicilioLegal,
      ciudad: 'Madrid',
      telefono: local.telefono,
      zona: local.zona,
      instagram: '',
      facebook: '',
      tiktok: '',
      web: '',
      google_resena_url: b.googleResenaUrl ?? null,
      whatsapp_activo: true,
      whatsapp_numero: local.telefono.replace(/\D/g, ''),
      agente_activo: false,
      servicios: local.servicios,
      profesionales: db.barberos
        .filter((p) => p.barberiaId === local.id)
        .map((p) => ({ id: p.id, nombre: p.nombre, rol: p.rol })),
      horarios: db.horarios
        .filter((h) => h.barberiaId === local.id)
        .map((h) => ({
          dia: h.dia,
          abre: h.abre,
          cierra: h.cierra,
          descanso_desde: h.descansoDesde ?? null,
          descanso_hasta: h.descansoHasta ?? null,
        })),
      fotos: DEMO_FOTOS.map((f) =>
        f.id === 'demo-1'
          ? {
              ...f,
              servicio_id: local.servicios[0]?.id ?? null,
              servicio: local.servicios[0]?.nombre ?? f.servicio,
              barbero_id: db.barberos.find((p) => p.barberiaId === local.id)?.id ?? null,
              barbero: db.barberos.find((p) => p.barberiaId === local.id)?.nombre ?? null,
            }
          : f,
      ),
      promos: [
        {
          id: 'demo-promo',
          titulo: 'Corte + barba',
          texto: 'Esta semana, 25 € en vez de 30 €. Hasta el domingo.',
          imagen_url: null,
          desde: null,
          hasta: null,
        },
      ],
    };
  }

  const { data, error } = await supabase!.rpc('escaparate_publico', { p_slug: slug });
  if (error) throw new Error(error.message);
  if (!data) return null;
  const r = data as Record<string, any>;
  return {
    id: String(r.id ?? ''),
    nombre: String(r.nombre ?? ''),
    slug: String(r.slug ?? ''),
    tipo: String(r.tipo ?? 'otro') as TipoNegocio,
    descripcion: String(r.descripcion ?? ''),
    logo_url: r.logo_url ? String(r.logo_url) : null,
    portada_url: r.portada_url ? String(r.portada_url) : null,
    color: String(r.color ?? '#3E4A35'),
    direccion: String(r.direccion ?? ''),
    domicilio_legal: String(r.domicilio_legal ?? ''),
    ciudad: String(r.ciudad ?? ''),
    telefono: String(r.telefono ?? ''),
    zona: String(r.zona ?? 'Europe/Madrid'),
    instagram: String(r.instagram ?? ''),
    facebook: String(r.facebook ?? ''),
    tiktok: String(r.tiktok ?? ''),
    web: String(r.web ?? ''),
    google_resena_url: r.google_resena_url ? String(r.google_resena_url) : null,
    whatsapp_activo: Boolean(r.whatsapp_activo),
    whatsapp_numero: String(r.whatsapp_numero ?? ''),
    agente_activo: Boolean(r.agente_activo),
    servicios: Array.isArray(r.servicios) ? r.servicios : [],
    profesionales: Array.isArray(r.profesionales) ? r.profesionales : [],
    horarios: Array.isArray(r.horarios) ? r.horarios : [],
    fotos: Array.isArray(r.fotos) ? r.fotos : [],
    promos: Array.isArray(r.promos) ? r.promos : [],
  };
}

const DEMO_ANUNCIO: EscaparateAnuncio = {
  id: 'demo-anuncio',
  nombre: 'Black Ink Tattoo',
  slug: 'black-ink',
  tipo: 'tatuaje',
  distancia_metros: 350,
  descripcion: 'Estudio de tatuajes a 350 metros de tu barbería.',
  portada_url: '/img/oficios/tatuaje.webp',
  promo: 'Primera sesión',
};

export async function cargarAnuncio(token: string): Promise<EscaparateAnuncio | null> {
  if (!haySupabase) return DEMO_ANUNCIO;
  const { data, error } = await supabase!.rpc('escaparate_anuncio', { p_token: token });
  if (error || !data) return null;
  const r = data as Record<string, any>;
  return {
    id: String(r.id ?? ''),
    nombre: String(r.nombre ?? ''),
    slug: String(r.slug ?? ''),
    tipo: String(r.tipo ?? 'otro') as TipoNegocio,
    distancia_metros: Number(r.distancia_metros ?? 0),
    descripcion: String(r.descripcion ?? ''),
    portada_url: r.portada_url ? String(r.portada_url) : null,
    promo: r.promo ? String(r.promo) : null,
  };
}

/** Una sesión anónima por pestaña: sirve para no contar dos veces la misma visita. */
export function sesionEscaparate(): string {
  try {
    const clave = 'julex.escaparate.sesion';
    const ya = sessionStorage.getItem(clave);
    if (ya) return ya;
    const nueva = Math.random().toString(36).slice(2) + Date.now().toString(36);
    sessionStorage.setItem(clave, nueva);
    return nueva;
  } catch {
    return '';
  }
}

let sesionServidor: string | null = null;

/** Pide el testigo al servidor; si falla, cae a la sesión local. */
async function sesionDeServidor(): Promise<string> {
  if (sesionServidor) return sesionServidor;
  try {
    const { data } = await supabase!.rpc('escaparate_sesion');
    sesionServidor = typeof data === 'string' && data ? data : sesionEscaparate();
  } catch {
    sesionServidor = sesionEscaparate();
  }
  return sesionServidor;
}

export async function registrarEvento(input: {
  tipo: 'visita' | 'impresion' | 'clic' | 'reserva';
  slug: string;
  origen?: 'directo' | 'publicidad' | 'galeria' | 'qr' | 'compartido';
  anunciante?: string | null;
  cita?: string | null;
  sesion?: string;
}): Promise<void> {
  if (!haySupabase) return;
  try {
    await supabase!.rpc('registrar_evento_escaparate', {
      p_tipo: input.tipo,
      p_slug: input.slug,
      p_origen: input.origen ?? 'directo',
      p_anunciante_slug: input.anunciante ?? null,
      p_cita: input.cita ?? null,
      p_sesion: input.sesion ?? (await sesionDeServidor()),
    });
  } catch {
    /* la medición nunca debe romper la página */
  }
}

export async function cargarEstadisticas(barberiaId: string): Promise<EscaparateStats | null> {
  if (!haySupabase) {
    return {
      desde: new Date().toISOString(),
      visitas: 0,
      impresiones: 0,
      clics: 0,
      reservas: 0,
      reservas_confirmadas: 0,
      reservas_atendidas: 0,
      reservas_canceladas: 0,
      reservas_publicidad: 0,
      clientes_nuevos: 0,
    };
  }
  const { data, error } = await supabase!.rpc('escaparate_estadisticas', {
    p_barberia: barberiaId,
  });
  if (error || !data) return null;
  return data as EscaparateStats;
}
