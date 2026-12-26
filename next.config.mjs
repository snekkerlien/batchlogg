import { readFileSync } from "node:fs";

const { version } = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8"));

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,

  // Bug reports say which version they come from.
  env: {
    NEXT_PUBLIC_APP_VERSION: version,
    NEXT_PUBLIC_APP_COMMIT: (process.env.VERCEL_GIT_COMMIT_SHA ?? "").slice(0, 8),
  },

  // Runs instrumentation.ts, which saves server errors for bug reports.
  experimental: { instrumentationHook: true },

  // Only for `next dev`: keep built pages for an hour, so they open at once the next time. The
  // standard is one minute and five pages, and building one again takes seconds.
  onDemandEntries: {
    maxInactiveAge: 60 * 60 * 1000,
    pagesBufferLength: 50,
  },

  async redirects() {
    return [
      {
        source: "/brewery/:path*",
        destination: "/business/:path*",
        permanent: true,
      },
    ];
  },

  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          // Other sites can't show Batchlogg in a frame and trick people into clicking.
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          // Share links hold their key in the address, so other sites only get to see the domain.
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
      {
        // Give a picture a new file name when it changes; browsers keep the old one for a month.
        source: "/:picture(.+\\.(?:webp|png|svg))",
        headers: [{ key: "Cache-Control", value: "public, max-age=2592000, stale-while-revalidate=86400" }],
      },
    ];
  },
};

export default nextConfig;
