'use server';

/**
 * admin/actions.ts
 * The two things a member of staff can change, and the checks that stand
 * in front of them.
 *
 * Every function here re-checks the role. That is not belt-and-braces,
 * it is the only check that exists: a Server Action compiles to a POST
 * endpoint with a generated id, reachable by anyone who can craft the
 * request. The page that renders the button is not in the path at all,
 * so a guard on the page protects the view and nothing else.
 */
import { eq } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';
import { getDb } from '@/db';
import { products, productVersions } from '@/db/schema';
import type { AuditEventRow } from '@/features/audit/server';
import { audit } from '@/features/audit/server';
import { isUserRole } from '@/features/auth/roles';
import {
  BonusError,
  createBonusesRepository,
} from '@/features/bonuses/server/bonuses.repository';
import { type StoryBlock, storySchema } from '@/features/catalog/story';
import {
  getStripe,
  stripeIsConfigured,
} from '@/features/checkout/server/stripe';
import { createStripeGateway } from '@/features/checkout/server/stripe.gateway';
import { createProductsForDownloads } from '@/features/downloads/server/products.lookup';
import { createEntitlementsRepository } from '@/features/entitlements/server/entitlements.repository';
import { createEntitlementsService } from '@/features/entitlements/server/entitlements.service';
import { createOrdersRepository } from '@/features/orders/server/orders.repository';
import {
  createVersionFilesRepository,
  VersionFileError,
} from '@/features/versions/server/version-files.repository';
import { format, money } from '@/lib/money';
import { checkRoleChange } from './role-change';
import { requireAdmin, requireEditor, requireStaff } from './server/guard';
import { createMembersRepository } from './server/members';
import { createAdminProductsRepository } from './server/products';

export interface AdminFormState {
  error?: string | undefined;
  done?: string | undefined;
  /**
   * Where the browser should go after a save that moved the page. A
   * renamed workbook answers on a new address and the old one 404s, so
   * the form that renamed it has to follow.
   */
  redirect?: string | undefined;
}

const LEVELS = [
  'beginner',
  'beginner_intermediate',
  'intermediate',
  'all_levels',
] as const;
type Level = (typeof LEVELS)[number];

function isLevel(value: string): value is Level {
  return (LEVELS as readonly string[]).includes(value);
}

const ACCESS_LEVELS = ['download', 'read_online'] as const;
type Access = (typeof ACCESS_LEVELS)[number];

function isAccess(value: unknown): value is Access {
  return (
    typeof value === 'string' &&
    (ACCESS_LEVELS as readonly string[]).includes(value)
  );
}

/**
 * Money as a person reads it.
 *
 * The Money type only knows USD, which is true of the shop today. An
 * order row can still carry another currency code, so rather than
 * formatting it as dollars and being confidently wrong, anything else
 * is printed plainly with its code attached.
 */
function formatMoney(cents: number, currency: string): string {
  if (currency.toUpperCase() !== 'USD') {
    return `${(cents / 100).toFixed(2)} ${currency.toUpperCase()}`;
  }

  return format(money(cents));
}

