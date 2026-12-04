/**
 * route.ts (/api/health)
 * Reports whether this instance is fit to serve traffic.
 * Called by: the load balancer and ECS (blueprint section 19), Better Stack
 * uptime checks, and the smoke tests that run after every deploy.
 *
 * Importing `env` here also means a container with a broken environment
 * fails its health check instead of quietly serving errors.
 *
 * Phase 1 adds real database and cache probes once those clients exist.
 */
import { env } from '@/lib/env';

// Never cached: a cached health check reports the past, which defeats it.
export const dynamic = 'force-dynamic';

export function GET(): Response {
  const body = {
    status: 'ok',
    environment: env.NODE_ENV,
    // Lets a deploy be identified in logs. Set from the git commit in CI.
    version: process.env.APP_VERSION ?? 'dev',
    checks: {
      env: 'ok',
      // TODO(abdulmatin, 2026-12-04): add db and cache probes in phase 1.
      database: 'not-implemented',
      cache: 'not-implemented',
    },
    time: new Date().toISOString(),
  };

  return Response.json(body, {
    status: 200,
    headers: { 'Cache-Control': 'no-store' },
  });
}
