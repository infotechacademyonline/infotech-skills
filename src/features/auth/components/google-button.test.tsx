/**
 * google-button.test.tsx
 * Tests for "Continue with Google", and for the gating that decides
 * whether it is on the page at all.
 *
 * What makes this component different from the other three forms is that
 * success is a NAVIGATION, not a rendered state: `signIn.social` sets
 * window.location to Google's authorization URL, so if it works this page
 * is gone. There is nothing to assert about the happy path except what was
 * asked for and that the button stopped accepting clicks.
 *
 * That second part is the one worth a test. A second click starts a second
 * OAuth flow with a second state cookie, which overwrites the first — so
 * the first redirect back from Google then fails its state check and the
 * person sees "that link is invalid" after doing nothing wrong.
 *
 * Not tested here, and it cannot be: that Google accepts our client id, or
 * that the round trip works. That needs real credentials and Google's own
 * servers. These tests cover the half that is ours.
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const signInSocial = vi.fn();

vi.mock('../client', () => ({
  authClient: {
    signIn: {
      social: (...args: unknown[]) => signInSocial(...args),
      email: vi.fn(),
      magicLink: vi.fn(),
    },
    signUp: { email: vi.fn() },
  },
}));

const { GoogleButton } = await import('./google-button');
const { SignInForm } = await import('./sign-in-form');
const { SignUpForm } = await import('./sign-up-form');

beforeEach(() => {
  signInSocial.mockReset();
  vi.stubGlobal('location', { assign: vi.fn() } as unknown as Location);
});

/**
 * A promise this file can hold open and then release.
 *
 * The component's pending state only exists while `signIn.social` has not
 * returned, and on success it never does — it redirects. So a test that
 * wants to see the disabled button has to hold the call open.
 *
 * The obvious way to do that is `new Promise(() => {})`, which never
 * settles. It also never gets collected, and a test worker with dangling
 * promises is a worker that can hang on teardown — which is not
 * hypothetical here: the first run of this file died with "Timeout waiting
 * for worker to respond". So every pending call is released in afterEach
 * instead, and nothing is left outstanding when the file finishes.
 */
let release: (() => void) | null = null;

function heldOpen() {
  return new Promise((resolve) => {
    release = () => resolve({ data: {}, error: null });
  });
}

afterEach(() => {
  release?.();
  release = null;
});

describe('GoogleButton', () => {
  it('asks for the Google provider and says where to come back to', async () => {
    const user = userEvent.setup();
    signInSocial.mockReturnValue(heldOpen());

    render(<GoogleButton callbackURL="/workbooks/itil-4-foundation" />);
    await user.click(screen.getByRole('button'));

    expect(signInSocial).toHaveBeenCalledWith({
      provider: 'google',
      callbackURL: '/workbooks/itil-4-foundation',

      /*
       * The destination for a cancelled consent screen or a failed state
       * check. Without it, a cancelled sign-in lands on the success
       * callback with an `?error=` nobody reads — and for /account that
       * means bouncing off the auth guard to a sign-in page that has
       * forgotten why.
       */
      errorCallbackURL: '/sign-in',
    });
  });

  it('defaults to the account page', async () => {
    const user = userEvent.setup();
    signInSocial.mockReturnValue(heldOpen());

    render(<GoogleButton />);
    await user.click(screen.getByRole('button'));

    expect(signInSocial).toHaveBeenCalledWith(
      expect.objectContaining({ callbackURL: '/account' }),
    );
  });

  it('cannot be clicked twice', async () => {
    const user = userEvent.setup();
    signInSocial.mockReturnValue(heldOpen());

    render(<GoogleButton />);
    const button = screen.getByRole('button');

    await user.click(button);

    /*
     * The bug this prevents: two clicks start two OAuth flows, the second
     * state cookie overwrites the first, and the redirect back from the
     * first then fails its state check. The person sees an invalid-link
     * error having done nothing but double-click.
     */
    expect(button).toBeDisabled();
    expect(button).toHaveTextContent('Taking you to Google…');

    await user.click(button);
    expect(signInSocial).toHaveBeenCalledTimes(1);
  });

  it('explains a failure to start, and offers the other way in', async () => {
    const user = userEvent.setup();
    /*
     * Reached only when OUR server refused to produce an authorization
     * URL, because on success the browser has already left. So the advice
     * is not "try again" alone — it names the email form, which is still
     * on the page and still works.
     */
    signInSocial.mockResolvedValue({
      data: null,
      error: { message: 'no provider' },
    });

    render(<GoogleButton />);
    await user.click(screen.getByRole('button'));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('could not start Google sign-in');
    expect(alert).toHaveTextContent('use your email address instead');

    // And the button comes back, because nothing navigated.
    expect(screen.getByRole('button', { name: /google/i })).toBeEnabled();
  });
});

describe('whether the button is offered at all', () => {
  /*
   * The flag comes from the server, where the credentials live. These
   * tests pin the DEFAULT as much as the two states: an omitted prop must
   * mean "off", because the failure in the other direction is a button
   * with no endpoint behind it — a dead end on the sign-in page of a store.
   */
  it('is absent from the sign-in form by default', () => {
    render(<SignInForm />);
    expect(
      screen.queryByRole('button', { name: /google/i }),
    ).not.toBeInTheDocument();
  });

  it('is absent from the sign-up form by default', () => {
    render(<SignUpForm />);
    expect(
      screen.queryByRole('button', { name: /google/i }),
    ).not.toBeInTheDocument();
  });

  it('appears on the sign-in form when enabled', () => {
    render(<SignInForm googleEnabled />);
    expect(
      screen.getByRole('button', { name: 'Sign in with Google' }),
    ).toBeInTheDocument();

    // The email form is still there. Google is an addition, not a
    // replacement — somebody who signed up with a password must still be
    // able to get in.
    expect(screen.getByLabelText('Email address')).toBeInTheDocument();
    expect(screen.getByLabelText('Password')).toBeInTheDocument();
  });

  it('appears on the sign-up form when enabled', () => {
    render(<SignUpForm googleEnabled />);
    expect(
      screen.getByRole('button', { name: 'Sign up with Google' }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Choose a password')).toBeInTheDocument();
  });

  it('carries the return path through to Google', async () => {
    const user = userEvent.setup();
    signInSocial.mockReturnValue(heldOpen());

    /*
     * Somebody sent to sign in from a workbook page should land back on
     * that workbook, whichever way they sign in. It would be easy for the
     * Google path to quietly drop the returnTo the email path honours.
     */
    render(<SignInForm googleEnabled returnTo="/workbooks/aws-saa" />);
    await user.click(screen.getByRole('button', { name: /google/i }));

    expect(signInSocial).toHaveBeenCalledWith(
      expect.objectContaining({ callbackURL: '/workbooks/aws-saa' }),
    );
  });
});