function text(value: FormDataEntryValue | null): string {
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * Give somebody a workbook by hand.
 *
 * The source is always `manual`, never `purchase`, and the difference
 * matters later rather than now: a refund sweeps away the purchases it
 * paid for, and a goodwill copy handed over by support must survive
 * that sweep. Mislabelling it here quietly takes the workbook back
 * weeks afterwards, for a reason nobody will connect to this moment.
 */
export async function grantEntitlementAction(
  _previous: AdminFormState,
  formData: FormData,
): Promise<AdminFormState> {
  const staff = await requireStaff();

  const email = text(formData.get('email'));
  const slug = text(formData.get('slug'));
  const access = formData.get('access');

  if (email === '' || slug === '') {
    return { error: 'Both an email address and a workbook are needed.' };
  }

  if (!isAccess(access)) {
    return { error: 'Choose download or read online.' };
  }

  const db = getDb();
  const member = await createMembersRepository(db).findByEmail(email);

  if (!member) {
    return { error: `No account with the email ${email}.` };
  }

  /*
   * Nobody grants themselves anything.
   *
   * Not because staff are suspected, but because an account that can
   * quietly award itself the catalogue is a standing temptation and an
   * awkward thing to explain afterwards. Two people are always
   * available here, and the inconvenience is roughly ten seconds.
   */
  if (member.id === staff.id) {
    return {
      error:
        'You cannot grant access to your own account. Ask a colleague to do it.',
    };
  }

  const product = await createProductsForDownloads(db).findBySlug(slug);

  if (!product) {
    return { error: `No workbook with the slug ${slug}.` };
  }

  const entitlements = createEntitlementsService(
    createEntitlementsRepository(db),
  );

  await entitlements.grant({
    userId: member.id,
    productId: product.id,
    access,
    source: 'manual',
  });

  /* After the grant, never before: an entry for something that then
     failed is a lie in a table nobody can correct. */
  await audit(db).record({
    actor: { id: staff.id, email: staff.email, role: staff.role },
    action: 'entitlement.granted',
    subject: { type: 'user', id: member.id },
    summary: `Granted ${access} access to ${product.title} for ${member.email}`,
    details: {
      memberEmail: member.email,
      productSlug: slug,
      productTitle: product.title,
      access,
      source: 'manual',
    },
  });

  revalidatePath('/admin/users');
  revalidatePath('/admin/members');

  return {
    done: `${member.email} now has ${access} access to ${product.title}.`,
  };
}

/**
 * Take it back.
 *
 * Revoking sets `revoked_at` rather than deleting the row, which the
 * entitlements repository already does - so the record of them once
 * having had it survives, and a question about why they lost access in
 * March has an answer.
 */
export async function revokeEntitlementAction(
  _previous: AdminFormState,
  formData: FormData,
): Promise<AdminFormState> {
  const staff = await requireStaff();

  const email = text(formData.get('email'));
  const slug = text(formData.get('slug'));
  const access = formData.get('access');

  if (email === '' || slug === '' || !isAccess(access)) {
    return {
      error: 'That revoke was missing something; reload and try again.',
    };
  }

  const db = getDb();
  const member = await createMembersRepository(db).findByEmail(email);

  if (!member) {
    return { error: `No account with the email ${email}.` };
  }

  const product = await createProductsForDownloads(db).findBySlug(slug);

  if (!product) {
    return { error: `No workbook with the slug ${slug}.` };
  }

  const entitlements = createEntitlementsService(
    createEntitlementsRepository(db),
  );

  const revoked = await entitlements.revoke(member.id, product.id, access);

  /*
   * Nothing changed, so nothing is recorded. Writing "revoked" when no
   * row moved would put a false entry in the append-only table, where
   * it would stay. Two people clicking the same button is the ordinary
   * way this happens.
   */
  if (revoked === 0) {
    return { error: `${member.email} did not have ${access} access to that.` };
  }

  await audit(db).record({
    actor: { id: staff.id, email: staff.email, role: staff.role },
    action: 'entitlement.revoked',
    subject: { type: 'user', id: member.id },
    summary: `Revoked ${access} access to ${product.title} from ${member.email}`,
    details: {
      memberEmail: member.email,
      productSlug: slug,
      productTitle: product.title,
      access,
      rowsRevoked: revoked,
    },
  });

  revalidatePath('/admin/users');
  revalidatePath('/admin/members');

  return { done: `${access} access to ${product.title} revoked.` };
}

/**
 * Give a customer their money back.
 *
 * This asks Stripe to reverse the payment and records that a person
 * decided to. It deliberately does NOT move the order to `refunded` and
 * does NOT revoke anything.
 *
 * That is the whole design. Stripe answers this call and then sends
 * `charge.refunded`, which the webhook has handled since phase 3: it
 * transitions the order and revokes the grants the payment bought. If
 * this action did that work too, there would be two writers for one
 * fact, and a refund issued from the Stripe dashboard - which only ever
 * fires the webhook - would behave differently from one issued here.
 * One of those paths would eventually drift, and the symptom would be a
 * customer who was refunded and still has the workbook.
 *
 * The cost of that choice is honest and small: access disappears when
 * the webhook lands, not the instant the button is clicked, so the
 * message says so rather than claiming otherwise.
 */
export async function refundOrderAction(
  _previous: AdminFormState,
  formData: FormData,
): Promise<AdminFormState> {
  /* admin, not support: this takes money out of the business and
     cannot be undone from in here. */
  const staff = await requireAdmin();

  const orderId = text(formData.get('orderId'));
  const reason = text(formData.get('reason'));
  const amountInput = text(formData.get('amountCents'));

  if (orderId === '') {
    return { error: 'No order was named.' };
  }

  /*
   * A reason is required, and it is not bureaucracy. This is the one
   * action in the panel that cannot be reversed, and "why" is the first
   * question anybody asks about it afterwards - usually months later,
   * usually of somebody who was not there.
   */
  if (reason.length < 4) {
    return { error: 'Say why this is being refunded; it goes in the log.' };
  }

  const db = getDb();
  const order = await createOrdersRepository(db).findById(orderId);

  if (!order) {
    return { error: 'No such order.' };
  }

  /*
   * Only a paid order can be refunded, and the status is checked here
   * rather than left to Stripe. Stripe would refuse a second full
   * refund anyway, but it would refuse it as an exception from a
   * payment provider rather than as a sentence somebody can act on.
   */
  if (order.status !== 'paid') {
    return {
      error: `That order is ${order.status}, so there is nothing to refund.`,
    };
  }

  if (!order.stripePaymentIntentId) {
    return {
      error:
        'That order has no Stripe payment on it, so there is nothing to ' +
        'reverse. It may have been created by hand.',
    };
  }

  if (!stripeIsConfigured()) {
    return { error: 'Stripe is not configured on this deployment.' };
  }

  let amountCents: number | undefined;
  if (amountInput !== '') {
    if (!/^\d+$/.test(amountInput)) {
      return { error: 'Refund amount must be a whole number of cents.' };
    }
    amountCents = Number(amountInput);
    if (!Number.isSafeInteger(amountCents) || amountCents <= 0) {
      return { error: 'Refund amount must be greater than zero.' };
    }
    if (amountCents >= order.totalCents) {
      return {
        error:
          'Use the full refund option for the entire order, or enter a smaller amount.',
      };
    }
  }

  const refund = await createStripeGateway(getStripe).refund({
    orderId: order.id,
    paymentIntentId: order.stripePaymentIntentId,
    ...(amountCents === undefined ? {} : { amountCents }),
  });

  /*
   * Was this refund already recorded?
   *
   * Found by refunding the same order twice: Stripe's idempotency key
   * correctly moved the money once, and we correctly wrote the entry
   * TWICE - same refund id, two lines in a log that cannot be edited,
   * and a reader who concludes twice the money left.
   *
   * Stripe is the source of truth for whether the money moved, and it
   * says so by replaying the SAME refund id. So the id is the thing to
   * check, after the call rather than before it: asking Stripe again is
   * free and safe, writing history twice is neither.
   *
   * This is the same rule the revoke above already follows - nothing
   * moved, so nothing is recorded. It was missing here only because the
   * refund looks like it succeeded, and the second time it has.
   */
  const recent = await audit(db).list({
    subject: { type: 'order', id: order.id },
    limit: 50,
  });

  const alreadyRecorded = (recent.events as AuditEventRow[]).some(
    (event) =>
      event.action === 'order.refunded' &&
      event.details?.stripeRefundId === refund.id,
  );

  if (alreadyRecorded) {
    return {
      error:
        `That order was already refunded (${refund.id}). Stripe sent the ` +
        `money back once; nothing further has happened.`,
    };
  }

  await audit(db).record({
    actor: { id: staff.id, email: staff.email, role: staff.role },
    action: 'order.refunded',
    subject: { type: 'order', id: order.id },
    summary:
      `${amountCents === undefined ? 'Refunded' : 'Partially refunded'} ${formatMoney(refund.amountCents, order.currency)} to ` +
      `${order.email}: ${reason}`,
    details: {
      reason,
      orderEmail: order.email,
      amountCents: refund.amountCents,
      currency: order.currency,
      stripeRefundId: refund.id,
      stripeRefundStatus: refund.status,
    },
  });

  revalidatePath('/admin/orders');

  return {
    done:
      `${amountCents === undefined ? 'Refund' : 'Partial refund'} of ${formatMoney(refund.amountCents, order.currency)} sent to ` +
      `Stripe (${refund.status}). The order and their access update when ` +
      `Stripe confirms it, usually within seconds.`,
  };
}

const PRODUCT_STATUSES = ['draft', 'published', 'archived'] as const;
type ProductStatus = (typeof PRODUCT_STATUSES)[number];

function isProductStatus(value: unknown): value is ProductStatus {
  return (
    typeof value === 'string' &&
    (PRODUCT_STATUSES as readonly string[]).includes(value)
  );
}

/**
 * Put a workbook on sale, or take it off.
 *
 * `editor` and above. Support fixes individual customers; nobody
 * handling a ticket should be one misclick from unpublishing the shop.
 */
export async function setProductStatusAction(
  _previous: AdminFormState,
  formData: FormData,
): Promise<AdminFormState> {
  const staff = await requireEditor();

  const slug = text(formData.get('slug'));
  const status = formData.get('status');

  if (slug === '' || !isProductStatus(status)) {
    return {
      error: 'That change was missing something; reload and try again.',
    };
  }

  const db = getDb();
  const repository = createAdminProductsRepository(db);
  const product = await repository.detail(slug);

  if (!product) {
    return { error: `No workbook with the slug ${slug}.` };
  }

  if (product.status === status) {
    /* Nothing moved, so nothing is recorded - the same rule the revoke
       and the refund follow. */
    return { error: `${product.title} is already ${status}.` };
  }

  /*
   * Publishing something nobody can download.
   *
   * A published product with no current version can be bought and not
   * delivered, which is the worst state in the shop: the customer pays,
   * gets nothing, and the first anybody hears of it is an email. Stopped
   * here rather than explained afterwards.
   */
  if (status === 'published' && !product.hasCurrentVersion) {
    return {
      error:
        `${product.title} has no current version, so publishing it would ` +
        'put something on sale that cannot be delivered. Publish a file ' +
        'first, or promote an existing version.',
    };
  }

  const before = product.status;
  await repository.setStatus(product.id, status);

  await audit(db).record({
    actor: { id: staff.id, email: staff.email, role: staff.role },
    action: 'product.updated',
    subject: { type: 'product', id: product.id },
    summary: `Moved ${product.title} from ${before} to ${status}`,
    details: { productSlug: product.slug, from: before, to: status },
  });

  revalidatePath('/admin/products');
  /* The storefront caches these pages, so the change has to reach them
     too or staff will reasonably believe it did not work. */
  revalidatePath('/shop');
  revalidatePath(`/products/${product.slug}`);

  return { done: `${product.title} is now ${status}.` };
}

/**
 * Change which file a buyer receives.
 *
 * Not a publish: nothing new is uploaded, an existing version simply
 * becomes the one downloads serve. Usually used to undo a bad release
 * by pointing back at the previous file, which is exactly when nobody
 * wants to be fighting a CLI.
 */
export async function promoteVersionAction(
  _previous: AdminFormState,
  formData: FormData,
): Promise<AdminFormState> {
  const staff = await requireEditor();

  const slug = text(formData.get('slug'));
  const versionId = text(formData.get('versionId'));

  if (slug === '' || versionId === '') {
    return {
      error: 'That change was missing something; reload and try again.',
    };
  }

  const db = getDb();
  const repository = createAdminProductsRepository(db);
  const product = await repository.detail(slug);

  if (!product) {
    return { error: `No workbook with the slug ${slug}.` };
  }

  const version = product.versions.find((row) => row.id === versionId);

  if (!version) {
    return { error: 'That version does not belong to this workbook.' };
  }

  if (version.isCurrent) {
    return { error: `${version.versionLabel} is already the current version.` };
  }

  const was = product.versions.find((row) => row.isCurrent);
  const promoted = await repository.makeVersionCurrent(product.id, versionId);

  if (promoted === 0) {
    return { error: 'Nothing changed; reload and try again.' };
  }

  await audit(db).record({
    actor: { id: staff.id, email: staff.email, role: staff.role },
    action: 'version.promoted',
    subject: { type: 'version', id: versionId },
    summary:
      `Made ${version.versionLabel} the current version of ${product.title}` +
      (was ? `, replacing ${was.versionLabel}` : ''),
    details: {
      productSlug: product.slug,
      versionLabel: version.versionLabel,
      replaced: was?.versionLabel ?? null,
    },
  });

  revalidatePath('/admin/products');
  revalidatePath(`/products/${product.slug}`);

  return {
    done: `${version.versionLabel} is now what buyers of ${product.title} get.`,
  };
}

/**
 * Change somebody's role.
 *
 * `requireAdmin` is the floor rather than the whole check: what an admin
 * may actually do from here is decided by checkRoleChange, which knows
 * about ranks, own accounts and the last owner. Support cannot reach
 * this at all - handing out access is not remediation.
 *
 * The order below is deliberate and is the same order the refund
 * follows: establish who is asking, read the current truth, apply the
 * policy to that truth, write conditionally on it still being true, and
 * only record once a row has actually moved.
 */
export async function setMemberRoleAction(
  _previous: AdminFormState,
  formData: FormData,
): Promise<AdminFormState> {
  const staff = await requireAdmin();

  const email = text(formData.get('email'));
  const nextRole = formData.get('nextRole');

  if (email === '' || !isUserRole(nextRole)) {
    return {
      error: 'That change was missing something; reload and try again.',
    };
  }

  const db = getDb();
  const members = createMembersRepository(db);
  const member = await members.findByEmail(email);

  if (!member) {
    return { error: `No account with the email ${email}.` };
  }

  if (!isUserRole(member.role)) {
    /*
     * A role we cannot rank is one we cannot reason about, so we refuse
     * rather than guess. roles.ts makes the same call for the same
     * reason: a widened column or an older build can put a string here
     * that this code has never heard of.
     */
    return {
      error:
        `${member.email} has the role "${member.role}", which this build ` +
        'does not recognise. A person with database access has to look.',
    };
  }

  /*
   * Counted now, not earlier, and used by the policy rather than by
   * this function: the number it must not be wrong about is one.
   */
  const ownerCount = await members.countOwners();

  const verdict = checkRoleChange({
    actor: { id: staff.id, role: staff.role },
    target: { id: member.id, role: member.role },
    nextRole,
    ownerCount,
  });

  if (!verdict.ok) {
    return { error: verdict.message };
  }

  const moved = await members.setRole({
    userId: member.id,
    nextRole,
    expecting: member.role,
  });

  /*
   * Somebody else changed this person between our read and our write,
   * so the decision that was approved is not the one that would land.
   * Nothing moved, so nothing is recorded - and the person is told to
   * look again rather than being shown a success for a change that did
   * not happen.
   */
  if (moved === 0) {
    return {
      error:
        'Their role changed while you were looking at it. Reload and ' +
        'check before trying again.',
    };
  }

  await audit(db).record({
    actor: { id: staff.id, email: staff.email, role: staff.role },
    action: 'user.role-changed',
    subject: { type: 'user', id: member.id },
    summary: `Changed ${member.email} from ${member.role} to ${nextRole}`,
    details: {
      memberEmail: member.email,
      from: member.role,
      to: nextRole,
      ownerCountBefore: ownerCount,
    },
  });

  revalidatePath('/admin/members');
  revalidatePath('/admin');

  return { done: `${member.email} is now ${nextRole}.` };
}

/**
 * Save a workbook's story.
 *
 * The editor posts the whole story as one JSON field. It is parsed here
 * with the same schema the storefront reads it back through, because
 * this is a jsonb column and the only thing standing between a typo in
 * a client and a product page that throws is this parse. A story that
 * does not validate is refused outright rather than half-written.
 *
 * The form carries `blocks`; the older Markdown form carried
 * `descriptionMd`. Whichever is present is the one that is written, and
 * neither erases the other - the Markdown is still what the store shows
 * for a workbook nobody has moved across yet.
 */
export async function saveProductStoryAction(
  _previous: AdminFormState,
  formData: FormData,
): Promise<AdminFormState> {
  await requireEditor();
  const id = text(formData.get('id'));
  const slug = text(formData.get('slug'));
  if (!id || !slug) return { error: 'This workbook could not be identified.' };

  const raw = formData.get('blocks');
  let blocks: StoryBlock[] | undefined;
  if (typeof raw === 'string') {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return { error: 'The story could not be read. Please reload the page.' };
    }
    const checked = storySchema.safeParse(parsed);
    if (!checked.success)
      return { error: 'That story has a block the shop does not recognise.' };
    blocks = checked.data;
  }

  /* Only sent by the old Markdown form. Absent means "leave it". */
  const hasMarkdown = formData.has('descriptionMd');
  const descriptionMd = text(formData.get('descriptionMd')).trim();
  if (hasMarkdown && descriptionMd.length > 30000)
    return { error: 'Keep the product story under 30,000 characters.' };

  if (blocks === undefined && !hasMarkdown)
    return { error: 'There was nothing to save.' };

  try {
    await createAdminProductsRepository(getDb()).updateStory(id, {
      ...(hasMarkdown ? { descriptionMd: descriptionMd || null } : {}),
      ...(blocks === undefined ? {} : { storyBlocks: blocks }),
    });
    revalidatePath(`/admin/products/${slug}`);
    /* The canonical page. /workbooks/<slug> only redirects here, and
       revalidating a redirect leaves the real page cached as it was. */
    revalidatePath(`/products/${slug}`);
    return { done: 'Product story saved.' };
  } catch {
    return { error: 'Could not save the product story. Please try again.' };
  }
}

