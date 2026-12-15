/**
 * mailer.test.ts
 * Tests for the SMTP transport's configuration.
 * Run by: `pnpm test` (node project).
 *
 * nodemailer is mocked. Nothing here is checking that nodemailer can send
 * an email — it can, and tests/e2e/auth.spec.ts proves the whole path
 * through a real SMTP server anyway. What is checked are the three choices
 * this file makes, each of which is invisible until it breaks something:
 *
 *   - credentials are OMITTED when there are none, rather than sent as
 *     undefined. Mailpit rejects an auth block it did not ask for, so
 *     getting this wrong breaks every email in development
 *   - implicit TLS on port 465, STARTTLS elsewhere
 *   - the From address comes from the environment, not the caller, so no
 *     part of the app can send mail claiming to be someone else
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const sendMail = vi.fn();
const verify = vi.fn();
/*
 * The config parameter is declared even though the body ignores it. Without
 * it, vi.fn infers a zero-argument function and `mock.calls[0][0]` is a type
 * error — TypeScript is right that a call with no parameters has no first
 * argument. Declaring it is also what makes the assertions below read as
 * `config.host` rather than a cast at every use.
 */
type TransportConfig = Record<string, unknown>;
const createTransport = vi.fn((_config: TransportConfig) => ({
  sendMail,
  verify,
}));

/** The configuration the transport was built with. */
function lastTransportConfig(): TransportConfig {
  const call = createTransport.mock.calls.at(-1);
  if (!call) throw new Error('createTransport was never called');
  return call[0];
}

vi.mock('nodemailer', () => ({ createTransport }));

/** Values the mocked env hands back. Reassigned per test. */
let envValues: Record<string, unknown>;

vi.mock('@/lib/env', () => ({
  get env() {
    return envValues;
  },
}));

const BASE_ENV = {
  SMTP_HOST: 'mail.example.test',
  SMTP_PORT: 1025,
  EMAIL_FROM: 'Infotech Skills <no-reply@infotechskills.test>',
  SMTP_USER: undefined,
  SMTP_PASSWORD: undefined,
};

/**
 * Load a fresh copy of the module.
 *
 * The transport is cached on globalThis so that hot reload does not leak
 * connection pools — which means a plain re-import would hand back the
 * transport built by the previous test, with that test's configuration.
 * Resetting the module registry and the cache key is what makes each case
 * independent.
 */
async function freshMailer(env: Record<string, unknown> = BASE_ENV) {
  envValues = env;
  vi.resetModules();
  (globalThis as { iskMailer?: unknown }).iskMailer = undefined;
  createTransport.mockClear();
  sendMail.mockReset();
  verify.mockReset();
  verify.mockResolvedValue(true);
  return import('./mailer');
}

beforeEach(() => {
  envValues = BASE_ENV;
});

describe('the transport', () => {
  it('is not built merely because the module was imported', async () => {
    /*
     * Importing a module must not open a socket. A route that imports a
     * type from here should not connect to a mail server.
     */
    await freshMailer();
    expect(createTransport).not.toHaveBeenCalled();
  });

  it('is built on the first send, from the environment', async () => {
    const { sendEmail } = await freshMailer();
    await sendEmail({ to: 'ada@example.test', subject: 'Hi', text: 'Hello' });

    expect(createTransport).toHaveBeenCalledTimes(1);
    const config = lastTransportConfig();
    expect(config.host).toBe('mail.example.test');
    expect(config.port).toBe(1025);
  });

  it('is built once and reused', async () => {
    const { sendEmail } = await freshMailer();
    await sendEmail({ to: 'a@example.test', subject: 'One', text: '1' });
    await sendEmail({ to: 'b@example.test', subject: 'Two', text: '2' });

    expect(createTransport).toHaveBeenCalledTimes(1);
    expect(sendMail).toHaveBeenCalledTimes(2);
  });

  it('omits the auth block entirely when there are no credentials', async () => {
    const { sendEmail } = await freshMailer();
    await sendEmail({ to: 'ada@example.test', subject: 'Hi', text: 'Hello' });

    const config = lastTransportConfig();

    /*
     * `not.toHaveProperty`, not `toBeUndefined`. The two are different
     * here: Mailpit refuses a connection that offers an auth block with
     * empty values, so a key present and holding undefined is a bug that
     * breaks every email in development.
     */
    expect(config).not.toHaveProperty('auth');
  });

  it('sends credentials when both are present', async () => {
    const { sendEmail } = await freshMailer({
      ...BASE_ENV,
      SMTP_USER: 'ses-user',
      SMTP_PASSWORD: 'ses-password',
    });
    await sendEmail({ to: 'ada@example.test', subject: 'Hi', text: 'Hello' });

    expect(lastTransportConfig().auth).toEqual({
      user: 'ses-user',
      pass: 'ses-password',
    });
  });

  it('omits them when only one is present', async () => {
    /*
     * A half-configured relay fails on the first message with an
     * authentication error. Omitting the block at least fails in a way
     * that names the real problem.
     */
    const { sendEmail } = await freshMailer({
      ...BASE_ENV,
      SMTP_USER: 'ses-user',
    });
    await sendEmail({ to: 'ada@example.test', subject: 'Hi', text: 'Hello' });

    expect(lastTransportConfig()).not.toHaveProperty('auth');
  });

  it('uses implicit TLS on 465 and not on other ports', async () => {
    const { sendEmail } = await freshMailer({ ...BASE_ENV, SMTP_PORT: 465 });
    await sendEmail({ to: 'ada@example.test', subject: 'Hi', text: 'Hello' });
    expect(lastTransportConfig().secure).toBe(true);

    const plain = await freshMailer({ ...BASE_ENV, SMTP_PORT: 587 });
    await plain.sendEmail({
      to: 'ada@example.test',
      subject: 'Hi',
      text: 'Hello',
    });
    expect(lastTransportConfig().secure).toBe(false);
  });
});

