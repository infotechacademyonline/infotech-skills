/**
 * vitest.config.ts
 * Configuration for the unit and integration test runner.
 * Read by: `pnpm test` and `pnpm test:watch`.
 */

import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    // Mirror the "@/..." alias from tsconfig.json, so tests import modules
    // exactly the way the application does.
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  test: {
    // Let test files use describe/it/expect without importing them.
    globals: true,

    // Most of our logic is pure or talks to a database, not a browser.
    // Component tests will opt into a DOM environment per file later.
    environment: 'node',

    include: [
      'src/**/*.test.ts',
      'src/**/*.test.tsx',
      'tests/unit/**/*.test.ts',
    ],
    exclude: ['node_modules', '.next', 'tests/e2e'],

    coverage: {
      provider: 'v8',
      reporter: ['text', 'html', 'lcov'],
      // Only measure the code we intend to test. Measuring pages and
      // config files would produce a flattering number that means nothing.
      include: ['src/lib/**', 'src/features/**/server/**'],
      exclude: ['**/*.test.ts', '**/index.ts'],
      // Blueprint section 16 targets 90%+ on features/*/server and lib/.
      // Start lower than the goal and raise it as the real code arrives;
      // a threshold you cannot meet gets switched off, which helps nobody.
      thresholds: {
        lines: 80,
        functions: 80,
        branches: 80,
        statements: 80,
      },
    },
  },
});