/**
 * Save the three commerce fields the catalogue's side panel edits:
 * price, download limit, and whether members read it included.
 *
 * Narrow on purpose. The panel shows three fields, so it writes three
 * fields; a save that also carried the title and slug would let a stale
 * tab overwrite an edit somebody else made a minute ago to a field this
 * screen never displayed.
 */
/**
 * A free product has no price row, so an empty box means free rather
 * than zero. Parsed in cents from the start: 29.1 * 100 is 2909.99… in
 * binary floating point, and Math.round after the multiply is the
 * difference between charging $29.10 and charging $29.09.
 *
 * Two screens post prices - the workbook's own Details tab and the
 * catalogue's side panel - and a second copy of this arithmetic would be
 * a second way to round somebody's money.
 */
function parsePriceCents(
  raw: string,
): { cents: number | null } | { error: string } {
  if (raw === '') return { cents: null };

  const parsed = Number(raw);

  if (!Number.isFinite(parsed) || parsed < 0)
    return { error: 'That price is not a number.' };

  const cents = Math.round(parsed * 100);

  if (cents > 100_000_00)
    return { error: 'That price looks like a typo. Check it and retry.' };

  return { cents };
}

/** Empty means no limit, which is not the same as a limit of zero. */
function parseDownloadLimit(
  raw: string,
): { limit: number | null } | { error: string } {
  if (raw === '') return { limit: null };

  const parsed = Number(raw);

  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 1000)
    return { error: 'The download limit must be a whole number, 1 to 1000.' };

  return { limit: parsed };
}

