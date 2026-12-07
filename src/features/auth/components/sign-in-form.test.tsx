/**
 * sign-in-form.test.tsx
 * Tests for the two-mode sign-in form.
 *
 * This form has four things worth testing, and they are all about
 * BEHAVIOUR rather than appearance:
 *
 *   1. the mode toggle switches method without submitting the form and
 *      without losing the typed email address
 *   2. every credential failure produces the SAME sentence, so the form
 *      cannot be used to work out who has an account here
 *   3. the one exception — an unconfirmed address — is handled differently,
 *      because you only reach it by proving you know the password
 *   4. the autoComplete tokens are the ones a password manager needs
 *
 * Number 2 is the one that justifies a test rather than a code review. It
 * is a property of the code that is easy to break by being helpful: the
 * natural instinct when adding a new error case is to explain it, and the
 * explanation is the leak. A test that pins the message makes that a
 * failing build instead of a quiet regression.
 *
 * Number 4 looks cosmetic and is not. `new-password` on a sign-in form
 * makes a password manager offer to GENERATE a password instead of filling
 * the saved one, which is a dead end nobody reports as a bug — they just
 * stop signing in.
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/*
 * The whole auth client is replaced. The point of this file is the form's
 * logic, and a real client would make HTTP requests to a server that is
 * not running. Mocked at the module boundary rather than by injecting a
 * prop, because the component's import of it is part of what is being
 * tested — a typo in the import path is a failure here.
 */
const signInEmail = vi.fn();
const signInMagicLink = vi.fn();

vi.mock('../client', () => ({
  authClient: {
    signIn: {
      email: (...args: unknown[]) => signInEmail(...args),
      magicLink: (...args: unknown[]) => signInMagicLink(...args),
    },
  },
}));

const { SignInForm } = await import('./sign-in-form');

/*
 * jsdom has no navigation. `window.location.assign` throws "Not
 * implemented", which would fail the success test for a reason that has
 * nothing to do with the form. Stubbed so the call can be asserted
 * instead, which is the thing worth checking anyway: WHERE it sends you.
 */
const assign = vi.fn();

beforeEach(() => {
  signInEmail.mockReset();
  signInMagicLink.mockReset();
  assign.mockReset();

  vi.stubGlobal('location', { assign } as unknown as Location);
});

/** The happy answer from Better Auth: a falsy `error`. */
const OK = { data: {}, error: null };

