/**
 * next.config.ts
 * Build and runtime configuration for the Next.js app.
 * Read by: the Next.js CLI (dev, build, start) and the Docker image build.
 */
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  /*
   * A self-contained server bundle in .next/standalone - but only when we
   * are the ones building it.
   *
   * The Docker image needs it (blueprint section 19): the image then holds
   * only what the server needs, not the whole node_modules tree. Vercel
   * builds its own output format and does not want a standalone server
   * handed to it, so the key is left out entirely there.
   *
   * Spread rather than `output: undefined`, because tsconfig sets
   * exactOptionalPropertyTypes: with that on, "absent" and "present and
   * holding undefined" are different types, and only the first means
   * "use the default".
   */
  ...(process.env.VERCEL ? {} : { output: 'standalone' as const }),

  /*
   * Photographs come from Unsplash's CDN. Next refuses remote images
   * from hosts that are not listed here, by design: without the list,
   * anyone who can get a url into the page could make this server
   * resize arbitrary images on their behalf.
   */
  images: {
    remotePatterns: [
      { protocol: 'https', hostname: 'images.unsplash.com', pathname: '/**' },
    ],
  },

  // Fail the production build on type errors instead of shipping them.
  typescript: { ignoreBuildErrors: false },

  // Security headers get added in middleware.ts in a later step, where we can
  // generate a per-request CSP nonce. Static headers that never change go here.
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          // Stop browsers guessing a file's type (prevents some XSS tricks).
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          // Nobody may put our pages in an iframe (clickjacking defence).
          { key: 'X-Frame-Options', value: 'DENY' },
          // Don't leak our full URLs to other sites in the Referer header.
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        ],
      },
    ];
  },
};

export default nextConfig;
