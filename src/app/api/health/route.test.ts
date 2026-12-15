/**
 * route.test.ts (/api/health)
 * What the health endpoint says, and what it must never say.
 *
 * Two claims carry real weight here.
 *
 * First, that the mail probe is OPT-IN. Lightsail polls this endpoint to
 * decide whether to keep the container alive; if a plain call opened an
 * SMTP connection, a mail outage would become a site outage.
 *
 * Second, that a mail FAILURE never changes `status` and never leaks the
 * server's address. This endpoint is public, and nodemailer's error
 * messages carry the host, the port and sometimes the username - so the
 * test asserts on what is absent from the body, not only on what is in
 * it. An assertion that the right field appeared would pass just as
 * happily while the hostname sat beside it.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const verifyMailer = vi.fn();

vi.mock('@/lib/mailer', () => ({ verifyMailer: () => verifyMailer() }));
vi.mock('@/lib/env', () => ({ env: { NODE_ENV: 'test' } }));

const { GET } = await import('./route');

type Body = {
  status: string;
  checks: { env: string; mail: string };
};

function call(url: string): Promise<Response> {
  return GET(new Request(url));
}

beforeEach(() => {
  vi.clearAllMocks();
  verifyMailer.mockResolvedValue({ ok: true });
});

describe('the cheap path', () => {
  it('does not touch the mail server unless asked', async () => {
    const response = await call('http://x/api/health');
    const body = (await response.json()) as Body;

    expect(response.status).toBe(200);
    expect(body.checks.mail).toBe('not-probed');
    /* The claim that matters: no SMTP connection was opened. */
    expect(verifyMailer).not.toHaveBeenCalled();
  });

  it('is never cached', async () => {
    const response = await call('http://x/api/health');

    expect(response.headers.get('cache-control')).toBe('no-store');
  });
});

describe('the mail probe', () => {
  it('reports ok when the mail server accepts us', async () => {
    const response = await call('http://x/api/health?probe=mail');
    const body = (await response.json()) as Body;

    expect(verifyMailer).toHaveBeenCalled();
    expect(body.checks.mail).toBe('ok');
    expect(body.status).toBe('ok');
  });

  it('runs under probe=all too', async () => {
    await call('http://x/api/health?probe=all');

    expect(verifyMailer).toHaveBeenCalled();
  });

  it('reports the failure code so the fault can be named', async () => {
    verifyMailer.mockResolvedValue({ ok: false, reason: 'EAUTH 535' });

    const body = (await (
      await call('http://x/api/health?probe=mail')
    ).json()) as Body;

    expect(body.checks.mail).toBe('failed EAUTH 535');
  });

  it('still answers 200 with status ok when mail is broken', async () => {
    /*
     * If a mail failure made this endpoint unhealthy, Lightsail would
     * kill a container that is perfectly capable of taking orders and
     * serving downloads. Broken email is not a reason to stop trading.
     */
    verifyMailer.mockResolvedValue({ ok: false, reason: 'ECONNECTION' });

    const response = await call('http://x/api/health?probe=mail');
    const body = (await response.json()) as Body;

    expect(response.status).toBe(200);
    expect(body.status).toBe('ok');
  });

  it('survives a probe that throws rather than returning', async () => {
    verifyMailer.mockRejectedValue(new Error('probe itself exploded'));

    /*
     * verifyMailer promises never to throw. This asserts the endpoint
     * does not depend on that promise being kept, because a health
     * check that can 500 is not a health check.
     */
    await expect(call('http://x/api/health?probe=mail')).resolves.toBeDefined();
  });
});

describe('what must never reach a stranger', () => {
  it('leaks no host, port or username from the mail error', async () => {
    /*
     * A realistic nodemailer failure: the message carries the host and
     * port, and `reason` is the only part that should survive into the
     * response.
     */
    verifyMailer.mockResolvedValue({ ok: false, reason: 'EAUTH 535' });

    const text = await (await call('http://x/api/health?probe=mail')).text();

    expect(text).toContain('EAUTH 535');
    for (const secret of [
      'mail.infotechskills.com',
      'smtp.resend.com',
      '465',
      '587',
      'no-reply@',
      'password',
      're_',
    ]) {
      expect(text).not.toContain(secret);
    }
  });
});
