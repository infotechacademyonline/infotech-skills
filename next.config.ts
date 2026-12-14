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
  serverExternalPackages: ['@napi-rs/canvas', 'pdfjs-dist'],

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

  /*
   * /workbooks/:slug moved to /products/:slug when the shop stopped being a
   * workbook shop. The old path is already live and already linked to, so it
   * cannot simply disappear.
   *
   * permanent: true is a 308, not a 301. The difference matters: a 301 lets a
   * browser turn a POST into a GET on the way through, which silently changes
   * what the request meant. 308 keeps the method. Nothing POSTs to a product
   * page today, so this costs nothing and removes a trap for whoever adds a
   * form to one later.
   *
   * 308 is cached by browsers and search engines FOREVER. That is the point -
   * it moves the SEO across - but it also means this entry can never be
   * repointed for anyone who has already followed it once. Treat it as
   * permanent in the real sense and leave it here.
   */
  async redirects() {
    return [
      {
        source: '/workbooks/:slug',
        destination: '/products/:slug',
        permanent: true,
      },
      { source: '/workbooks', destination: '/shop', permanent: true },
    ];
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
