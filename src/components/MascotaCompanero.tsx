import { useId } from 'react';
import type { TipoNegocio } from '../lib/types';
import { cn } from './ui';

/**
 * La cara del Compañero, según el oficio del local.
 *
 * No son fotos ni iconos genéricos: cada oficio tiene su herramienta con
 * ojos. Se dibuja en SVG, así que no descarga nada y se ve igual en el
 * móvil, en el ordenador y en el panel de administración.
 *
 * El dibujo es decorativo: el nombre del Compañero siempre va al lado.
 */
export function MascotaCompanero({
  tipo = 'otro',
  size = 32,
  className,
}: {
  tipo?: TipoNegocio | null;
  size?: number;
  className?: string;
}) {
  const raw = useId();
  const uid = raw.replace(/[^a-zA-Z0-9_-]/g, '');
  const fondoId = `mascota-fondo-${uid}`;
  const luzId = `mascota-luz-${uid}`;
  const recorteId = `mascota-recorte-${uid}`;
  const [claro, oscuro] = PALETAS[tipo ?? 'otro'] ?? PALETAS.otro;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 96 96"
      aria-hidden="true"
      focusable="false"
      className={cn('shrink-0', className)}
      style={{ display: 'block' }}
    >
      <defs>
        <linearGradient id={fondoId} x1="0" y1="0" x2="0.8" y2="1">
          <stop offset="0" stopColor={claro} />
          <stop offset="1" stopColor={oscuro} />
        </linearGradient>
        <radialGradient id={luzId} cx="26%" cy="14%" r="90%">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.28" />
          <stop offset="0.7" stopColor="#ffffff" stopOpacity="0" />
        </radialGradient>
        <clipPath id={recorteId}>
          <circle cx="48" cy="48" r="48" />
        </clipPath>
      </defs>

      <g clipPath={`url(#${recorteId})`}>
        <rect width="96" height="96" fill={`url(#${fondoId})`} />
        <rect width="96" height="96" fill={`url(#${luzId})`} />
        <circle cx="79" cy="15" r="20" fill="#ffffff" opacity="0.07" />
        <circle cx="12" cy="87" r="26" fill="#000000" opacity="0.06" />
        <Dibujo tipo={tipo ?? 'otro'} />
      </g>
    </svg>
  );
}

/** Paletas apagadas, en la misma familia cromática que JULEX. */
const PALETAS: Record<TipoNegocio, [string, string]> = {
  barberia: ['#7c8a76', '#3f4b38'],
  peluqueria: ['#c08a6f', '#7c4734'],
  unas: ['#b98a9a', '#6e4554'],
  tatuaje: ['#6f7378', '#2d3034'],
  estetica: ['#9aab99', '#4f5f57'],
  depilacion: ['#c4a87c', '#8a6a46'],
  canina: ['#b08a67', '#6f5038'],
  spa: ['#8f9c93', '#4f5f57'],
  auto: ['#8a8f98', '#4f555d'],
  taller: ['#8b857a', '#4a4a46'],
  otro: ['#a9a18e', '#655d4f'],
};

const TINTA = '#FBF7EF';
const OJO = '#1F211B';

function Dibujo({ tipo }: { tipo: TipoNegocio }) {
  switch (tipo) {
    case 'peluqueria':
      return <Tijeras />;
    case 'unas':
      return <Esmalte />;
    case 'tatuaje':
      return <MaquinaTatuaje />;
    case 'estetica':
      return <Crema />;
    case 'depilacion':
      return <Cera />;
    case 'canina':
      return <Perro />;
    case 'spa':
      return <Loto />;
    case 'auto':
      return <Coche />;
    case 'taller':
      return <Engranaje />;
    case 'otro':
      return <Destello />;
    case 'barberia':
    default:
      return <Maquinilla />;
  }
}

function Ojos({ y = 51, x1 = 42, x2 = 54 }: { y?: number; x1?: number; x2?: number }) {
  return (
    <g>
      <ellipse cx={x1} cy={y} rx="2.5" ry="2.9" fill={OJO} />
      <ellipse cx={x2} cy={y} rx="2.5" ry="2.9" fill={OJO} />
      <circle cx={x1 + 0.8} cy={y - 0.9} r="0.8" fill={TINTA} opacity="0.85" />
      <circle cx={x2 + 0.8} cy={y - 0.9} r="0.8" fill={TINTA} opacity="0.85" />
    </g>
  );
}

/** Barbería: maquinilla. */
function Maquinilla() {
  return (
    <g>
      <rect x="34" y="37" width="28" height="34" rx="8" fill={TINTA} />
      <rect x="37" y="30" width="22" height="8" rx="2" fill={TINTA} />
      <path d="M38 30v-4M42 30v-4M46 30v-4M50 30v-4M54 30v-4M58 30v-4" stroke={TINTA} strokeWidth="2.4" strokeLinecap="round" />
      <path d="M62 44h4v10h-4" fill="none" stroke={TINTA} strokeWidth="3" strokeLinejoin="round" />
      <path d="M48 71c0 6-4 8-8 11" fill="none" stroke={TINTA} strokeWidth="3" strokeLinecap="round" />
      <Ojos y={53} />
    </g>
  );
}

/** Peluquería: tijeras. */
function Tijeras() {
  return (
    <g>
      <g fill="none" stroke={TINTA} strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M54 31 39 58" />
        <path d="M42 31 57 58" />
        <circle cx="35" cy="65" r="7" />
        <circle cx="61" cy="65" r="7" />
        <path d="M48 47v7" />
      </g>
      <Ojos y={43} x1={43} x2={53} />
    </g>
  );
}