describe('sendEmail', () => {
  it('sets From from the environment, not from the caller', async () => {
    /*
     * OutgoingEmail has no `from` field at all, so no caller can claim to
     * be another sender. This pins that the environment's value is what
     * actually goes out.
     */
    const { sendEmail } = await freshMailer();
    await sendEmail({ to: 'ada@example.test', subject: 'Hi', text: 'Hello' });

    const message = sendMail.mock.calls[0]?.[0];
    expect(message.from).toBe('Infotech Skills <no-reply@infotechskills.test>');
    expect(message.to).toBe('ada@example.test');
    expect(message.subject).toBe('Hi');
    expect(message.text).toBe('Hello');
  });

  it('omits the HTML part when there is none', async () => {
    const { sendEmail } = await freshMailer();
    await sendEmail({ to: 'ada@example.test', subject: 'Hi', text: 'Hello' });
    expect(sendMail.mock.calls[0]?.[0]).not.toHaveProperty('html');
  });

  it('includes the HTML part when there is one', async () => {
    const { sendEmail } = await freshMailer();
    await sendEmail({
      to: 'ada@example.test',
      subject: 'Hi',
      text: 'Hello',
      html: '<p>Hello</p>',
    });
    expect(sendMail.mock.calls[0]?.[0].html).toBe('<p>Hello</p>');
  });

  it('lets a refusal from the mail server through', async () => {
    const { sendEmail } = await freshMailer();
    sendMail.mockRejectedValueOnce(new Error('550 relay denied'));

    await expect(
      sendEmail({ to: 'ada@example.test', subject: 'Hi', text: 'Hello' }),
    ).rejects.toThrow('550 relay denied');
  });
});

describe('verifyMailer - what it tells a stranger', () => {
  /**
   * A failure shaped like the real thing: nodemailer puts the host and
   * port into the message, and the username too when auth is involved.
   * Everything here except the code must be thrown away.
   */
  function smtpFailure(code: string, extra: Record<string, unknown> = {}) {
    return Object.assign(
      new Error(
        'Invalid login: 535 Authentication failed for ' +
          'no-reply@infotechskills.com at smtp.resend.com:465',
      ),
      { code, ...extra },
    );
  }

  it('says ok when the server accepts the handshake', async () => {
    const { verifyMailer } = await freshMailer();

    await expect(verifyMailer()).resolves.toEqual({ ok: true });
    expect(verify).toHaveBeenCalled();
  });

  it('sends nothing while probing', async () => {
    const { verifyMailer } = await freshMailer();
    await verifyMailer();

    /* A probe that emails somebody is not a probe. */
    expect(sendMail).not.toHaveBeenCalled();
  });

  it('keeps the code and discards the message around it', async () => {
    const { verifyMailer } = await freshMailer();
    verify.mockRejectedValue(smtpFailure('EAUTH'));

    const result = await verifyMailer();

    expect(result.ok).toBe(false);
    expect(result.reason).toBe('EAUTH');
  });

  it('includes the SMTP reply code, which is the precise part', async () => {
    const { verifyMailer } = await freshMailer();
    verify.mockRejectedValue(smtpFailure('EAUTH', { responseCode: 535 }));

    /* 535 says "your password is wrong" outright - worth repeating. */
    expect((await verifyMailer()).reason).toBe('EAUTH 535');
  });

  it('refuses to pass through a code it does not recognise', async () => {
    const { verifyMailer } = await freshMailer();
    verify.mockRejectedValue(smtpFailure('EWEIRD_LEAKS_mail.internal.host'));

    /*
     * An unrecognised code is the one whose text nobody has audited, so
     * it is replaced rather than forwarded.
     */
    expect((await verifyMailer()).reason).toBe('unknown');
  });

  it('never lets the host or the address escape, whatever the shape', async () => {
    const { verifyMailer } = await freshMailer();

    for (const error of [
      smtpFailure('EAUTH', { responseCode: 535 }),
      smtpFailure('ECONNECTION'),
      smtpFailure('NOT_A_KNOWN_CODE'),
      'a bare string, not an Error',
      { code: 123, responseCode: 'not a number' },
    ]) {
      verify.mockRejectedValue(error);

      const serialised = JSON.stringify(await verifyMailer());

      for (const secret of [
        'smtp.resend.com',
        'infotechskills.com',
        '465',
        'Authentication failed',
        'Invalid login',
        'mail.internal.host',
      ]) {
        expect(serialised).not.toContain(secret);
      }
    }
  });

  it('never throws, whatever the transport does', async () => {
    const { verifyMailer } = await freshMailer();
    verify.mockImplementation(() => {
      throw new Error('synchronous explosion');
    });

    /*
     * Thrown synchronously rather than rejected, because that is the
     * case a plain `.catch()` on the promise would miss.
     */
    await expect(verifyMailer()).resolves.toEqual({
      ok: false,
      reason: 'unknown',
    });
  });
});
