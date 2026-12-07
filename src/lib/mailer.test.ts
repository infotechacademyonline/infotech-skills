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
/*
 * The config parameter is declared even though the body ignores it. Without
 * it, vi.fn infers a zero-argument function and `mock.calls[0][0]` is a type
 * error — TypeScript is right that a call with no parameters has no first
 * argument. Declaring it is also what makes the assertions below read as
 * `config.host` rather than a cast at every use.
 */
type TransportConfig = Record<string, unknown>;
const createTransport = vi.fn((_config: TransportConfig) => ({ sendMail }));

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
