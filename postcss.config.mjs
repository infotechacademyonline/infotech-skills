/**
 * postcss.config.mjs
 * PostCSS is the pipeline that transforms our CSS during the build.
 * Tailwind 4 ships as a single PostCSS plugin — it scans our source files,
 * finds the utility classes we actually used, and emits only those.
 * Read by: Next.js when compiling any imported .css file.
 */
const config = {
  plugins: ['@tailwindcss/postcss'],
};

export default config;
