/**
 * layout.tsx (root)
 * Wraps every page in the app. Renders the <html> and <body> tags, loads the
 * global stylesheet and the fonts, and sets the default page metadata.
 * Called by: Next.js, for every route.
 */
import type { Metadata, Viewport } from 'next';
import { Inter, JetBrains_Mono } from 'next/font/google';
import '@/styles/globals.css';

/*
 * next/font downloads the font at BUILD time and serves it from our own domain.
 * Two wins: no request to Google at runtime (privacy + speed), and `display:
 * swap` plus a size-adjusted fallback means no layout shift (blueprint CLS
 * budget: under 0.1).
 *
 * `variable` exposes the font as a CSS variable, which tokens.css reads as
 * --isk-font-sans. The token layer never hard-codes a font name.
 */
const inter = Inter({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-inter',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-jetbrains-mono',
});

export const metadata: Metadata = {
  title: {
    default: 'Infotech Skills — Hands-on IT workbooks',
    // "%s" is replaced by each page's own title.
    template: '%s · Infotech Skills',
  },
  description:
    'Hands-on IT workbooks that get you job-ready. Cybersecurity, cloud, data, AI and career labs from Infotech Academy.',
  applicationName: 'Infotech Skills',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  // Let people zoom. Blocking zoom is an accessibility failure.
  maximumScale: 5,
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${inter.variable} ${jetbrainsMono.variable}`}>
      <body>
        {/* Keyboard users land here first and can jump past the navigation. */}
        <a
          href="#main"
          className="sr-only-isk focus:bg-accent focus:text-fg-on-accent focus:not-sr-only focus:absolute focus:top-4 focus:left-4 focus:z-50 focus:rounded-md focus:px-4 focus:py-2"
        >
          Skip to content
        </a>
        {children}
      </body>
    </html>
  );
}
