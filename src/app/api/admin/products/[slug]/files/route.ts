/**
 * files/route.ts
 * Adds one extra PDF to a workbook's current release.
 * Called by: the Files tab's "Add another PDF" slot.
 *
 * A route rather than a Server Action because the browser needs upload
 * progress, and only XMLHttpRequest reports it - the same reason the
 * release and thumbnail uploads are routes.
 *
 * The order here is deliberate and matches the release upload's: the
 * bytes go to the bucket and are confirmed to be there BEFORE the row is
 * written. A row pointing at an object that is not there is a file the
 * Files tab lists and nobody can open; an object with no row is waste
 * nobody sees. Of the two, the waste is the better failure.
 */
import { getDb } from '@/db';
import { requireEditor } from '@/features/admin/server/guard';
import { createAdminProductsRepository } from '@/features/admin/server/products';
import { audit } from '@/features/audit/server';
import { versionExtraKey } from '@/features/storage';
import { storage, storageIsConfigured } from '@/features/storage/server';
import { versionsRepository } from '@/features/versions/server';
import { createVersionFilesRepository } from '@/features/versions/server/version-files.repository';

/** The release upload's own ceiling, for the same reasons. */
const MAX_BYTES = 200 * 1024 * 1024;

/** Long enough to say what a file is, short enough to read in a row. */
const MAX_LABEL = 80;

function bad(status: number, error: string): Response {
  return Response.json({ error }, { status });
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
  const label = String(form.get('label') ?? '').trim();
  const audience =
    form.get('audience') === 'buyers_only'
      ? 'buyers_only'
      : 'buyers_and_members';

  if (!(file instanceof File) || file.size === 0) {
    return bad(400, 'Choose a PDF to add.');
  }

  if (file.size > MAX_BYTES) {
    return bad(413, 'Files must be 200 MB or smaller.');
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
    return bad(415, 'Extra files have to be PDFs.');
  }

  if (label === '') {
    return bad(400, 'Give the file a name buyers will understand.');
  }

  if (label.length > MAX_LABEL) {
    return bad(400, `Keep the name under ${MAX_LABEL} characters.`);
  }

  const db = getDb();
  const products = createAdminProductsRepository(db);
  const product = await products.detail(slug);

  if (!product) return bad(404, 'Product not found.');

  const version = await versionsRepository(db).findCurrent(product.id);

  /*
   * Extras belong to a release, so there has to be one. Asked for in
   * words, because "upload the workbook first" is something staff can
   * act on and a foreign-key error is not.
   */
  if (!version) {
    return bad(
      409,
      'Upload the main workbook first - extras are added to a release.',
    );
  }

  const files = createVersionFilesRepository(db);

  /*
   * The id is minted here so the storage key can carry it. The key has
   * to be stable for the life of the file, and a label can be edited.
   */
  const fileId = crypto.randomUUID();
  const key = versionExtraKey({
    productId: product.id,
    versionId: version.id,
    fileId,
  });

  const body = new Uint8Array(await file.arrayBuffer());

  await storage().put({ key, body, contentType: 'application/pdf' });

  if (!(await storage().exists(key))) {
    return bad(502, 'The upload reported success and the object is not there.');
  }

  const added = await files.addExtra({
    id: fileId,
    versionId: version.id,
    label,
    storageKey: key,
    filename: file.name,
    fileSizeBytes: body.length,
    audience,
  });

  await audit(db).record({
    actor: { id: staff.id, email: staff.email, role: staff.role },
    action: 'product.updated',
    subject: { type: 'product', id: product.id },
    summary: `Added "${label}" to ${product.title}`,
    details: {
      productSlug: product.slug,
      versionId: version.id,
      fileId: added.id,
      filename: file.name,
      fileSizeBytes: body.length,
      audience,
    },
  });

  return Response.json({ status: 'ready', id: added.id });
}
