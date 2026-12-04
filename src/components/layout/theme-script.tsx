/**
 * theme-script.tsx
 * Applies the saved theme before the browser paints anything.
 * Called by: the root layout, inside <head>.
 *
 * The problem it solves is the "flash of wrong theme": the server has no
 * way to know what the visitor picked, so it sends neutral markup, and a
 * visitor who chose dark sees a white page for one frame before React
 * hydrates. On a slow connection that frame is long enough to hurt.
 *
 * This runs synchronously in <head>, before any pixels are drawn, and
 * sets the one attribute tokens.css keys off. It is deliberately tiny -
 * every byte here blocks rendering - and it is wrapped in try/catch
 * because localStorage throws outright in some privacy modes, and a theme
 * preference is never worth a blank page.
 *
 * dangerouslySetInnerHTML is the only way to emit an inline script in
 * React. It is safe here for the one reason that makes it ever safe: the
 * string is a literal in this file, with nothing interpolated into it.
 */
const SCRIPT = `
try {
  var t = localStorage.getItem('isk-theme');
  if (t === 'light' || t === 'dark') {
    document.documentElement.setAttribute('data-theme', t);
  }
} catch (e) {}
`;

export function ThemeScript() {
  // biome-ignore lint/security/noDangerouslySetInnerHtml: constant string, no interpolation
  return <script dangerouslySetInnerHTML={{ __html: SCRIPT }} />;
}