export async function updateProductCommerceAction(
  _previous: AdminFormState,
  formData: FormData,
): Promise<AdminFormState> {
  const staff = await requireEditor();

  const slug = text(formData.get('slug'));
  const priceRaw = text(formData.get('price')).replace(/[$,\s]/g, '');
  const limitRaw = text(formData.get('downloadLimit')).trim();
  const membersIncluded = formData.get('membersIncluded') === 'on';

  /*
   * Only the workbook's own Details tab offers this, so a form that does
   * not carry the marker leaves stamping as it was. An unchecked box and
   * a field that was never rendered are the same absence in a FormData,
   * and treating them alike would switch stamping off for every workbook
   * edited from the catalogue's side panel.
   */
  const stampDownloads = formData.has('stampSubmitted')
    ? formData.get('stampDownloads') === 'on'
    : undefined;

  if (slug === '') {
    return {
      error: 'That change was missing something; reload and try again.',
    };
  }

  const db = getDb();
  const repository = createAdminProductsRepository(db);
  const product = await repository.detail(slug);

  if (!product) return { error: `No workbook with the slug ${slug}.` };

  const price = parsePriceCents(priceRaw);

  if ('error' in price) return { error: price.error };

  const limit = parseDownloadLimit(limitRaw);

  if ('error' in limit) return { error: limit.error };

  const amountCents = price.cents;
  const downloadLimit = limit.limit;

  await repository.updateCommerce(product.id, {
    amountCents,
    downloadLimit,
    membersIncluded,
    stampDownloads,
  });

  await audit(db).record({
    actor: { id: staff.id, email: staff.email, role: staff.role },
    action: 'product.updated',
    subject: { type: 'product', id: product.id },
    summary: `Updated price and delivery terms for ${product.title}`,
    details: {
      productSlug: product.slug,
      amountCents: { from: product.amountCents, to: amountCents },
      downloadLimit: { from: product.downloadLimit, to: downloadLimit },
      membersIncluded: { from: product.membersIncluded, to: membersIncluded },
      ...(stampDownloads === undefined
        ? {}
        : {
            stampDownloads: {
              from: product.stampDownloads,
              to: stampDownloads,
            },
          }),
    },
  });

  revalidatePath('/admin/products');
  revalidatePath(`/admin/products/${product.slug}`);
  revalidatePath('/shop');
  revalidatePath(`/products/${product.slug}`);

  return { done: `Saved ${product.title}.` };
}

