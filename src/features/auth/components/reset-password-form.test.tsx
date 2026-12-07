/**
 * reset-password-form.test.tsx
 * Tests for choosing a new password, and for asking for the link.
 *
 * Both forms live in one test file because they are two halves of one
 * flow and neither has enough behaviour to justify a file of its own.
 *
 * The property worth the most here is the forgot-password form's refusal
 * to distinguish a known address from an unknown one. The server was
 * written to answer identically in both cases; a form that branched on the
 * answer would undo that and turn the page into an account-existence
 * oracle — type an address, read which of two screens appears. It is a
 * leak you create by writing the obvious code, which is exactly the kind
 * worth a test.
 *
 * The reset form's confirm-password check is tested as what it is: a typo
 * guard, not a security rule. The server never sees the second field. If
 * the check were removed, somebody who mistyped their new password twice
 * — differently — would be locked out of the account they had just
 * recovered, which is the worst possible moment for it.
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const resetPassword = vi.fn();
const requestPasswordReset = vi.fn();
const signOut = vi.fn();

vi.mock('../client', () => ({
  authClient: {
    resetPassword: (...args: unknown[]) => resetPassword(...args),
    requestPasswordReset: (...args: unknown[]) => requestPasswordReset(...args),
    signOut: () => signOut(),
  },
}));

const { ResetPasswordForm } = await import('./reset-password-form');
const { ForgotPasswordForm } = await import('./forgot-password-form');

const assign = vi.fn();

beforeEach(() => {
  resetPassword.mockReset();
  requestPasswordReset.mockReset();
  assign.mockReset();
  signOut.mockReset();
  signOut.mockResolvedValue({ data: {}, error: null });
  vi.stubGlobal('location', { assign } as unknown as Location);
});

const GOOD = 'correct horse battery staple';

describe('ResetPasswordForm', () => {
  it('sends the new password with the token from the link', async () => {
    const user = userEvent.setup();
    resetPassword.mockResolvedValue({ data: {}, error: null });

    render(<ResetPasswordForm token="tok_abc123" />);

    await user.type(screen.getByLabelText('New password'), GOOD);
    await user.type(screen.getByLabelText('New password again'), GOOD);
    await user.click(screen.getByRole('button', { name: 'Set new password' }));

    expect(resetPassword).toHaveBeenCalledWith({
      newPassword: GOOD,
      token: 'tok_abc123',
    });

    /*
     * To the SIGN-IN page, and this assertion is the point of the test.
     *
     * The first version sent people to /account and appeared to work: the
     * account page rendered "You are signed in" with the right address.
     * It was the five-minute cookie cache answering from a session that
     * had already been revoked — `revokeSessionsOnPasswordReset` removes
     * every session including the one the reset just made — and the next
     * click signed them out with no explanation. Verified against the
     * database: zero session rows for the account afterwards.
     *
     * So the destination is pinned here. Sending a freshly-reset visitor
     * to a protected page is the bug, not the feature.
     */
    expect(assign).toHaveBeenCalledWith('/sign-in?reset=1');
    expect(assign).not.toHaveBeenCalledWith('/account');

    /*
     * And the cookies are cleared first. Without this the five-minute
     * cached session copy survives in the browser, the sign-in page
     * redirects the "still signed in" visitor to /account, and they land
     * on the page that claims a session they no longer have. Pinning the
     * ORDER matters as much as the call: clearing after the navigation
     * would be too late.
     */
    expect(signOut).toHaveBeenCalled();
    expect(signOut.mock.invocationCallOrder[0]).toBeLessThan(
      assign.mock.invocationCallOrder[0] as number,
    );
  });

  it('still leaves if clearing the cookies fails', async () => {
    const user = userEvent.setup();
    resetPassword.mockResolvedValue({ data: {}, error: null });
    /*
     * Expected, not exceptional: the reset already deleted every session,
     * so there is nothing for sign-out to revoke and the server may
     * refuse it. The password change has succeeded by this point, and
     * stranding somebody on a form over it would be the real bug.
     */
    signOut.mockRejectedValue(new Error('no session to revoke'));

    render(<ResetPasswordForm token="tok_abc123" />);

    await user.type(screen.getByLabelText('New password'), GOOD);
    await user.type(screen.getByLabelText('New password again'), GOOD);
    await user.click(screen.getByRole('button', { name: 'Set new password' }));

    expect(assign).toHaveBeenCalledWith('/sign-in?reset=1');
  });

  it('catches two passwords that do not match, without asking the server', async () => {
    const user = userEvent.setup();
    render(<ResetPasswordForm token="tok_abc123" />);

    await user.type(screen.getByLabelText('New password'), GOOD);
    await user.type(
      screen.getByLabelText('New password again'),
      'not the same',
    );
    await user.click(screen.getByRole('button', { name: 'Set new password' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('do not match');

    /*
     * Not sent. The server has no opinion about the second field and
     * would have accepted the first one happily — leaving somebody locked
     * out of an account they had just recovered.
     */
    expect(resetPassword).not.toHaveBeenCalled();
    expect(assign).not.toHaveBeenCalled();
  });

  it('shows the server message when the new password is refused', async () => {
    const user = userEvent.setup();
    resetPassword.mockResolvedValue({
      data: null,
      error: {
        code: 'PASSWORD_COMPROMISED',
        message: 'That password has appeared in a known data breach.',
      },
    });

    render(<ResetPasswordForm token="tok_abc123" />);

    await user.type(screen.getByLabelText('New password'), GOOD);
    await user.type(screen.getByLabelText('New password again'), GOOD);
    await user.click(screen.getByRole('button', { name: 'Set new password' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'known data breach',
    );
    expect(assign).not.toHaveBeenCalled();
  });

  it('suggests a new link when the token has expired mid-page', async () => {
    const user = userEvent.setup();
    /*
     * The one error with no server-authored sentence: the token was valid
     * when the page loaded and expired before the button was pressed.
     */
    resetPassword.mockResolvedValue({ data: null, error: { code: 'EXPIRED' } });

    render(<ResetPasswordForm token="tok_abc123" />);

    await user.type(screen.getByLabelText('New password'), GOOD);
    await user.type(screen.getByLabelText('New password again'), GOOD);
    await user.click(screen.getByRole('button', { name: 'Set new password' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'may have expired',
    );
  });

  it('warns that every session will end, this one included', () => {
    render(<ResetPasswordForm token="tok_abc123" />);

    /*
     * Somebody signed in on their phone deserves to know why it logged
     * them out — and the reason is the point of the feature, not a side
     * effect of it.
     *
     * "everywhere", not "everywhere else", and the distinction is not
     * pedantry: the reset revokes the session it creates too, so the
     * person doing the reset is signed out as well. The earlier wording
     * said otherwise and matched the earlier, wrong redirect to /account.
     */
    expect(screen.getByText(/signs you out everywhere —/i)).toBeInTheDocument();
    expect(screen.getByText(/and here/i)).toBeInTheDocument();
  });
});

describe('ForgotPasswordForm', () => {
  it('asks for a link and says where it will land', async () => {
    const user = userEvent.setup();
    requestPasswordReset.mockResolvedValue({ data: {}, error: null });

    render(<ForgotPasswordForm />);

    await user.type(screen.getByLabelText('Email address'), 'ada@example.test');
    await user.click(
      screen.getByRole('button', { name: /email me a reset link/i }),
    );

    expect(requestPasswordReset).toHaveBeenCalledWith({
      email: 'ada@example.test',
      redirectTo: '/reset-password',
    });
  });

  it('makes no claim about whether the address has an account', async () => {
    const user = userEvent.setup();
    requestPasswordReset.mockResolvedValue({ data: {}, error: null });

    render(<ForgotPasswordForm />);

    await user.type(
      screen.getByLabelText('Email address'),
      'nobody@example.test',
    );
    await user.click(
      screen.getByRole('button', { name: /email me a reset link/i }),
    );

    const status = await screen.findByRole('status');

    /*
     * "If there is an account for …" — true whether or not one exists. The
     * server answers identically in both cases, and this wording is what
     * keeps the browser from giving the game away.
     */
    expect(status).toHaveTextContent('If there is an account');

    /*
     * The assertion that was missing, and the reason this comment is long.
     *
     * The first version of this test checked only for the phrase "we sent
     * you a link". It passed — while the page actually rendered "We sent
     * it to nobody@example.test. If you have an account with that
     * address…", because the shared panel added that opening sentence
     * itself and used different words than the ones being searched for. A
     * test that looks for one exact phrasing of a false claim will miss
     * every other phrasing of it.
     *
     * So this matches the CLAIM rather than a sentence: any wording of
     * "we sent" is wrong here, whatever follows it. Found by reading the
     * rendered page in a browser, which is the check no unit test
     * replaces.
     */
    expect(status).not.toHaveTextContent(/we sent/i);
  });

  it('only shows an error when the request itself failed', async () => {
    const user = userEvent.setup();
    requestPasswordReset.mockResolvedValue({
      data: null,
      error: { code: 'INTERNAL_SERVER_ERROR' },
    });

    render(<ForgotPasswordForm />);

    await user.type(screen.getByLabelText('Email address'), 'ada@example.test');
    await user.click(
      screen.getByRole('button', { name: /email me a reset link/i }),
    );

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'could not send that just now',
    );
  });
});
