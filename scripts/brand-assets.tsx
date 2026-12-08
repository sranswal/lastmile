/*
 * Regenerates LASTMILE's brand files from the BrandMark component, so every asset uses one
 * geometry. Writes:
 *   public/brand/*.svg        symbol and horizontal logo variants (SVG; logos embed Manrope, OFL-1.1)
 *   src/app/icon.svg          browser icon (Next.js file convention)
 *   src/app/favicon.ico       16, 32, and 48 px
 *   src/app/apple-icon.png    180 px
 *   public/icons/icon-192.png, icon-512.png, icon-maskable-512.png
 *   src/app/opengraph-image.png, twitter-image.png   1200 x 630
 *   docs/assets/readme-banner.png 1280 x 480, docs/assets/social-preview.png 1280 x 640
 * Run with: pnpm brand:assets (needs the Playwright Chromium used by the browser tests).
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { chromium } from "@playwright/test";
import { renderToStaticMarkup } from "react-dom/server";
import { BRAND, BrandMark, type MarkVariant } from "../src/components/brand/brand-mark";
import { HeroNetwork } from "../src/components/landing/hero-network";

const font = (pkg: string, file: string) =>
  readFileSync(`node_modules/@fontsource-variable/${pkg}/files/${file}`).toString("base64");
const MANROPE = font("manrope", "manrope-latin-wght-normal.woff2");
const INTER = font("inter", "inter-latin-wght-normal.woff2");
const FACES = `@font-face{font-family:Manrope;src:url(data:font/woff2;base64,${MANROPE}) format("woff2");font-weight:200 800}
@font-face{font-family:Inter;src:url(data:font/woff2;base64,${INTER}) format("woff2");font-weight:100 900}`;
const MANROPE_FACE = `@font-face{font-family:Manrope;src:url(data:font/woff2;base64,${MANROPE}) format("woff2");font-weight:200 800}`;

const mark = (variant: MarkVariant, size = 64) =>
  renderToStaticMarkup(<BrandMark variant={variant} size={size} />);

mkdirSync("public/brand", { recursive: true });
mkdirSync("public/icons", { recursive: true });

// Symbols: plain SVG, no fonts.
for (const v of ["tile", "dark", "light", "mono"] as const) {
  const name = v === "tile" ? "lastmile-symbol" : `lastmile-symbol-${v}`;
  writeFileSync(`public/brand/${name}.svg`, mark(v).replace(/ width="64" height="64"/, ""));
}
writeFileSync("src/app/icon.svg", mark("tile").replace(/ width="64" height="64"/, ""));

// Horizontal logos: symbol, name, and descriptor. The embedded Manrope keeps the type exact.
function horizontal(tone: "light" | "dark" | "mono") {
  const ink = tone === "dark" ? BRAND.ivory : tone === "mono" ? "currentColor" : BRAND.forest;
  const accent = tone === "dark" ? BRAND.mint : tone === "mono" ? "currentColor" : BRAND.mintInk;
  const sub = tone === "dark" ? "#D9EBE7" : tone === "mono" ? "currentColor" : BRAND.slate;
  // One x/y pair on the nested symbol: a repeated attribute makes the whole file invalid XML,
  // and browsers (and GitHub) then refuse to render it.
  const symbol = mark(tone === "dark" ? "tile" : tone === "mono" ? "mono" : "light")
    .replace(/ width="64" height="64"/, "")
    .replace("<svg", '<svg x="0" y="4" width="64" height="64"');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 72" role="img" aria-label="LASTMILE, Predictive Medicine Security Network">
<title>LASTMILE</title><style>${MANROPE_FACE}</style>
${symbol}
<text x="80" y="42" font-family="Manrope" font-weight="800" font-size="36" letter-spacing="1.5" fill="${ink}">LAST<tspan fill="${accent}">MILE</tspan></text>
<text x="81" y="62" font-family="Manrope" font-weight="600" font-size="12.5" letter-spacing="0.3" fill="${sub}">Predictive Medicine Security Network</text>
</svg>`;
}
writeFileSync("public/brand/lastmile-logo.svg", horizontal("light"));
writeFileSync("public/brand/lastmile-logo-dark.svg", horizontal("dark"));
writeFileSync("public/brand/lastmile-logo-mono.svg", horizontal("mono"));

// Raster files, rendered by Chromium with the real fonts.
const ogHtml = `<!doctype html><html><head><style>${FACES}
*{margin:0;box-sizing:border-box}
body{width:1200px;height:630px;background:${BRAND.forest};font-family:Inter;color:${BRAND.ivory};position:relative;overflow:hidden}
.motif{position:absolute;right:-40px;top:0;width:620px;height:630px}
.copy{position:absolute;left:84px;top:60px;width:640px}
.name{font-family:Manrope;font-weight:800;font-size:92px;letter-spacing:4px;line-height:1;margin-top:28px}
.name b{color:${BRAND.mint};font-weight:800}
.tag{font-family:Manrope;font-weight:700;font-size:44px;color:${BRAND.mint};margin-top:22px}
.desc{font-size:26px;color:#D9EBE7;margin-top:14px}
.does{font-size:21px;color:#A9C6C0;margin-top:28px;line-height:1.5}
.url{position:absolute;left:84px;bottom:40px;font-size:20px;color:#A9C6C0;letter-spacing:.5px}
</style></head><body>
<svg class="motif" viewBox="0 0 620 630" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
 <g fill="none" stroke="#0F423F" stroke-width="6" stroke-linecap="round" stroke-linejoin="round">
  <path d="M120 70V300h180"/><path d="M300 300V520h170"/><path d="M300 300h210V140"/><path d="M120 300v230"/>
 </g>
 <path d="M300 300V520h120" fill="none" stroke="${BRAND.mint}" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>
 <g fill="#175A56"><circle cx="120" cy="70" r="14"/><circle cx="120" cy="300" r="12"/><circle cx="510" cy="140" r="12"/><circle cx="120" cy="530" r="12"/></g>
 <g fill="${BRAND.ivory}"><circle cx="300" cy="300" r="16"/><circle cx="300" cy="520" r="11"/></g>
 <path d="M452 496h10v48h-10a24 24 0 0 1 0-48Z" fill="${BRAND.mint}"/><path d="M468 496h8a24 24 0 0 1 0 48h-8Z" fill="${BRAND.ivory}"/>
</svg>
<div class="copy">${mark("tile", 104)}
<div class="name">LAST<b>MILE</b></div>
<div class="tag">Medicine without gaps.</div>
<div class="desc">Predictive Medicine Security Network</div>
<div class="does">Forecast stockouts, redistribute stock between facilities,<br>rescue expiring medicine, and plan procurement.</div></div>
<div class="url">lastmile-health.vercel.app</div>
</body></html>`;

// README banner (1280 x 480) and GitHub social preview (1280 x 640). Both sit on a solid forest
// field, so they read the same on GitHub's light and dark themes. The network is the landing hero.
const hero = renderToStaticMarkup(<HeroNetwork />);
const wideHtml = (height: number, social: boolean) => `<!doctype html><html><head><style>${FACES}
*{margin:0;box-sizing:border-box}
body{width:1280px;height:${height}px;background:${BRAND.forest};font-family:Inter;color:${BRAND.ivory};position:relative;overflow:hidden}
.lm-moving{display:none}
.net{position:absolute;right:30px;top:50%;transform:translateY(-50%);width:${social ? 620 : 600}px}
.copy{position:absolute;left:80px;top:50%;transform:translateY(-50%);width:560px}
.brand{display:flex;align-items:center;gap:18px}
.name{font-family:Manrope;font-weight:800;font-size:${social ? 76 : 68}px;letter-spacing:3px;line-height:1}
.name b{color:${BRAND.mint};font-weight:800}
.tag{font-family:Manrope;font-weight:700;font-size:${social ? 40 : 36}px;color:${BRAND.mint};margin-top:${social ? 34 : 28}px}
.desc{font-size:22px;color:#D9EBE7;margin-top:10px;letter-spacing:.3px}
.does{font-size:20px;color:#A9C6C0;margin-top:26px;line-height:1.5}
.url{position:absolute;left:80px;bottom:40px;font-size:18px;color:#A9C6C0;letter-spacing:.5px}
</style></head><body>
<div class="net">${hero}</div>
<div class="copy"><div class="brand">${mark("tile", social ? 92 : 84)}<div class="name">LAST<b>MILE</b></div></div>
<div class="tag">Medicine without gaps.</div>
<div class="desc">Predictive Medicine Security Network</div>
${social ? `<div class="does">Predictive medicine supply intelligence for preventing stockouts, reducing expiry waste, and coordinating healthcare distribution.</div>` : ""}</div>
${social ? `<div class="url">lastmile-health.vercel.app</div>` : ""}
</body></html>`;

const iconHtml = (size: number, pad = 0) =>
  `<!doctype html><html><head><style>*{margin:0}body{width:${size}px;height:${size}px;background:${pad ? BRAND.forest : "transparent"};display:grid;place-items:center}</style></head><body>${mark("tile", size - pad * 2)}</body></html>`;

const browser = await chromium.launch();
async function shot(html: string, width: number, height: number, path: string, transparent = true) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  await page.setContent(html, { waitUntil: "load" });
  await page.evaluate(() => document.fonts.ready);
  const png = await page.screenshot({ omitBackground: transparent, type: "png" });
  await page.close();
  if (path) writeFileSync(path, png);
  return png;
}
mkdirSync("docs/assets", { recursive: true });
await shot(wideHtml(480, false), 1280, 480, "docs/assets/readme-banner.png", false);
await shot(wideHtml(640, true), 1280, 640, "docs/assets/social-preview.png", false);
await shot(ogHtml, 1200, 630, "src/app/opengraph-image.png", false);
writeFileSync("src/app/twitter-image.png", readFileSync("src/app/opengraph-image.png"));
await shot(iconHtml(180), 180, 180, "src/app/apple-icon.png");
await shot(iconHtml(192), 192, 192, "public/icons/icon-192.png");
await shot(iconHtml(512), 512, 512, "public/icons/icon-512.png");
// Maskable: the mark inside the platform's safe zone on a full forest background.
await shot(iconHtml(512, 64), 512, 512, "public/icons/icon-maskable-512.png", false);

// favicon.ico holding 16, 32, and 48 px PNGs (the ICO container accepts PNG images directly).
const sizes = [16, 32, 48];
const images: Buffer[] = [];
for (const s of sizes) images.push(await shot(iconHtml(s), s, s, ""));
const header = Buffer.alloc(6 + 16 * sizes.length);
header.writeUInt16LE(0, 0);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(sizes.length, 4);
let offset = header.length;
sizes.forEach((s, i) => {
  const e = 6 + i * 16;
  header.writeUInt8(s, e);
  header.writeUInt8(s, e + 1);
  header.writeUInt16LE(1, e + 4);
  header.writeUInt16LE(32, e + 6);
  header.writeUInt32LE(images[i]!.length, e + 8);
  header.writeUInt32LE(offset, e + 12);
  offset += images[i]!.length;
});
writeFileSync("src/app/favicon.ico", Buffer.concat([header, ...images]));
await browser.close();
console.log("Brand assets written.");
