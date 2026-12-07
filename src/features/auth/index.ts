/**
 * index.ts
 * What the rest of the app may use from the auth feature.
 * Called by: pages, the site header, and later the admin layout.
 *
 * Blueprint section 14: no feature imports another feature's internals,
 * only its index. This barrel carries the browser-safe half only — the role
 * rules, the client, the components. Anything that reads a session or holds
 * the signing secret stays behind `@/features/auth/server/...` and is
 * imported from there explicitly.
 *
 * That split is not tidiness. In phase 1 a barrel that re-exported server
 * code pulled Node built-ins into a client bundle and broke the build; the
 * fix was to make the import path say which side of the wire you are on.
 */
export { authClient, type ClientSession } from './client';
export { AccountMenu } from './components/account-menu';
export { ForgotPasswordForm } from './components/forgot-password-form';
export { GoogleButton, OrDivider } from './components/google-button';
export { ResetPasswordForm } from './components/reset-password-form';
export { SignInForm } from './components/sign-in-form';
export { SignUpForm } from './components/sign-up-form';
export { MIN_PASSWORD_LENGTH, PASSWORD_HINT } from './password';
export {
  ADMIN_PANEL_MIN_ROLE,
  canUseAdminPanel,
  isUserRole,
  roleAtLeast,
  USER_ROLES,
  type UserRole,
} from './roles';
export { isSafeReturnPath, signInPath } from './urls';