/** Uñas: esmalte. */
function Esmalte() {
  return (
    <g>
      <rect x="36" y="43" width="24" height="29" rx="7" fill={TINTA} />
      <rect x="42" y="27" width="12" height="17" rx="3" fill={TINTA} />
      <path d="M42 28h12" stroke={OJO} strokeOpacity="0.18" strokeWidth="2" />
      <path d="M41 51c2-2 4-2 6 0" fill="none" stroke={OJO} strokeOpacity="0.22" strokeWidth="1.6" strokeLinecap="round" />
      <Ojos y={59} />
    </g>
  );
}

/** Tatuaje: máquina. */
function MaquinaTatuaje() {
  return (
    <g>
      <rect x="38" y="26" width="20" height="34" rx="6" fill={TINTA} />
      <circle cx="48" cy="34" r="4" fill="none" stroke={OJO} strokeWidth="2" />
      <rect x="41" y="58" width="14" height="14" rx="4" fill={TINTA} />
      <path d="M48 72v10" stroke={TINTA} strokeWidth="3" strokeLinecap="round" />
      <path d="M58 38h5v8h-5" fill="none" stroke={TINTA} strokeWidth="2.6" strokeLinejoin="round" />
      <Ojos y={51} />
    </g>
  );
}

/** Estética: tarro de crema. */
function Crema() {
  return (
    <g>
      <rect x="30" y="39" width="36" height="11" rx="4" fill={TINTA} />
      <rect x="34" y="49" width="28" height="23" rx="6" fill={TINTA} />
      <path d="M39 39v-4h18v4" fill="none" stroke={TINTA} strokeWidth="3" strokeLinejoin="round" />
      <path d="M58 30l1.2 3 3 1.2-3 1.2-1.2 3-1.2-3-3-1.2 3-1.2z" fill={TINTA} />
      <Ojos y={60} />
    </g>
  );
}

/** Depilación: cera de roll-on. */
function Cera() {
  return (
    <g>
      <rect x="44" y="20" width="8" height="18" rx="3" fill={TINTA} />
      <rect x="35" y="36" width="26" height="34" rx="9" fill={TINTA} />
      <rect x="38" y="70" width="20" height="8" rx="4" fill={TINTA} />
      <path d="M40 79h16" stroke={OJO} strokeOpacity="0.2" strokeWidth="2" strokeLinecap="round" />
      <Ojos y={51} />
    </g>
  );
}

/** Peluquería canina: perro. */
function Perro() {
  return (
    <g>
      <path d="M31 39c-7-5-12 1-10 9 1 5 4 9 8 11" fill={TINTA} />
      <path d="M65 39c7-5 12 1 10 9-1 5-4 9-8 11" fill={TINTA} />
      <ellipse cx="48" cy="50" rx="18" ry="17" fill={TINTA} />
      <ellipse cx="48" cy="60" rx="10" ry="7" fill={OJO} opacity="0.12" />
      <ellipse cx="48" cy="57" rx="4" ry="3" fill={OJO} />
      <path d="M48 60v4M44 64c2 2 6 2 8 0" fill="none" stroke={OJO} strokeWidth="1.8" strokeLinecap="round" />
      <Ojos y={46} x1={41} x2={55} />
    </g>
  );
}

/** Spa: flor de loto. */
function Loto() {
  return (
    <g>
      <g fill="none" stroke={TINTA} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
        <path d="M48 27c-8 7-12 14-12 20 0 7 5 12 12 12s12-5 12-12c0-6-4-13-12-20z" />
        <path d="M48 59c-10-2-19 1-23 7 8 4 17 4 23 0 6 4 15 4 23 0-4-6-13-9-23-7z" />
        <path d="M26 47c3 8 9 13 17 14" />
        <path d="M70 47c-3 8-9 13-17 14" />
      </g>
      <Ojos y={45} x1={43} x2={53} />
    </g>
  );
}

/** Lavado de auto: coche. */
function Coche() {
  return (
    <g>
      <path d="M27 51c1-6 5-11 12-11h18c7 0 11 5 12 11l3 10H24z" fill={TINTA} />
      <path d="M36 41l3-7h18l3 7" fill="none" stroke={TINTA} strokeWidth="3" strokeLinejoin="round" />
      <circle cx="34" cy="65" r="6" fill={TINTA} />
      <circle cx="62" cy="65" r="6" fill={TINTA} />
      <path d="M30 60h36" stroke={OJO} strokeOpacity="0.24" strokeWidth="3" strokeLinecap="round" />
      <Ojos y={53} x1={39} x2={57} />
    </g>
  );
}

/** Taller: engranaje. */
function Engranaje() {
  return (
    <g>
      <path
        d="M48 24v6M48 66v6M24 48h6M66 48h6M31 31l4 4M61 61l4 4M65 31l-4 4M35 61l-4 4"
        stroke={TINTA}
        strokeWidth="5"
        strokeLinecap="round"
      />
      <circle cx="48" cy="48" r="17" fill={TINTA} />
      <circle cx="48" cy="48" r="11" fill="none" stroke={OJO} strokeOpacity="0.16" strokeWidth="2" />
      <Ojos y={50} />
    </g>
  );
}

/** Otros oficios: destello. */
function Destello() {
  return (
    <g>
      <path
        d="M48 22c2 14 8 20 22 22-14 2-20 8-22 22-2-14-8-20-22-22 14-2 20-8 22-22z"
        fill={TINTA}
      />
      <Ojos y={48} x1={43} x2={53} />
    </g>
  );
}
