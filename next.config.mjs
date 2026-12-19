import { getSecurityHeaders } from "./src/lib/securityHeaders.mjs";
import { fileURLToPath } from "node:url";

/** @type {import('next').NextConfig} */
const nextConfig = {
  output: "standalone",
  // Keep release worktrees self-contained when a parent directory has a lockfile.
  outputFileTracingRoot: fileURLToPath(new URL(".", import.meta.url)),
  poweredByHeader: false,
  images: {
    unoptimized: true,
  },
  async redirects() {
    return [
      // Next serves public files by exact name. Cloudflare also serves the
      // directory index directly at /app/ through its static asset binding.
      {
        source: "/app",
        destination: "/app/index.html",
        permanent: false,
      },
      {
        source: "/encyclopedia/octopus",
        destination: "/encyclopedia/day-octopus",
        permanent: true,
      },
    ];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: getSecurityHeaders(),
      },
    ];
  },
};

export default nextConfig;
import('@opennextjs/cloudflare').then(m => m.initOpenNextCloudflareForDev());
