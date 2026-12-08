import { Building2, Hospital, House, HousePlus, Warehouse, type LucideIcon } from "lucide-react";
import { BRAND } from "@/components/brand/brand-mark";

/*
 * The landing hero: a schematic district network. Medicine moves from the district warehouse down
 * to facilities, and one lateral transfer carries surplus to a primary health centre that is about
 * to run out. Purely decorative (the text beside it carries the meaning), so it is hidden from
 * assistive technology. Moving capsules render only when the visitor allows motion; otherwise the
 * same capsules sit still on their routes.
 */

const LINE = "#1E5652";
const NODE = "#123F3C";

type Node = { id: string; x: number; y: number; r: number; Icon: LucideIcon; risk?: boolean };
const NODES: Node[] = [
  { id: "wh", x: 300, y: 64, r: 30, Icon: Warehouse },
  { id: "dh", x: 128, y: 178, r: 26, Icon: Hospital },
  { id: "sdh", x: 470, y: 178, r: 24, Icon: Building2 },
  { id: "chc1", x: 62, y: 330, r: 21, Icon: HousePlus },
  { id: "chc2", x: 236, y: 312, r: 21, Icon: HousePlus },
  { id: "phc1", x: 396, y: 344, r: 19, Icon: House, risk: true },
  { id: "phc2", x: 540, y: 318, r: 19, Icon: House },
];

const ROUTES = [
  "M300 64 L128 178",
  "M300 64 L470 178",
  "M128 178 L62 330",
  "M128 178 L236 312",
  "M470 178 L396 344",
  "M470 178 L540 318",
];
/** The lateral redistribution: surplus at a community health centre reaches the facility at risk. */
const TRANSFER = "M236 312 C290 372 340 372 396 344";

const TRAVELLERS = [
  { path: "M300 64 L128 178", dur: "5.5s", begin: "0s" },
  { path: "M300 64 L470 178 L540 318", dur: "7s", begin: "1.2s" },
  { path: TRANSFER, dur: "4.2s", begin: "0.6s", mint: true },
];

function Capsule({ mint = false }: { mint?: boolean }) {
  return (
    <g>
      <rect x="-11" y="-6" width="22" height="12" rx="6" fill={mint ? BRAND.mint : BRAND.ivory} />
      <rect x="0" y="-6" width="11" height="12" rx="6" fill={mint ? BRAND.ivory : BRAND.mint} />
      <rect x="0" y="-6" width="5" height="12" fill={mint ? BRAND.ivory : BRAND.mint} />
    </g>
  );
}

export function HeroNetwork({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 600 420"
      className={className}
      aria-hidden
      focusable="false"
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <radialGradient id="lm-glow" cx="50%" cy="45%" r="60%">
          <stop offset="0%" stopColor="#0F423F" />
          <stop offset="100%" stopColor="#092D2B" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="600" height="420" fill="url(#lm-glow)" />

      <g fill="none" stroke={LINE} strokeWidth="3" strokeLinecap="round">
        {ROUTES.map((d) => (
          <path key={d} d={d} />
        ))}
      </g>
      <path
        d={TRANSFER}
        pathLength={1}
        className="lm-draw"
        fill="none"
        stroke={BRAND.mint}
        strokeWidth="4"
        strokeLinecap="round"
        strokeDasharray="0.02 0.025"
      />

      {NODES.map(({ id, x, y, r, Icon, risk }) => (
        <g key={id}>
          {risk ? (
            <>
              <circle
                className="lm-pulse"
                cx={x}
                cy={y}
                r={r}
                fill="none"
                stroke="#F5B547"
                strokeWidth="3"
              />
              <circle cx={x} cy={y} r={r + 6} fill="none" stroke="#F5B547" strokeWidth="2" />
            </>
          ) : null}
          <circle cx={x} cy={y} r={r} fill={NODE} stroke="#2A6B66" strokeWidth="2" />
          <Icon
            x={x - r * 0.5}
            y={y - r * 0.5}
            width={r}
            height={r}
            color={risk ? "#F5B547" : BRAND.ivory}
            strokeWidth={2}
          />
        </g>
      ))}

      {/* Moving medicine (motion allowed). */}
      <g className="lm-moving">
        {TRAVELLERS.map((t) => (
          <g key={t.path}>
            <Capsule mint={t.mint} />
            <animateMotion
              dur={t.dur}
              begin={t.begin}
              repeatCount="indefinite"
              path={t.path}
              keyPoints="0;1"
              keyTimes="0;1"
              calcMode="linear"
            />
          </g>
        ))}
      </g>
      {/* The same medicine at rest (reduced motion). */}
      <g className="lm-static-when-moving">
        <g transform="translate(214 121)">
          <Capsule />
        </g>
        <g transform="translate(505 248)">
          <Capsule />
        </g>
        <g transform="translate(318 362)">
          <Capsule mint />
        </g>
      </g>
    </svg>
  );
}
