/**
 * layout.tsx (root)
 * Wraps every page in the app. Renders the <html> and <body> tags, loads the
 * global stylesheet and the fonts, and sets the default page metadata.
 * Called by: Next.js, for every route.
 */
import type { Metadata, Viewport } from 'next';
import { Inter, JetBrains_Mono, Manrope } from 'next/font/google';
import { ThemeScript } from '@/components/layout/theme-script';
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

/*
 * A separate face for headlines. Inter is an excellent interface font and
 * a slightly anonymous display one: at 80px its even, rational shapes read
 * as "default". Manrope is geometric with tighter apertures, so it holds a
 * large headline together while staying a close enough cousin to Inter
 * that the two never look like an accident.
 *
 * Two faces is the budget. A third is how sites start looking like a
 * ransom note, and each one costs a download.
 */
const manrope = Manrope({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-manrope',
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
    <html
      lang="en"
      className={`${inter.variable} ${jetbrainsMono.variable} ${manrope.variable}`}
    >
      <head>
        {/* Before first paint, so a visitor who chose dark never sees a
            frame of white. */}
        <ThemeScript />
      </head>
      {/*
        The skip link lives in the store layout beside the navigation it
        skips, not here. This layout does not render a #main for it to
        point at, and two skip links in one document is worse than one.
      */}
      <body>{children}</body>
    </html>
  );
}
