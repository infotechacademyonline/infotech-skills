/**
 * email-layout.ts
 * The shape every transactional email we send has in common.
 * Called by: src/features/auth/server/emails.ts today; order receipts and
 * update notices in phase 3 (blueprint sections 11 and 15).
 *
 * This exists because the auth step needed a THIRD near-identical email —
 * magic link, verify your address, reset your password — and all three say
 * the same thing in the same order: here is what this is, here is the link,
 * here is how long it lasts, here is what to do if it was not you.
 *
 * One copy of that, with the words passed in, is the whole module. It is
 * deliberately pure: no transport, no environment, no `server-only`. The
 * output is two strings, which makes every claim about an email testable
 * without a mail server.
 *
 * Why the HTML is so plain
 * ------------------------
 * Mail clients support a decade-old and mutually incompatible subset of
 * CSS. Outlook renders through Word. Gmail strips <style> blocks on some
 * clients and not others. Inline styles on a handful of block elements
 * survive everywhere; anything cleverer renders differently in each inbox
 * and identically in none. So this is a few <p> tags with style attributes,
 * and that is a finished decision rather than a first draft.
 */

/**
 * Escape the five characters that change the meaning of HTML.
 *
 * Every value interpolated into the markup below goes through this. The
 * URLs come from Better Auth and are not hostile today, which is exactly
 * when it is cheap to establish the habit: the alternative is remembering
 * to add escaping later, on the one value that turns out to come from a
 * query string.
 *
 * Note what this is NOT for. The plain-text part is not markup, so escaping
 * it would put a literal `&amp;` into a URL somebody copies, and break it.
 */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface ActionEmail {
  /** The <h1>, and usually the subject too. */
  heading: string;
  /** One sentence saying what the link does. Ends without a colon. */
  intro: string;
  /** The link itself. */
  url: string;
  /** The link's text. "Sign in", "Confirm your email". */
  action: string;
  /** How long it lasts, in words: "15 minutes", "1 hour". */
  expiry: string;
  /** What to do if you did not ask for this. One or two sentences. */
  ifNotYou: string;
}

export interface RenderedEmail {
  text: string;
  html: string;
}

/**
 * An email with one link in it.
 *
 * The URL appears TWICE in both parts, and that is not an oversight:
 *
 *   - in the plain-text part, because some corporate mail gateways strip
 *     HTML entirely, and a link that only exists inside an <a> tag is then
 *     invisible to the person who needs it
 *   - written out in full in the HTML part, under the button, because a
 *     link whose destination you cannot see is the shape of every phishing
 *     email ever sent, and we are asking people to trust this one
 */
export function renderActionEmail({
  heading,
  intro,
  url,
  action,
  expiry,
  ifNotYou,
}: ActionEmail): RenderedEmail {
  const text = [
    heading,
    '',
    `${intro}:`,
    url,
    '',
    `The link works once and expires in ${expiry}.`,
    '',
    ifNotYou,
  ].join('\n');

  const safeUrl = escapeHtml(url);

  const html = [
    '<div style="font-family: system-ui, sans-serif; font-size: 16px; line-height: 1.5; color: #0f172a;">',
    `<h1 style="font-size: 20px; margin: 0 0 16px;">${escapeHtml(heading)}</h1>`,
    `<p style="margin: 0 0 16px;"><a href="${safeUrl}" style="color: #1d4ed8;">${escapeHtml(action)}</a></p>`,
    `<p style="margin: 0 0 16px; color: #475569;">The link works once and expires in ${escapeHtml(expiry)}.</p>`,
    `<p style="margin: 0 0 16px; color: #475569; word-break: break-all; font-size: 13px;">${safeUrl}</p>`,
    `<p style="margin: 0; color: #475569; font-size: 13px;">${escapeHtml(ifNotYou)}</p>`,
    '</div>',
  ].join('');

  return { text, html };
}