/**
 * Take several workbooks off sale at once.
 *
 * The catalogue's selection bar exists for one real situation: a batch
 * went on sale with no files attached, and somebody needs them all down
 * now rather than eighteen times in a row.
 *
 * One transaction per product, not one for the lot. A single failure in
 * the middle would otherwise roll back the ones that already worked and
 * leave the person with no idea which state anything is in; this way the
 * ones that succeeded stay down and the report names the rest.
 */
export async function bulkUnpublishAction(
  _previous: AdminFormState,
  formData: FormData,
): Promise<AdminFormState> {
  const staff = await requireEditor();

  const slugs = formData
    .getAll('slug')
    .map((value) => text(value))
    .filter((value) => value !== '');

  if (slugs.length === 0) {
    return { error: 'Nothing was selected.' };
  }

  if (slugs.length > 100) {
    return { error: 'That is too many at once. Select 100 or fewer.' };
  }

  const db = getDb();
  const repository = createAdminProductsRepository(db);

  let changed = 0;
  const skipped: string[] = [];

  for (const slug of slugs) {
    const product = await repository.detail(slug);

    if (!product) {
      skipped.push(slug);
      continue;
    }

    if (product.status !== 'published') {
      /* Already down. Recording it would put a change in the audit log
         that did not happen. */
      continue;
    }

    await repository.setStatus(product.id, 'draft');
    changed += 1;

    await audit(db).record({
      actor: { id: staff.id, email: staff.email, role: staff.role },
      action: 'product.updated',
      subject: { type: 'product', id: product.id },
      summary: `Took ${product.title} off sale`,
      details: { productSlug: product.slug, from: 'published', to: 'draft' },
    });

    revalidatePath(`/products/${product.slug}`);
  }

  revalidatePath('/admin/products');
  revalidatePath('/shop');

  if (changed === 0) {
    return { error: 'None of those were on sale, so nothing changed.' };
  }

  const tail =
    skipped.length > 0 ? ` ${skipped.length} could not be found.` : '';

  return {
    done: `Took ${changed} workbook${changed === 1 ? '' : 's'} off sale.${tail}`,
  };
}

