import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Browser tests build into their own directory so their emulator-configured build never replaces .next.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  poweredByHeader: false,
  // CSV imports are limited to 1 MB by the import service; allow a little headroom for form encoding.
  experimental: { serverActions: { bodySizeLimit: "2mb" } },
};

export default nextConfig;
