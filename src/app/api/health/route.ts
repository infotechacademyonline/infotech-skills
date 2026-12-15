/**
 * route.ts (/api/health)
 * Reports whether this instance is fit to serve traffic.
 * Called by: the Lightsail container service's own health check, uptime
 * monitoring, and the smoke tests that run after every deploy.
 *
 * Importing `env` here also means a container with a broken environment
 * fails its health check instead of quietly serving errors.
 */

import { env } from '@/lib/env';
import { verifyMailer } from '@/lib/mailer';

// Never cached: a cached health check reports the past, which defeats it.
export const dynamic = 'force-dynamic';

/**
 * Probes that cost something, and so must be asked for.
 *
 * WHY MAIL IS OPT-IN. Lightsail calls this endpoint every few seconds and
 * kills the container when it stops answering. A mail probe opens a TCP
 * connection and waits on an SMTP greeting, so running it on every call
 * would put a third party's availability on the critical path of staying
 * alive - a mail outage would become a site outage, which is a far worse
 * failure than the one being diagnosed. `?probe=mail` keeps the hot path
 * exactly as cheap as it was.
 *
 * It is also why the mail result never touches `status` below.
 */
function wantsMailProbe(request: Request): boolean {
  const probe = new URL(request.url).searchParams.get('probe');

  return probe === 'mail' || probe === 'all';
}

export async function GET(request: Request): Promise<Response> {
  /*
   * ok | failed <code> | not-probed. The last is honest in a way that
   * the old 'not-implemented' was not: this endpoint used to report
   * `database: not-implemented` and `cache: not-implemented` and no mail
   * key at all, which is precisely how a completely dead mail path
   * survived a deploy, a green CI run and a four-point production check.
   * A check that checks nothing is worse than an absent one, because it
   * looks like coverage.
   */
  let mail = 'not-probed';

  if (wantsMailProbe(request)) {
    try {
      const result = await verifyMailer();
      mail = result.ok ? 'ok' : `failed ${result.reason}`;
    } catch {
      /*
       * verifyMailer promises never to throw, and this does not rely on
       * that promise being kept. A health check that can 500 is not a
       * health check: the caller cannot tell "the probe broke" from "the
       * whole instance is gone", and the second answer gets a working
       * container killed.
       *
       * No detail is taken from the error. An exception from a function
       * that is not supposed to produce one is exactly the case where
       * nobody has thought about what its message contains.
       */
      mail = 'failed probe-error';
    }
  }

  const body = {
    /*
     * Deliberately not affected by the mail probe. This word is what
     * decides whether the container keeps running, and a shop with
     * broken email should still take orders and serve downloads.
     */
    status: 'ok',
    environment: env.NODE_ENV,
    // Lets a deploy be identified in logs. Set from the git commit in CI.
    version: process.env.APP_VERSION ?? 'dev',
    checks: {
      env: 'ok',
      // TODO(abdulmatin, 2026-12-04): add db and cache probes in phase 1.
      database: 'not-implemented',
      cache: 'not-implemented',
      mail,
    },
    time: new Date().toISOString(),
  };

  return Response.json(body, {
    status: 200,
    headers: { 'Cache-Control': 'no-store' },
  });
}