describe('SignInForm', () => {
  it('asks for a password by default', () => {
    render(<SignInForm />);

    const password = screen.getByLabelText('Password');
    expect(password).toBeInTheDocument();

    /*
     * The token a password manager reads. `current-password` means "fill
     * the one you have saved"; anything else turns that off.
     */
    expect(password).toHaveAttribute('autocomplete', 'current-password');
    expect(screen.getByLabelText('Email address')).toHaveAttribute(
      'autocomplete',
      'email',
    );
  });

  it('switches to the magic-link method without submitting or losing the email', async () => {
    const user = userEvent.setup();
    render(<SignInForm />);

    await user.type(screen.getByLabelText('Email address'), 'ada@example.test');
    await user.click(screen.getByRole('button', { name: /link instead/i }));

    /*
     * The bug this guards against: a bare <button> inside a <form>
     * defaults to type="submit", so the toggle would have sent the form
     * every time somebody changed their mind. Asserted by its effect
     * rather than by reading the attribute — neither endpoint was called.
     */
    expect(signInEmail).not.toHaveBeenCalled();
    expect(signInMagicLink).not.toHaveBeenCalled();

    // The password field is gone, and the address survived the switch.
    expect(screen.queryByLabelText('Password')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Email address')).toHaveValue(
      'ada@example.test',
    );
  });

  it('signs in and sends you to the return path', async () => {
    const user = userEvent.setup();
    signInEmail.mockResolvedValue(OK);

    render(<SignInForm returnTo="/workbooks/itil-4-foundation" />);

    await user.type(screen.getByLabelText('Email address'), 'ada@example.test');
    await user.type(screen.getByLabelText('Password'), 'correct horse battery');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(signInEmail).toHaveBeenCalledWith({
      email: 'ada@example.test',
      password: 'correct horse battery',
      callbackURL: '/workbooks/itil-4-foundation',
    });

    /*
     * A full page load, not a client-side navigation. The session cookie
     * was just set, and every server component that reads it has to
     * re-render against the new one.
     */
    expect(assign).toHaveBeenCalledWith('/workbooks/itil-4-foundation');
  });

  it('trims the address before sending it', async () => {
    const user = userEvent.setup();
    signInEmail.mockResolvedValue(OK);

    render(<SignInForm />);

    /*
     * A trailing space is what a phone keyboard adds after an
     * autocompleted address, and it is enough to make an email lookup
     * miss. Cheap to handle, invisible to debug without this test.
     */
    await user.type(
      screen.getByLabelText('Email address'),
      '  ada@example.test ',
    );
    await user.type(screen.getByLabelText('Password'), 'correct horse battery');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(signInEmail).toHaveBeenCalledWith(
      expect.objectContaining({ email: 'ada@example.test' }),
    );
  });

  it.each([
    ['an unknown address', 'USER_NOT_FOUND'],
    ['a wrong password', 'INVALID_EMAIL_OR_PASSWORD'],
    ['something we did not anticipate', 'SOMETHING_ELSE_ENTIRELY'],
  ])('gives the same message for %s', async (_label, code) => {
    const user = userEvent.setup();
    signInEmail.mockResolvedValue({
      data: null,
      error: { code, message: 'User not found' },
    });

    render(<SignInForm />);

    await user.type(screen.getByLabelText('Email address'), 'ada@example.test');
    await user.type(screen.getByLabelText('Password'), 'whatever it was');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(
      'That email and password did not match an account.',
    );

    /*
     * The leak, stated as an assertion. Any wording that distinguishes
     * "no such account" from "wrong password" turns this form into an
     * account-existence oracle, and the server's own message — which we
     * deliberately do not render — says "User not found".
     */
    expect(alert).not.toHaveTextContent(/not found/i);
    expect(alert).not.toHaveTextContent(/no account/i);
  });

  it('tells an unconfirmed account to check its inbox', async () => {
    const user = userEvent.setup();
    signInEmail.mockResolvedValue({
      data: null,
      error: { code: 'EMAIL_NOT_VERIFIED', message: 'Email not verified' },
    });

    render(<SignInForm />);

    await user.type(screen.getByLabelText('Email address'), 'ada@example.test');
    await user.type(screen.getByLabelText('Password'), 'correct horse battery');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    /*
     * Specific wording here is safe, and it is the only place it is: you
     * reach this branch by supplying the correct password, so you are the
     * account holder and are told nothing you did not know.
     */
    const status = await screen.findByRole('status');
    expect(status).toHaveTextContent('Check your email');
    expect(status).toHaveTextContent('ada@example.test');

    // And no navigation: the account is not signed in.
    expect(assign).not.toHaveBeenCalled();
  });

  it('sends a magic link with an error destination of its own', async () => {
    const user = userEvent.setup();
    signInMagicLink.mockResolvedValue(OK);

    render(<SignInForm />);

    await user.click(screen.getByRole('button', { name: /link instead/i }));
    await user.type(screen.getByLabelText('Email address'), 'ada@example.test');
    await user.click(
      screen.getByRole('button', { name: /email me a sign-in link/i }),
    );

    /*
     * errorCallbackURL is the fix for a real bug: without it a dead link
     * redirected to /account?error=…, which bounced off the auth guard to
     * the sign-in page with the error stripped, so the visitor saw an
     * empty form and no reason.
     */
    expect(signInMagicLink).toHaveBeenCalledWith({
      email: 'ada@example.test',
      callbackURL: '/account',
      errorCallbackURL: '/sign-in',
    });

    expect(await screen.findByRole('status')).toHaveTextContent(
      'Check your email',
    );
  });

  it('offers the ways out of a forgotten password', () => {
    render(<SignInForm />);

    expect(
      screen.getByRole('link', { name: /forgot your password/i }),
    ).toHaveAttribute('href', '/forgot-password');
    expect(
      screen.getByRole('link', { name: /create an account/i }),
    ).toHaveAttribute('href', '/sign-up');
  });
});