/**
 * The Details tab's one save.
 *
 * The design puts a single "Save changes" in the page header rather than
 * a button on each card, so one submit has to carry both the product's
 * details and its commerce terms. That is why this exists alongside the
 * two narrower actions: the catalogue's side panel still posts commerce
 * on its own, and the create form still posts details on their own.
 *
 * The two halves go to two repository methods on purpose. Price is
 * append-only - a new row, the old one deactivated, so a refund can
 * still find what somebody actually paid - and updateDetails has no
 * business touching it.
 */
export async function saveProductTabAction(
  _previous: AdminFormState,
  formData: FormData,
): Promise<AdminFormState> {
  const staff = await requireEditor();

  /*
   * The slug is editable on this form, so the row is found by the slug
   * it had when the page was drawn, not the one in the box.
   */
  const currentSlug = text(formData.get('currentSlug'));
  const title = text(formData.get('title')).trim();
  const slug = text(formData.get('slug')).trim();
  const subtitle = text(formData.get('subtitle')).trim() || null;
  const levelValue = text(formData.get('level'));
  const trackId = text(formData.get('trackId')) || null;

  const membersIncluded = formData.get('membersIncluded') === 'on';
  const stampDownloads = formData.get('stampDownloads') === 'on';

  if (currentSlug === '' || title === '' || slug === '' || !isLevel(levelValue))
    return {
      error: 'That change was missing something; reload and try again.',
    };

  const level: Level = levelValue;

  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug))
    return {
      error: 'The web address can use lowercase letters, numbers and dashes.',
    };

  const price = parsePriceCents(
    text(formData.get('price')).replace(/[$,\s]/g, ''),
  );

  if ('error' in price) return { error: price.error };

  const limit = parseDownloadLimit(text(formData.get('downloadLimit')).trim());

  if ('error' in limit) return { error: limit.error };

  const db = getDb();
  const repository = createAdminProductsRepository(db);
  const product = await repository.detail(currentSlug);

  if (!product) return { error: `No workbook with the slug ${currentSlug}.` };

  /*
   * Two workbooks cannot share a web address, and the database is what
   * says so. Without this the second one gets a raw constraint error
   * and the error boundary, rather than being told which field is the
   * problem.
   */
  try {
    await repository.updateDetails(product.id, {
      title,
      slug,
      subtitle,
      level,
      trackId,
    });

    await repository.updateCommerce(product.id, {
      amountCents: price.cents,
      downloadLimit: limit.limit,
      membersIncluded,
      stampDownloads,
    });
  } catch (error) {
    return {
      error:
        error instanceof Error && error.message.includes('unique')
          ? 'That web address is already in use by another workbook.'
          : 'Could not save this workbook.',
    };
  }

  await audit(db).record({
    actor: { id: staff.id, email: staff.email, role: staff.role },
    action: 'product.updated',
    subject: { type: 'product', id: product.id },
    summary: `Updated ${product.title}`,
    details: {
      productSlug: product.slug,
      title: { from: product.title, to: title },
      slug: { from: product.slug, to: slug },
      subtitle: { from: product.subtitle, to: subtitle },
      level: { from: product.level, to: level },
      trackId: { from: product.trackId, to: trackId },
      amountCents: { from: product.amountCents, to: price.cents },
      downloadLimit: { from: product.downloadLimit, to: limit.limit },
      membersIncluded: { from: product.membersIncluded, to: membersIncluded },
      stampDownloads: { from: product.stampDownloads, to: stampDownloads },
    },
  });

  revalidatePath('/admin/products');
  revalidatePath(`/admin/products/${product.slug}`);
  revalidatePath('/shop');
  revalidatePath(`/products/${product.slug}`);

  /* A renamed workbook answers on a new address; the old one is gone. */
  if (slug !== product.slug) {
    revalidatePath(`/admin/products/${slug}`);
    revalidatePath(`/products/${slug}`);
    return { redirect: `/admin/products/${slug}?tab=details`, done: 'Saved.' };
  }

  return { done: `Saved ${title}.` };
}

/**
 * The three things staff do to a file once it is uploaded.
 *
 * Actions rather than routes: none of them carries bytes, so none needs
 * upload progress, and a Server Action keeps the list on the Files tab
 * re-rendering from the server rather than from what the browser hopes
 * happened.
 *
 * Each re-checks the role, like everything else here: a Server Action is
 * a POST endpoint reachable by anyone who can craft the request, and the
 * page that draws the button is not in the path.
 */
async function fileAndProduct(fileId: string) {
  const db = getDb();
  const files = createVersionFilesRepository(db);
  const file = await files.byId(fileId);

  if (!file) return null;

  /*
   * The product is reached through the release, not taken from the
   * form. A caller who could name both would be choosing which
   * workbook's audit log their change appears in.
   */
  const [owner] = await db
    .select({ id: products.id, slug: products.slug, title: products.title })
    .from(products)
    .innerJoin(productVersions, eq(productVersions.productId, products.id))
    .where(eq(productVersions.id, file.versionId))
    .limit(1);

  if (!owner) return null;

  return { db, files, file, product: owner };
}

