/**
 * bonuses/route.ts
 * Uploads a new free bonus ebook and hangs it on this workbook.
 * Called by: the Free bonuses tab's "Upload a new ebook" card.
 *
 * A route rather than a Server Action because the browser needs upload
 * progress, and only XMLHttpRequest reports it - the same reason the
 * release, thumbnail and extra-file uploads are routes.
 *
 * Same order as those: the bytes go to the bucket and are confirmed to
 * be there BEFORE any row is written. A row pointing at an object that
 * is not there is a bonus the store promises and nobody can open; an
 * object with no row is waste nobody sees.
 *
 * Two rows, in one transaction's worth of intent: the ebook joins the
 * library, then it is attached to this workbook. The library row is the
 * durable one - it outlives this workbook's interest in it, which is
 * what "reuse one you've added before" depends on.
 */
import { getDb } from '@/db';
import { requireEditor } from '@/features/admin/server/guard';
import { createAdminProductsRepository } from '@/features/admin/server/products';
import { audit } from '@/features/audit/server';
import { createBonusesRepository } from '@/features/bonuses/server/bonuses.repository';
import { bonusEbookKey } from '@/features/storage';
import { storage, storageIsConfigured } from '@/features/storage/server';

/** The release upload's own ceiling, and what the design promises. */
const MAX_BYTES = 200 * 1024 * 1024;

/** Long enough to name an ebook, short enough to read in a row. */
const MAX_TITLE = 80;

/** The design caps the one-liner at 90 and counts up to it. */
const MAX_ONE_LINER = 90;

function bad(status: number, error: string): Response {
  return Response.json({ error }, { status });
}

/**
 * Dollars to cents, or null for "not priced yet".
 *
 * Empty is a real answer here, not a mistake: the design draws an
 * unpriced bonus in red, warns that the total will not show on the
 * store until it has one, and still lets staff save it.
 */
function parseWorth(raw: string): { cents: number | null } | { error: string } {
  const trimmed = raw.trim().replace(/^\$/, '');

  if (trimmed === '') return { cents: null };

  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) {
    return { error: 'Write the worth as a number, like 19 or 19.99.' };
  }

  return { cents: Math.round(Number(trimmed) * 100) };
}

export async function POST(
  request: Request,
  context: { params: Promise<{ slug: string }> },
): Promise<Response> {
  const staff = await requireEditor();

  if (!storageIsConfigured()) {
    return bad(503, 'File storage is not configured on this deployment.');
  }

  const { slug } = await context.params;
  const form = await request.formData();
  const file = form.get('file');
  const title = String(form.get('title') ?? '').trim();
  const oneLiner = String(form.get('oneLiner') ?? '').trim();

  if (!(file instanceof File) || file.size === 0) {
    return bad(400, 'Choose a PDF to add.');
  }

  if (file.size > MAX_BYTES) {
    return bad(413, 'Ebooks must be 200 MB or smaller.');
  }

  /*
   * Both the declared type and the name. Either alone is a claim the
   * browser makes about bytes it has not inspected, and this file is
   * handed to pdf-lib for stamping later.
   */
  if (
    file.type !== 'application/pdf' ||
    !file.name.toLowerCase().endsWith('.pdf')
  ) {
    return bad(415, 'Bonus ebooks have to be PDFs.');
  }

  if (title === '') return bad(400, 'Give the ebook a title.');

  if (title.length > MAX_TITLE) {
    return bad(400, `Keep the title under ${MAX_TITLE} characters.`);
  }

  if (oneLiner.length > MAX_ONE_LINER) {
    return bad(400, `Keep the line to ${MAX_ONE_LINER} characters.`);
  }

  const worth = parseWorth(String(form.get('worth') ?? ''));

  if ('error' in worth) return bad(400, worth.error);

  const db = getDb();
  const product = await createAdminProductsRepository(db).detail(slug);

  if (!product) return bad(404, 'Product not found.');

  const bonuses = createBonusesRepository(db);

  /*
   * Minted here so the storage key can carry it. The key has to be
   * stable for the life of the ebook, and a title can be edited - and
   * letting the database choose would give an object a name that is not
   * the row's, which this project has already had happen once.
   */
  const ebookId = crypto.randomUUID();
  const key = bonusEbookKey({ ebookId });

  const body = new Uint8Array(await file.arrayBuffer());

  await storage().put({ key, body, contentType: 'application/pdf' });

  if (!(await storage().exists(key))) {
    return bad(502, 'The upload reported success and the object is not there.');
  }

  await bonuses.createEbook({
    id: ebookId,
    title,
    oneLiner,
    worthCents: worth.cents,
    storageKey: key,
    filename: file.name,
    fileSizeBytes: body.length,
  });

  await bonuses.attachEbook(product.id, ebookId);

  await audit(db).record({
    actor: { id: staff.id, email: staff.email, role: staff.role },
    action: 'product.updated',
    subject: { type: 'product', id: product.id },
    summary: `Added the free bonus "${title}" to ${product.title}`,
    details: {
      productSlug: product.slug,
      bonusEbookId: ebookId,
      filename: file.name,
      fileSizeBytes: body.length,
      worthCents: worth.cents,
    },
  });

  return Response.json({ status: 'ready', id: ebookId });
}
