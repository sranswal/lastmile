import type { Metadata, Viewport } from "next";
import "@fontsource-variable/inter";
import "@fontsource-variable/manrope";
import "@fontsource/ibm-plex-mono/400.css";
import "./globals.css";

// The public production address; Vercel supplies its own production domain at build time.
const SITE_URL = process.env.VERCEL_PROJECT_PRODUCTION_URL
  ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
  : "https://lastmile-health.vercel.app";

const DESCRIPTION =
  "LASTMILE forecasts medicine stockouts at every facility, finds safe redistribution between facilities, rescues stock before it expires, and plans the procurement that remains, with every recommendation explained.";

// Icons (favicon.ico, icon.svg, apple-icon.png) and social images (opengraph-image.png,
// twitter-image.png) come from Next.js file conventions in this directory.
export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: "LASTMILE: Medicine without gaps", template: "%s | LASTMILE" },
  description: DESCRIPTION,
  applicationName: "LASTMILE",
  openGraph: {
    type: "website",
    siteName: "LASTMILE",
    title: "LASTMILE: Medicine without gaps",
    description: "Predictive Medicine Security Network. " + DESCRIPTION,
    url: "/",
    locale: "en_IN",
  },
  twitter: {
    card: "summary_large_image",
    title: "LASTMILE: Medicine without gaps",
    description: "Predictive Medicine Security Network.",
  },
  // Signed-in pages hold workspace records; only the public entry pages should be indexed.
  robots: { index: true, follow: false },
};

export const viewport: Viewport = {
  themeColor: "#092D2B",
  colorScheme: "light",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