/** Take one extra off a release. The workbook itself is refused. */
export async function removeVersionFileAction(
  _previous: AdminFormState,
  formData: FormData,
): Promise<AdminFormState> {
  const staff = await requireEditor();

  const found = await fileAndProduct(text(formData.get('fileId')));

  if (!found) return { error: 'That file is no longer there.' };

  const { db, files, file, product } = found;

  try {
    await files.remove(file.id);
  } catch (error) {
    return {
      error:
        error instanceof VersionFileError
          ? error.message
          : 'Could not remove that file.',
    };
  }

  /*
   * The object is deliberately left in the bucket. A removed row can be
   * put back by hand; bytes that have been deleted cannot, and a file
   * taken off by mistake is the likeliest reason anybody asks.
   */
  await audit(db).record({
    actor: { id: staff.id, email: staff.email, role: staff.role },
    action: 'product.updated',
    subject: { type: 'product', id: product.id },
    summary: `Removed "${file.label || file.filename}" from ${product.title}`,
    details: {
      productSlug: product.slug,
      fileId: file.id,
      filename: file.filename,
      storageKey: file.storageKey,
      storageObjectKept: true,
    },
  });

  revalidatePath(`/admin/products/${product.slug}`);
  revalidatePath(`/products/${product.slug}`);

  return { done: `Removed ${file.label || file.filename}.` };
}

/** Whether members reading online get this file, or only buyers. */
export async function setVersionFileAudienceAction(
  _previous: AdminFormState,
  formData: FormData,
): Promise<AdminFormState> {
  const staff = await requireEditor();

  const audience =
    formData.get('audience') === 'buyers_only'
      ? 'buyers_only'
      : 'buyers_and_members';

  const found = await fileAndProduct(text(formData.get('fileId')));

  if (!found) return { error: 'That file is no longer there.' };

  const { db, files, file, product } = found;

  if (file.audience === audience) return {};

  await files.setAudience(file.id, audience);

  await audit(db).record({
    actor: { id: staff.id, email: staff.email, role: staff.role },
    action: 'product.updated',
    subject: { type: 'product', id: product.id },
    summary: `Changed who gets "${file.label || file.filename}" in ${product.title}`,
    details: {
      productSlug: product.slug,
      fileId: file.id,
      audience: { from: file.audience, to: audience },
    },
  });

  revalidatePath(`/admin/products/${product.slug}`);

  return { done: 'Saved.' };
}

/** The order buyers receive them in. */
export async function reorderVersionFilesAction(
  _previous: AdminFormState,
  formData: FormData,
): Promise<AdminFormState> {
  await requireEditor();

  /*
   * The whole order, every time, rather than "move this one up". The
   * repository checks the list against the release, so a stale page
   * cannot renumber half of it - which is what a single-step move would
   * do if the list had changed underneath.
   */
  const ids = text(formData.get('order'))
    .split(',')
    .map((id) => id.trim())
    .filter((id) => id !== '');

  if (ids.length === 0) return {};

  const found = await fileAndProduct(ids[0] as string);

  if (!found) return { error: 'Those files are no longer there.' };

  const { files, file, product } = found;

  try {
    await files.reorder(file.versionId, ids);
  } catch (error) {
    return {
      error:
        error instanceof VersionFileError
          ? error.message
          : 'Could not change that order.',
    };
  }

  revalidatePath(`/admin/products/${product.slug}`);
  revalidatePath(`/products/${product.slug}`);

  return { done: 'Order saved.' };
}

/* ---------------------------------------------------------------- */
/* Free bonuses                                                      */
/* ---------------------------------------------------------------- */

/**
 * The workbook a bonus action is about, found by slug.
 *
 * Every action below re-checks the role and re-reads the product, for
 * the reason at the top of this file: these are POST endpoints, and the
 * tab that draws the buttons is not in the path.
 */
async function bonusesFor(slug: string) {
  const db = getDb();

  const [product] = await db
    .select({ id: products.id, slug: products.slug, title: products.title })
    .from(products)
    .where(eq(products.slug, slug))
    .limit(1);

  if (!product) return null;

  return { db, product, bonuses: createBonusesRepository(db) };
}

function afterBonusChange(slug: string): void {
  revalidatePath(`/admin/products/${slug}`);
  revalidatePath(`/products/${slug}`);
}

/**
 * The switches above the list.
 *
 * Each one is read as "leave it alone" unless the form carried it,
 * which is what lets a single toggle post by itself. An unchecked box
 * sends nothing at all, so each toggle also posts a hidden marker
 * saying it was on the form - otherwise "off" and "not on this form"
 * would be the same absence.
 */
export async function saveBonusSettingsAction(
  _previous: AdminFormState,
  formData: FormData,
): Promise<AdminFormState> {
  await requireEditor();

  const found = await bonusesFor(text(formData.get('slug')));

  if (!found) return { error: 'That workbook is no longer there.' };

  const submitted = (name: string) => formData.get(`${name}Submitted`) !== null;
  const checked = (name: string) => formData.get(name) !== null;

  const values: Parameters<typeof found.bonuses.saveSettings>[1] = {};

  if (submitted('enabled')) values.enabled = checked('enabled');
  if (submitted('showWorth')) values.showWorth = checked('showWorth');
  if (submitted('revokeOnRefund')) {
    values.revokeOnRefund = checked('revokeOnRefund');
  }

  const audience = formData.get('audience');

  if (audience === 'buyers_only' || audience === 'buyers_and_members') {
    values.audience = audience;
  }

  if (submitted('endsAt')) {
    const raw = text(formData.get('endsAt'));

    if (raw === '') {
      values.endsAt = null;
    } else {
      const when = new Date(raw);

      if (Number.isNaN(when.getTime())) {
        return { error: 'That end date is not a date.' };
      }

      values.endsAt = when;
    }
  }

  await found.bonuses.saveSettings(found.product.id, values);

  afterBonusChange(found.product.slug);

  return { done: 'Saved.' };
}

