/**
 * Tres llaveros JULEX dibujados como pieza editorial, no como icono.
 * La etiqueta central lleva el nombre; las laterales dan profundidad.
 * Es decorativo: el texto de la tarjeta es el que se lee.
 */
export function LlaveroArte({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 220 190"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id="julex-cuero" x1="0" y1="0" x2="0.7" y2="1">
          <stop offset="0" stopColor="#556149" />
          <stop offset="1" stopColor="#2f3a28" />
        </linearGradient>
        <linearGradient id="julex-bronce" x1="0" y1="0" x2="0.8" y2="1">
          <stop offset="0" stopColor="#a88963" />
          <stop offset="1" stopColor="#6f5236" />
        </linearGradient>
        <linearGradient id="julex-marfil" x1="0" y1="0" x2="0.8" y2="1">
          <stop offset="0" stopColor="#f6f1e4" />
          <stop offset="1" stopColor="#d8cdb7" />
        </linearGradient>
        <filter id="julex-sombra" x="-30%" y="-20%" width="160%" height="160%">
          <feDropShadow dx="0" dy="6" stdDeviation="7" floodColor="#16170f" floodOpacity="0.18" />
        </filter>
      </defs>

      {/* Etiqueta izquierda, detrás */}
      <g transform="translate(24 48) rotate(-13 34 48)" opacity="0.96">
        <circle cx="34" cy="6" r="8" fill="none" stroke="#8a6a46" strokeWidth="2.2" />
        <rect x="4" y="14" width="60" height="78" rx="10" fill="url(#julex-bronce)" />
        <circle cx="34" cy="28" r="4.2" fill="#3f2f1f" opacity="0.7" />
        <text
          x="34"
          y="64"
          textAnchor="middle"
          fill="#f6f1e4"
          fontSize="9"
          letterSpacing="1.6"
          style={{ fontFamily: 'var(--font-serif)' }}
        >
          JULEX
        </text>
      </g>

      {/* Etiqueta derecha, detrás */}
      <g transform="translate(137 55) rotate(12 33 45)" opacity="0.96">
        <circle cx="33" cy="6" r="8" fill="none" stroke="#8a6a46" strokeWidth="2.2" />
        <rect x="3" y="14" width="60" height="74" rx="10" fill="url(#julex-marfil)" />
        <circle cx="33" cy="27" r="4" fill="#3e4a35" opacity="0.35" />
        <text
          x="33"
          y="61"
          textAnchor="middle"
          fill="#3e4a35"
          fontSize="8.5"
          letterSpacing="1.4"
          style={{ fontFamily: 'var(--font-serif)' }}
        >
          JULEX
        </text>
      </g>

      {/* Etiqueta central */}
      <g className="llavero-flota" filter="url(#julex-sombra)">
        <circle cx="110" cy="16" r="10" fill="none" stroke="#8a6a46" strokeWidth="3" />
        <path d="M110 26v14" stroke="#8a6a46" strokeWidth="3" strokeLinecap="round" />
        <rect x="72" y="38" width="76" height="112" rx="12" fill="url(#julex-cuero)" />
        <circle cx="110" cy="56" r="5" fill="#20261b" />
        <circle cx="110" cy="56" r="5" fill="none" stroke="#c9b894" strokeWidth="1" opacity="0.55" />
        <text
          x="110"
          y="92"
          textAnchor="middle"
          fill="#f4efe2"
          fontSize="13"
          letterSpacing="3"
          style={{ fontFamily: 'var(--font-serif)' }}
        >
          JULEX
        </text>
        <path d="M92 104h36" stroke="#c9b894" strokeWidth="0.8" opacity="0.55" />
        <text
          x="110"
          y="121"
          textAnchor="middle"
          fill="#c9b894"
          fontSize="6.5"
          letterSpacing="1.8"
        >
          LLAVERO NFC
        </text>
        <text
          x="110"
          y="137"
          textAnchor="middle"
          fill="#e7dfcc"
          fontSize="5.5"
          letterSpacing="1.2"
          opacity="0.8"
        >
          ENTRE COLEGAS
        </text>
      </g>
    </svg>
  );
}
