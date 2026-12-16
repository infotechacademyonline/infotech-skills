/**
 * sign-up-form.test.tsx
 * Tests for the create-an-account form.
 *
 * The three things this file is really protecting:
 *
 *   1. a successful sign-up does NOT navigate. The account exists but has
 *      no session, because the address has to be confirmed first. A
 *      redirect to /account here would bounce straight off the auth guard
 *      back to the sign-in page, and the person would conclude that
 *      signing up had failed
 *   2. the breached-password message reaches the screen. We went to the
 *      trouble of writing a sentence that explains the check is not about
 *      looking strong, and a form that swallowed it in favour of "sign-up
 *      failed" would waste all of that
 *   3. `new-password`, which is what makes a password manager generate and
 *      save one rather than fill an existing password in
 *
 * Note what is NOT tested here: that a breached password is actually
 * rejected. That is the server's job and it is checked against the real
 * endpoint; a mocked client could be made to "reject" anything and would
 * prove nothing.
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const signUpEmail = vi.fn();

vi.mock('../client', () => ({
  authClient: {
    signUp: { email: (...args: unknown[]) => signUpEmail(...args) },
  },
}));

const { SignUpForm } = await import('./sign-up-form');

const assign = vi.fn();

beforeEach(() => {
  signUpEmail.mockReset();
  assign.mockReset();
  vi.stubGlobal('location', { assign } as unknown as Location);
});

/** Fills every field with something valid. Returns the address used. */
async function fillIn(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText('Your name'), 'Ada Lovelace');
  await user.type(screen.getByLabelText('Email address'), 'ada@example.test');
  await user.type(
    screen.getByLabelText('Choose a password'),
    'correct horse battery staple',
  );
  return 'ada@example.test';
}

describe('SignUpForm', () => {
  it('asks a password manager to generate a password, not fill one', () => {
    render(<SignUpForm />);

    expect(screen.getByLabelText('Choose a password')).toHaveAttribute(
      'autocomplete',
      'new-password',
    );
    expect(screen.getByLabelText('Your name')).toHaveAttribute(
      'autocomplete',
      'name',
    );
  });

  it('says how long a password has to be before anyone types one', () => {
    render(<SignUpForm />);

    /*
     * A rule enforced but never stated is a form people abandon. The
     * number comes from the same constant the server enforces, so this
     * cannot drift.
     */
    const field = screen.getByLabelText('Choose a password');
    expect(field).toHaveAttribute('minlength', '12');

    const hintId = field.getAttribute('aria-describedby');
    expect(hintId).toBeTruthy();
    expect(screen.getByText(/at least 12 characters/i)).toBeInTheDocument();
  });

  it('creates the account and waits for the address to be confirmed', async () => {
    const user = userEvent.setup();
    signUpEmail.mockResolvedValue({ data: {}, error: null });

    render(<SignUpForm />);
    const address = await fillIn(user);
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    expect(signUpEmail).toHaveBeenCalledWith({
      name: 'Ada Lovelace',
      email: address,
      password: 'correct horse battery staple',
      callbackURL: '/dashboard',
    });

    const status = await screen.findByRole('status');
    expect(status).toHaveTextContent('Check your email');
    expect(status).toHaveTextContent(address);

    /*
     * The assertion that matters most in this file. No session exists yet,
     * so navigating to /account would bounce off requireUser() and land
     * the new customer back on the sign-in page, looking like a failure.
     */
    expect(assign).not.toHaveBeenCalled();
  });

  it('passes the breached-password explanation through to the screen', async () => {
    const user = userEvent.setup();
    const serverMessage =
      'That password has appeared in a known data breach. Choose a different one — it is not about how strong it looks, it is that attackers already have this exact password on a list.';

    signUpEmail.mockResolvedValue({
      data: null,
      error: { code: 'PASSWORD_COMPROMISED', message: serverMessage },
    });

    render(<SignUpForm />);
    await fillIn(user);
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'attackers already have this exact password',
    );
  });

  it('points an existing account at the sign-in page', async () => {
    const user = userEvent.setup();
    signUpEmail.mockResolvedValue({
      data: null,
      error: { code: 'USER_ALREADY_EXISTS', message: 'User already exists' },
    });

    render(<SignUpForm />);
    await fillIn(user);
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('already an account with that email');

    /*
     * Unlike the sign-in form, this one is allowed to say so — the
     * endpoint discloses it regardless of what the UI renders, so hiding
     * it buys no privacy and only strands somebody who forgot they had an
     * account. The link is what makes the disclosure useful rather than
     * just a dead end.
     */
    expect(
      screen.getByRole('link', { name: /sign in instead/i }),
    ).toHaveAttribute('href', '/sign-in');
  });

  it('falls back to a plain message when the server sends none', async () => {
    const user = userEvent.setup();
    signUpEmail.mockResolvedValue({ data: null, error: { code: 'UNKNOWN' } });

    render(<SignUpForm />);
    await fillIn(user);
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'We could not create that account just now',
    );
  });
});