/** Hang an ebook from the library on this workbook. */
export async function addBonusEbookAction(
  _previous: AdminFormState,
  formData: FormData,
): Promise<AdminFormState> {
  const staff = await requireEditor();

  const found = await bonusesFor(text(formData.get('slug')));

  if (!found) return { error: 'That workbook is no longer there.' };

  const ebookId = text(formData.get('ebookId'));

  if (ebookId === '') return { error: 'Choose an ebook.' };

  try {
    await found.bonuses.attachEbook(found.product.id, ebookId);
  } catch (error) {
    return {
      error:
        error instanceof BonusError
          ? error.message
          : 'That ebook is already a bonus on this workbook.',
    };
  }

  await audit(found.db).record({
    actor: { id: staff.id, email: staff.email, role: staff.role },
    action: 'product.updated',
    subject: { type: 'product', id: found.product.id },
    summary: `Added a free bonus to ${found.product.title}`,
    details: { productSlug: found.product.slug, bonusEbookId: ebookId },
  });

  afterBonusChange(found.product.slug);

  return { done: 'Added.' };
}

/** Give another workbook away with this one. */
export async function addBonusWorkbookAction(
  _previous: AdminFormState,
  formData: FormData,
): Promise<AdminFormState> {
  const staff = await requireEditor();

  const found = await bonusesFor(text(formData.get('slug')));

  if (!found) return { error: 'That workbook is no longer there.' };

  const giftId = text(formData.get('bonusProductId'));

  if (giftId === '') return { error: 'Choose a workbook.' };

  try {
    await found.bonuses.attachProduct(found.product.id, giftId);
  } catch (error) {
    return {
      error:
        error instanceof BonusError
          ? error.message
          : 'That workbook is already a bonus on this one.',
    };
  }

  await audit(found.db).record({
    actor: { id: staff.id, email: staff.email, role: staff.role },
    action: 'product.updated',
    subject: { type: 'product', id: found.product.id },
    summary: `Gave a workbook away free with ${found.product.title}`,
    details: { productSlug: found.product.slug, bonusProductId: giftId },
  });

  afterBonusChange(found.product.slug);

  return { done: 'Added.' };
}

/**
 * Take a bonus off this workbook.
 *
 * The ebook stays in the library. Removing it from one workbook must
 * not destroy something two others are giving away.
 */
export async function removeBonusAction(
  _previous: AdminFormState,
  formData: FormData,
): Promise<AdminFormState> {
  const staff = await requireEditor();

  const found = await bonusesFor(text(formData.get('slug')));

  if (!found) return { error: 'That workbook is no longer there.' };

  const bonusId = text(formData.get('bonusId'));

  try {
    await found.bonuses.detach(found.product.id, bonusId);
  } catch (error) {
    return {
      error:
        error instanceof BonusError
          ? error.message
          : 'Could not remove that bonus.',
    };
  }

  await audit(found.db).record({
    actor: { id: staff.id, email: staff.email, role: staff.role },
    action: 'product.updated',
    subject: { type: 'product', id: found.product.id },
    summary: `Removed a free bonus from ${found.product.title}`,
    details: {
      productSlug: found.product.slug,
      bonusId,
      ebookKeptInLibrary: true,
    },
  });

  afterBonusChange(found.product.slug);

  return { done: 'Removed.' };
}

/** The order buyers see. Every bonus is named, or none is moved. */
export async function reorderBonusesAction(
  _previous: AdminFormState,
  formData: FormData,
): Promise<AdminFormState> {
  await requireEditor();

  const found = await bonusesFor(text(formData.get('slug')));

  if (!found) return { error: 'That workbook is no longer there.' };

  const ordered = text(formData.get('order')).split(',').filter(Boolean);

  try {
    await found.bonuses.reorder(found.product.id, ordered);
  } catch (error) {
    return {
      error:
        error instanceof BonusError
          ? error.message
          : 'Could not change the order.',
    };
  }

  afterBonusChange(found.product.slug);

  return { done: 'Reordered.' };
}

/**
 * Edit one library ebook - and so every workbook that gives it away.
 *
 * An empty worth field means "not priced yet", which is a real state
 * the design draws in red, not a zero.
 */
export async function saveBonusEbookAction(
  _previous: AdminFormState,
  formData: FormData,
): Promise<AdminFormState> {
  const staff = await requireEditor();

  const found = await bonusesFor(text(formData.get('slug')));

  if (!found) return { error: 'That workbook is no longer there.' };

  const ebookId = text(formData.get('ebookId'));

  if (ebookId === '') return { error: 'That bonus is no longer there.' };

  const title = text(formData.get('title')).trim();

  if (title === '') return { error: 'Give the ebook a title.' };

  const oneLiner = text(formData.get('oneLiner')).trim();

  if (oneLiner.length > 90) {
    return { error: 'Keep the line to 90 characters.' };
  }

  const rawWorth = text(formData.get('worth')).trim();
  let worthCents: number | null = null;

  if (rawWorth !== '') {
    const parsed = parsePriceCents(rawWorth);

    if ('error' in parsed) return { error: parsed.error };

    worthCents = parsed.cents;
  }

  await found.bonuses.updateEbook(ebookId, { title, oneLiner, worthCents });

  await audit(found.db).record({
    actor: { id: staff.id, email: staff.email, role: staff.role },
    action: 'product.updated',
    subject: { type: 'product', id: found.product.id },
    summary: `Edited the free bonus "${title}"`,
    details: { productSlug: found.product.slug, bonusEbookId: ebookId },
  });

  afterBonusChange(found.product.slug);

  return { done: 'Saved.' };
}
