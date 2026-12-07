/*
 * The LASTMILE symbol: a supply route (an "L") that runs from a source node, through a network hop,
 * and ends in a capsule. The route and the capsule's first half are one continuous mint shape, so
 * the mark reads as medicine reaching the last facility without a gap. Built from a few bold
 * shapes so it stays legible at 16 px.
 *
 * One geometry, four colourways:
 *   tile   forest rounded square (app icon, favicon)
 *   dark   for forest or other dark backgrounds
 *   light  for ivory or white backgrounds
 *   mono   single colour (currentColor)
 */

export const BRAND = {
  forest: "#092D2B",
  forestDeep: "#041A19",
  mint: "#64E6B4",
  mintInk: "#1F9D74",
  ivory: "#F7F8F2",
  slate: "#475569",
} as const;

export type MarkVariant = "tile" | "dark" | "light" | "mono";

const COLOURS: Record<MarkVariant, { route: string; node: string; capA: string; capB: string }> = {
  tile: { route: BRAND.mint, node: BRAND.ivory, capA: BRAND.mint, capB: BRAND.ivory },
  dark: { route: BRAND.mint, node: BRAND.ivory, capA: BRAND.mint, capB: BRAND.ivory },
  light: { route: BRAND.forest, node: BRAND.forest, capA: BRAND.mintInk, capB: BRAND.forest },
  mono: { route: "currentColor", node: "currentColor", capA: "currentColor", capB: "currentColor" },
};

export function BrandMark({
  variant = "tile",
  size = 32,
  title,
  className,
}: {
  variant?: MarkVariant;
  size?: number;
  /** Accessible name. Omit when the mark is decorative next to the visible product name. */
  title?: string;
  className?: string;
}) {
  const c = COLOURS[variant];
  const mono = variant === "mono";
  return (
    <svg
      viewBox="0 0 64 64"
      width={size}
      height={size}
      className={className}
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
      xmlns="http://www.w3.org/2000/svg"
    >
      {title ? <title>{title}</title> : null}
      {variant === "tile" ? <rect width="64" height="64" rx="15" fill={BRAND.forest} /> : null}
      {/* Route: source down to the hop, then along to the capsule. */}
      <path
        d="M17 13V47h18"
        fill="none"
        stroke={c.route}
        strokeWidth="8.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Source and network hop. */}
      <circle cx="17" cy="13" r="7" fill={c.node} />
      <circle cx="17" cy="47" r="6.5" fill={c.node} />
      {/* Capsule: first half continues the route, second half completes the dose. */}
      <path d="M43 38h2.5v18H43a9 9 0 0 1 0-18Z" fill={c.capA} />
      <path
        d="M47.5 38h1.5a9 9 0 0 1 0 18h-1.5Z"
        fill={mono ? "none" : c.capB}
        stroke={mono ? "currentColor" : "none"}
        strokeWidth={mono ? 2.5 : 0}
      />
    </svg>
  );
}

/** Symbol plus the LASTMILE name set in Manrope. Text stays live text, never an image. */
export function Wordmark({
  tone = "dark",
  size = 28,
  className,
}: {
  /** "dark" for dark backgrounds, "light" for light ones. */
  tone?: "dark" | "light";
  size?: number;
  className?: string;
}) {
  return (
    <span className={`inline-flex items-center gap-2 ${className ?? ""}`}>
      <BrandMark variant={tone === "dark" ? "tile" : "light"} size={size} />
      <span
        className={`font-display font-extrabold tracking-wide ${tone === "dark" ? "text-white" : "text-forest-900"}`}
        style={{ fontSize: size * 0.72, lineHeight: 1 }}
      >
        LAST<span className={tone === "dark" ? "text-mint-500" : "text-mint-700"}>MILE</span>
      </span>
    </span>
  );
}
