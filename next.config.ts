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
   * The renderer's two native dependencies are loaded by Node's own
   * require, not bundled. Turbopack cannot bundle a .node binary, and
   * pdf.js resolves its own files at runtime.
   */
  serverExternalPackages: ['@napi-rs/canvas', 'pdfjs-dist'],

  /*
   * Two files pdf.js needs that the tracer cannot see.
   *
   * Next works out what to ship by following imports. pdf.js does not
   * import either of these - it builds their paths at runtime, so static
   * analysis finds nothing and the standalone output ships pdf.mjs
   * alone. On a laptop nobody notices, because the full node_modules is
   * sitting there. In the container they are simply absent:
   *
   *   pdf.worker.mjs   - without it getDocument throws "Setting up fake
   *                      worker failed" and NOTHING renders.
   *   standard_fonts/  - without it pdf.js warns, substitutes a fallback
   *                      face and carries on, so pages render with the
   *                      wrong type. The quiet failure is the worse one.
   *
   * Found by building the image and rendering a real PDF inside it. A
   * green build says nothing about either file.
   */
  outputFileTracingIncludes: {
    '/api/admin/products/*/versions': [
      './node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs',
      './node_modules/pdfjs-dist/standard_fonts/**/*',
    ],
  },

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
        source: '/admin',
        destination: '/admin/dashboard',
        permanent: false,
      },
      {
        source: '/account/profile',
        destination: '/profile',
        permanent: false,
      },
      {
        source: '/account/settings',
        destination: '/profile/settings',
        permanent: false,
      },
      {
        source: '/account/library',
        destination: '/profile/library',
        permanent: false,
      },
      {
        source: '/account/orders',
        destination: '/profile/orders',
        permanent: false,
      },
      {
        source: '/account',
        destination: '/profile',
        permanent: false,
      },
      {
        source: '/account/:path*',
        destination: '/profile/:path*',
        permanent: false,
      },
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
