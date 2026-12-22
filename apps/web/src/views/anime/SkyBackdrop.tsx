/** Painted-style far background drawn behind the transparent 3D canvas: it never moves and costs
 * almost nothing (an SVG with a few CSS-animated clouds). */
export function SkyBackdrop() {
  return (
    <svg className="sky-backdrop" viewBox="0 0 1280 520" preserveAspectRatio="xMidYMin slice" aria-hidden>
      <defs>
        <linearGradient id="aw-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#4fa8f5" />
          <stop offset="0.55" stopColor="#8ec9ff" />
          <stop offset="1" stopColor="#d9f1ff" />
        </linearGradient>
        <linearGradient id="aw-sea" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#7cc4f0" />
          <stop offset="1" stopColor="#b9e4ff" />
        </linearGradient>
      </defs>
      <rect width="1280" height="520" fill="url(#aw-sky)" />
      <g className="sky-clouds slow" fill="#fff" opacity="0.95">
        <ellipse cx="190" cy="90" rx="95" ry="26" />
        <ellipse cx="255" cy="74" rx="62" ry="32" />
        <ellipse cx="140" cy="80" rx="52" ry="22" />
        <ellipse cx="930" cy="66" rx="115" ry="28" />
        <ellipse cx="1002" cy="50" rx="72" ry="32" />
        <ellipse cx="862" cy="60" rx="56" ry="22" />
      </g>
      <g className="sky-clouds fast" fill="#fff" opacity="0.75">
        <ellipse cx="600" cy="130" rx="74" ry="16" />
        <ellipse cx="1180" cy="150" rx="60" ry="14" />
        <ellipse cx="40" cy="160" rx="50" ry="12" />
      </g>
      <path
        d="M0,300 L120,240 L230,275 L360,210 L470,260 L560,220 L690,270 L820,190 L930,250 L1040,215 L1160,260 L1280,230 L1280,330 L0,330 Z"
        fill="#a9c8e8"
      />
      <path d="M760,220 L820,190 L880,220 L850,217 L820,198 L790,218 Z" fill="#ffffff" />
      <path
        d="M0,320 L90,285 L200,310 L320,275 L430,305 L540,280 L650,310 L770,270 L880,302 L1000,280 L1120,308 L1280,285 L1280,350 L0,350 Z"
        fill="#8fb4dc"
      />
      <rect x="0" y="332" width="1280" height="44" fill="url(#aw-sea)" />
      <g fill="#7fa0c6">
        <rect x="980" y="275" width="16" height="60" />
        <rect x="1000" y="260" width="14" height="75" />
        <rect x="1018" y="285" width="20" height="50" />
        <rect x="1040" y="245" width="12" height="90" />
        <rect x="1056" y="280" width="18" height="55" />
        <rect x="1078" y="265" width="14" height="70" />
        <rect x="1096" y="290" width="22" height="45" />
        <rect x="1122" y="270" width="12" height="65" />
      </g>
      <path d="M60,338 L60,306 M180,338 L180,306 M60,310 Q120,332 180,310" stroke="#fff" strokeWidth="3" fill="none" />
      <path d="M60,310 L0,332 M180,310 L260,332" stroke="#fff" strokeWidth="2.5" fill="none" />
    </svg>
  );
}
