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
import { revalidatePath } from 'next/cache';
import { getDb } from '@/db';
import { audit } from '@/features/audit/server';
import { createProductsForDownloads } from '@/features/downloads/server/products.lookup';
import { createEntitlementsRepository } from '@/features/entitlements/server/entitlements.repository';
import { createEntitlementsService } from '@/features/entitlements/server/entitlements.service';
import { requireStaff } from './server/guard';
import { createMembersRepository } from './server/members';

export interface AdminFormState {
  error?: string | undefined;
  done?: string | undefined;
}

const ACCESS_LEVELS = ['download', 'read_online'] as const;
type Access = (typeof ACCESS_LEVELS)[number];

function isAccess(value: unknown): value is Access {
  return (
    typeof value === 'string' &&
    (ACCESS_LEVELS as readonly string[]).includes(value)
  );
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

  revalidatePath('/admin/members');

  return { done: `${access} access to ${product.title} revoked.` };
}
