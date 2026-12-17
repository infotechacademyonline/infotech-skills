/**
 * POST /api/admin/products/[slug]/versions
 * Upload a file and publish it as a version.
 * Called by: the upload form on /admin/products/[slug].
 *
 * WHY A ROUTE HANDLER AND NOT A SERVER ACTION. Server Actions cap the
 * request body at 1 MB by default (next.config serverActions.bodySizeLimit)
 * and the cap exists for good reasons - it is there to stop a stranger
 * posting a gigabyte at a form. Raising it globally would raise it for
 * every action in the application, including the ones a signed-out
 * visitor can reach. A route handler has no such limit, so the ceiling
 * can be set here, for this one authenticated endpoint, and nowhere else.
 *
 * WHAT THIS DOES AND DOES NOT DO. It validates, stores nothing itself,
 * writes a job row and returns. The slow part - rendering every page to
 * images, about two seconds each - runs behind the response. See
 * upload-worker.ts for why there is no queue and what that costs.
 */
import { getDb } from '@/db';
import { requireEditor } from '@/features/admin/server/guard';
import { createAdminProductsRepository } from '@/features/admin/server/products';
import { runUploadJob } from '@/features/versions/server/upload-worker';
import { createUploadsRepository } from '@/features/versions/server/uploads';

/**
 * The biggest file we will accept, in bytes.
 *
 * Checked against file.size BEFORE the bytes are read, so an oversized
 * upload costs us the headers and nothing else. Reading first and
 * measuring after would mean a 2 GB request is fully buffered into the
 * memory of a container with 512 MB before being refused - which is the
 * denial of service, not the protection against it.
 *
 * 200 MB is generous for a workbook and still far below what would hurt.
 */
const MAX_BYTES = 200 * 1024 * 1024;

function bad(status: number, error: string): Response {
  return Response.json({ error }, { status });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ slug: string }> },
): Promise<Response> {
  /*
   * Checked here, in the endpoint, and not only in the page that draws
   * the form. A route handler is a URL: it is reachable with curl by
   * anybody who knows it exists, whether or not they have ever seen the
   * panel. requireEditor throws its own redirect/404 for the signed-out
   * and the unauthorised, which is the same answer the pages give.
   */
  const staff = await requireEditor();

  const { slug } = await context.params;

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return bad(400, 'That upload was not readable. Try again.');
  }

  const file = form.get('file');
  const answerSheet = form.get('answerSheet');

  if (!(file instanceof File) || file.size === 0) {
    return bad(400, 'Choose a file to upload.');
  }

  if (
    answerSheet !== null &&
    (!(answerSheet instanceof File) || answerSheet.size === 0)
  ) {
    return bad(400, 'The answer-sheet file is empty or unreadable.');
  }

  if (file.size > MAX_BYTES) {
    return bad(
      413,
      `That file is ${(file.size / 1024 / 1024).toFixed(0)} MB. The limit is ` +
        `${MAX_BYTES / 1024 / 1024} MB.`,
    );
  }

  if (answerSheet instanceof File && answerSheet.size > MAX_BYTES) {
    return bad(
      413,
      `The answer sheet is ${(answerSheet.size / 1024 / 1024).toFixed(0)} MB. The limit is ` +
        `${MAX_BYTES / 1024 / 1024} MB.`,
    );
  }

  const versionLabel = String(form.get('versionLabel') ?? '').trim();

  if (versionLabel === '') {
    return bad(400, 'Give the version a label, even if it is only "1.0".');
  }

  const changelogRaw = String(form.get('changelog') ?? '').trim();
  const makeCurrent = form.get('makeCurrent') !== 'false';

  const db = getDb();
  const products = createAdminProductsRepository(db);
  const product = await products.detail(slug);

  if (!product) {
    return bad(404, `No workbook with the slug ${slug}.`);
  }

  if (product.includesAnswerSheet && !(answerSheet instanceof File)) {
    return bad(400, 'This product requires an answer-sheet PDF.');
  }

  const uploads = createUploadsRepository(db);

  /*
   * Sweep first, then ask. A container that died mid-render leaves a row
   * saying 'running' that nothing will ever finish, and without this the
   * product is locked out of uploads until somebody edits the database.
   */
  await uploads.failStale();

  if (await uploads.hasActive(product.id)) {
    return bad(
      409,
      'Something is already uploading for this workbook. Wait for it to ' +
        'finish, or reload to see where it got to.',
    );
  }

  const body = new Uint8Array(await file.arrayBuffer());
  const answerSheetBody =
    answerSheet instanceof File
      ? new Uint8Array(await answerSheet.arrayBuffer())
      : null;

  const jobId = await uploads.start({
    productId: product.id,
    actorId: staff.id,
    filename: file.name,
    answerSheetFilename: answerSheet instanceof File ? answerSheet.name : null,
    answerSheetFileSizeBytes: answerSheetBody?.length ?? null,
    fileSizeBytes: body.length,
    versionLabel,
    changelog: changelogRaw === '' ? null : changelogRaw,
    makeCurrent,
  });

  /*
   * Deliberately not awaited.
   *
   * This is the whole point of the job row: the response returns now and
   * the render carries on in this same long-lived container. `void` and
   * the catch are not decoration - an unhandled rejection from a floating
   * promise takes the whole Node process down by default, which would
   * turn one bad PDF into an outage.
   *
   * runUploadJob already records its own failures; this catch is for the
   * case where recording the failure is itself what failed.
   */
  void runUploadJob(db, uploads, {
    jobId,
    productSlug: slug,
    versionLabel,
    changelog: changelogRaw === '' ? null : changelogRaw,
    makeCurrent,
    body,
    filename: file.name,
    answerSheet:
      answerSheetBody && answerSheet instanceof File
        ? { body: answerSheetBody, filename: answerSheet.name }
        : null,
    actor: { id: staff.id, email: staff.email, role: staff.role },
  }).catch((error: unknown) => {
    console.error('upload job crashed outside its own handler', error);
  });

  /*
   * 202 Accepted, not 201 Created. Nothing is published yet, and saying
   * so in the status code is the difference between a client that polls
   * and one that assumes.
   */
  return Response.json({ jobId, status: 'queued' }, { status: 202 });
}

/**
 * What has been uploaded for this workbook lately, and how it went.
 *
 * Polled by the form while a render is running. Returns the last few
 * jobs rather than only the active one, so a failure stays on screen
 * after it finishes instead of vanishing the moment it stops running -
 * the message is the entire point of recording the failure.
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ slug: string }> },
): Promise<Response> {
  await requireEditor();

  const { slug } = await context.params;

  const db = getDb();
  const product = await createAdminProductsRepository(db).detail(slug);

  if (!product) {
    return bad(404, `No workbook with the slug ${slug}.`);
  }

  const uploads = createUploadsRepository(db);
  await uploads.failStale();

  return Response.json({ jobs: await uploads.listForProduct(product.id) });
}
