/*
 * LASTMILE illustrations: one minimal language (routes, nodes, capsules) in forest, mint, ivory,
 * and slate, matching the symbol. They are decorative and always sit next to text that carries
 * the meaning, so they are hidden from assistive technology.
 */
import { BRAND } from "./brand-mark";

const FOREST_MID = "#175A56";
const FOREST_LINE = "#0F423F";
const LINE = "#DDE1D6";

function Frame({
  children,
  width,
  height,
  className,
}: {
  children: React.ReactNode;
  width: number;
  height: number;
  className?: string;
}) {
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      aria-hidden
      focusable="false"
      className={className}
      xmlns="http://www.w3.org/2000/svg"
    >
      {children}
    </svg>
  );
}

const Capsule = ({
  x,
  y,
  s = 1,
  light = false,
}: {
  x: number;
  y: number;
  s?: number;
  light?: boolean;
}) => (
  <g transform={`translate(${x} ${y}) scale(${s})`}>
    <path d="M0 -8h3v16H0a8 8 0 0 1 0-16Z" fill={BRAND.mint} />
    <path d="M5 -8h1a8 8 0 0 1 0 16H5Z" fill={light ? BRAND.forest : BRAND.ivory} />
  </g>
);

/** A district network: facilities joined by routes, one route carrying medicine to the last facility. */
export function NetworkHero({ className }: { className?: string }) {
  return (
    <Frame width={360} height={150} className={className}>
      <g
        fill="none"
        stroke={FOREST_LINE}
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M40 30V90h90" />
        <path d="M130 90h90V40" />
        <path d="M130 90v40h90" />
        <path d="M220 40h90" />
      </g>
      <path
        d="M130 90h90v40h70"
        fill="none"
        stroke={BRAND.mint}
        strokeWidth="5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <g fill={FOREST_MID}>
        <circle cx="40" cy="30" r="8" />
        <circle cx="40" cy="90" r="6" />
        <circle cx="220" cy="40" r="7" />
        <circle cx="310" cy="40" r="6" />
      </g>
      <g fill={BRAND.ivory}>
        <circle cx="130" cy="90" r="10" />
        <circle cx="220" cy="130" r="6" />
      </g>
      <Capsule x={300} y={130} s={1.2} />
    </Frame>
  );
}

/** A forecast line falling towards zero, with the uncertainty band and the deadline marked. */
export function ForecastIllustration({ className }: { className?: string }) {
  return (
    <Frame width={200} height={110} className={className}>
      <path d="M10 95h180" stroke={LINE} strokeWidth="2" />
      <path
        d="M10 25 C60 30 100 50 150 95 L120 95 C90 60 55 40 10 38Z"
        fill={BRAND.mint}
        opacity=".25"
      />
      <path
        d="M10 30 C60 35 100 55 140 95"
        fill="none"
        stroke={BRAND.forest}
        strokeWidth="3"
        strokeLinecap="round"
      />
      <path d="M95 15v80" stroke={BRAND.slate} strokeWidth="2" strokeDasharray="4 4" />
      <circle cx="95" cy="15" r="5" fill={BRAND.mint} />
    </Frame>
  );
}

/** Stock moving from a facility with surplus to one about to run out. */
export function RedistributionIllustration({ className }: { className?: string }) {
  return (
    <Frame width={200} height={110} className={className}>
      <rect x="12" y="40" width="44" height="50" rx="6" fill={BRAND.forest} />
      <rect x="144" y="40" width="44" height="50" rx="6" fill={FOREST_MID} />
      <g fill={BRAND.mint}>
        <rect x="20" y="70" width="28" height="12" rx="2" />
        <rect x="20" y="54" width="28" height="12" rx="2" />
        <rect x="152" y="74" width="28" height="8" rx="2" opacity=".5" />
      </g>
      <path
        d="M62 58 C90 30 110 30 138 58"
        fill="none"
        stroke={BRAND.mint}
        strokeWidth="4"
        strokeLinecap="round"
      />
      <path
        d="M130 50l9 9-12 3"
        fill="none"
        stroke={BRAND.mint}
        strokeWidth="4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Capsule x={95} y={32} />
    </Frame>
  );
}

/** A batch with an expiry date, redirected before the date passes. */
export function RescueIllustration({ className }: { className?: string }) {
  return (
    <Frame width={200} height={110} className={className}>
      <rect x="20" y="22" width="70" height="66" rx="8" fill={BRAND.forest} />
      <rect x="20" y="22" width="70" height="16" rx="8" fill={FOREST_MID} />
      <g fill={BRAND.ivory}>
        <rect x="32" y="48" width="12" height="10" rx="2" />
        <rect x="49" y="48" width="12" height="10" rx="2" />
        <rect x="66" y="48" width="12" height="10" rx="2" opacity=".35" />
        <rect x="32" y="64" width="12" height="10" rx="2" />
      </g>
      <path d="M98 55h64" stroke={BRAND.mint} strokeWidth="4" strokeLinecap="round" />
      <path
        d="M154 46l10 9-10 9"
        fill="none"
        stroke={BRAND.mint}
        strokeWidth="4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Capsule x={172} y={55} />
    </Frame>
  );
}

/** An empty network being set up: the first facilities placed, the rest outlined. */
export function SetupIllustration({ className }: { className?: string }) {
  return (
    <Frame width={200} height={110} className={className}>
      <g fill="none" stroke={LINE} strokeWidth="3" strokeDasharray="6 6" strokeLinecap="round">
        <path d="M60 55h80" />
        <path d="M140 55V25" />
        <path d="M140 55v30" />
      </g>
      <path d="M30 55h30" stroke={BRAND.mint} strokeWidth="4" strokeLinecap="round" />
      <circle cx="30" cy="55" r="10" fill={BRAND.forest} />
      <circle cx="60" cy="55" r="8" fill={FOREST_MID} />
      <g fill="none" stroke={BRAND.slate} strokeWidth="2.5" strokeDasharray="3 3">
        <circle cx="140" cy="55" r="9" />
        <circle cx="140" cy="20" r="7" />
        <circle cx="140" cy="90" r="7" />
      </g>
      <path d="M176 44v22M165 55h22" stroke={BRAND.mint} strokeWidth="4" strokeLinecap="round" />
    </Frame>
  );
}

/** A question answered from the records: a speech bubble whose answer traces to data points. */
export function AskIllustration({ className }: { className?: string }) {
  return (
    <Frame width={200} height={110} className={className}>
      <path
        d="M20 20h110a10 10 0 0 1 10 10v40a10 10 0 0 1-10 10H60l-18 16v-16H20a10 10 0 0 1-10-10V30a10 10 0 0 1 10-10Z"
        fill={BRAND.forest}
      />
      <g fill={BRAND.ivory}>
        <rect x="26" y="36" width="80" height="6" rx="3" />
        <rect x="26" y="50" width="96" height="6" rx="3" opacity=".7" />
        <rect x="26" y="64" width="56" height="6" rx="3" opacity=".7" />
      </g>
      <g fill="none" stroke={BRAND.mint} strokeWidth="3" strokeLinecap="round">
        <path d="M140 45h20v-15h20" />
        <path d="M140 60h40" />
        <path d="M140 75h20v15h20" />
      </g>
      <g fill={BRAND.mint}>
        <circle cx="182" cy="30" r="5" />
        <circle cx="182" cy="60" r="5" />
        <circle cx="182" cy="90" r="5" />
      </g>
    </Frame>
  );
}
