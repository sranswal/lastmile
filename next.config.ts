import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // CSV imports are limited to 1 MB by the import service; allow a little headroom for form encoding.
  experimental: { serverActions: { bodySizeLimit: "2mb" } },
};

export default nextConfig;
