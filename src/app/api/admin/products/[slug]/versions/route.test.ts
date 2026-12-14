/**
 * route.test.ts
 * The upload endpoint's refusals.
 *
 * Weighted deliberately towards what it REJECTS. The happy path is
 * covered end to end by the versions service and its own tests; what is
 * only testable here is the endpoint's own judgement - that it refuses a
 * file too big to hold, an empty label, a workbook that does not exist,
 * and a second upload on top of one already running.
 *
 * The one that matters most is the oversized file, and the assertion is
 * not only "it returns 413". It is that `arrayBuffer` was never called -
 * that the bytes were never read. A route that reads two gigabytes into
 * a 512 MB container and then returns 413 has performed the denial of
 * service it was meant to prevent, while passing a test that checks only
 * the status code.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const requireEditor = vi.fn();
const detail = vi.fn();
const start = vi.fn();
const hasActive = vi.fn();
const failStale = vi.fn();
const listForProduct = vi.fn();
const runUploadJob = vi.fn();

vi.mock('@/features/admin/server/guard', () => ({
  requireEditor: () => requireEditor(),
}));
vi.mock('@/db', () => ({ getDb: () => ({}) }));
vi.mock('@/features/admin/server/products', () => ({
  createAdminProductsRepository: () => ({ detail: (s: string) => detail(s) }),
}));
vi.mock('@/features/versions/server/uploads', () => ({
  createUploadsRepository: () => ({
    start: (i: unknown) => start(i),
    hasActive: (id: string) => hasActive(id),
    failStale: () => failStale(),
    listForProduct: (id: string) => listForProduct(id),
  }),
}));
vi.mock('@/features/versions/server/upload-worker', () => ({
  runUploadJob: (...args: unknown[]) => runUploadJob(...args),
}));

const { POST, GET } = await import('./route');

const STAFF = { id: 'u1', email: 'ed@example.test', role: 'editor' };
const PRODUCT = { id: 'p1', slug: 'cloud-security', title: 'Cloud Security' };

/*
 * The form is handed to the handler directly rather than posted through
 * a real Request, and that is not laziness.
 *
 * Putting a File into a Request and reading it back makes the runtime
 * rebuild the File, which throws away the size and arrayBuffer spies
 * below - so the oversize test silently passed a 2 KB file and asserted
 * nothing. Caught by the test failing, which is the system working.
 *
 * The handler touches nothing on `request` except formData(), so this is
 * the whole of the surface it uses.
 */
function post(form: FormData): Promise<Response> {
  const request = { formData: async () => form } as unknown as Request;
  return POST(request, {
    params: Promise.resolve({ slug: 'cloud-security' }),
  });
}

/** A File whose bytes we can prove were never touched. */
function spyFile(name: string, size: number) {
  const arrayBuffer = vi.fn(async () => new ArrayBuffer(Math.min(size, 8)));
  const file = new File([new Uint8Array(Math.min(size, 8))], name, {
    type: 'application/pdf',
  });
  Object.defineProperty(file, 'size', { value: size });
  Object.defineProperty(file, 'arrayBuffer', { value: arrayBuffer });
  return { file, arrayBuffer };
}

function formWith(file: File | null, fields: Record<string, string> = {}) {
  const form = new FormData();
  if (file) form.set('file', file);
  for (const [k, v] of Object.entries(fields)) form.set(k, v);
  return form;
}

beforeEach(() => {
  vi.clearAllMocks();
  requireEditor.mockResolvedValue(STAFF);
  detail.mockResolvedValue(PRODUCT);
  hasActive.mockResolvedValue(false);
  failStale.mockResolvedValue(0);
  start.mockResolvedValue('job-1');
  runUploadJob.mockResolvedValue(undefined);
});

describe('POST - what it refuses', () => {
  it('refuses a request with no file', async () => {
    const response = await post(formWith(null, { versionLabel: '1.0' }));

    expect(response.status).toBe(400);
    expect(start).not.toHaveBeenCalled();
  });

  it('refuses an empty file', async () => {
    const { file } = spyFile('empty.pdf', 0);
    const response = await post(formWith(file, { versionLabel: '1.0' }));

    expect(response.status).toBe(400);
    expect(start).not.toHaveBeenCalled();
  });

  it('refuses an oversized file WITHOUT reading its bytes', async () => {
    const { file, arrayBuffer } = spyFile('huge.pdf', 300 * 1024 * 1024);

    const response = await post(formWith(file, { versionLabel: '1.0' }));

    expect(response.status).toBe(413);
    /* The claim that matters: we never buffered it. */
    expect(arrayBuffer).not.toHaveBeenCalled();
    expect(start).not.toHaveBeenCalled();
    expect(runUploadJob).not.toHaveBeenCalled();
  });

  it('refuses a missing version label', async () => {
    const { file } = spyFile('ok.pdf', 1000);
    const response = await post(formWith(file, { versionLabel: '   ' }));

    expect(response.status).toBe(400);
    expect(start).not.toHaveBeenCalled();
  });

  it('refuses a workbook that does not exist', async () => {
    detail.mockResolvedValue(null);
    const { file } = spyFile('ok.pdf', 1000);

    const response = await post(formWith(file, { versionLabel: '1.0' }));

    expect(response.status).toBe(404);
    expect(start).not.toHaveBeenCalled();
  });

  it('refuses a second upload while one is still running', async () => {
    hasActive.mockResolvedValue(true);
    const { file } = spyFile('ok.pdf', 1000);

    const response = await post(formWith(file, { versionLabel: '1.0' }));

    expect(response.status).toBe(409);
    expect(start).not.toHaveBeenCalled();
  });

  it('does not answer at all to someone who is not an editor', async () => {
    /* requireEditor throws its own redirect; the route must not catch it. */
    requireEditor.mockRejectedValue(new Error('NEXT_REDIRECT'));
    const { file } = spyFile('ok.pdf', 1000);

    await expect(post(formWith(file, { versionLabel: '1.0' }))).rejects.toThrow(
      'NEXT_REDIRECT',
    );
    expect(start).not.toHaveBeenCalled();
  });
});

describe('POST - what it accepts', () => {
  it('records the job and starts the work, without waiting for it', async () => {
    const { file, arrayBuffer } = spyFile('book.pdf', 2048);

    const response = await post(
      formWith(file, { versionLabel: '2.0', changelog: 'Fixed typos' }),
    );

    expect(response.status).toBe(202);
    await expect(response.json()).resolves.toEqual({
      jobId: 'job-1',
      status: 'queued',
    });

    expect(arrayBuffer).toHaveBeenCalled();
    expect(start).toHaveBeenCalledWith(
      expect.objectContaining({
        productId: 'p1',
        actorId: 'u1',
        versionLabel: '2.0',
        changelog: 'Fixed typos',
        makeCurrent: true,
      }),
    );
    expect(runUploadJob).toHaveBeenCalled();
  });

  it('clears a stuck job before deciding the product is busy', async () => {
    /*
     * Order matters. Asking "is something running" before sweeping dead
     * jobs would lock a product out of uploads forever after one crash.
     */
    const { file } = spyFile('book.pdf', 2048);
    await post(formWith(file, { versionLabel: '1.0' }));

    expect(failStale).toHaveBeenCalled();
    expect(failStale.mock.invocationCallOrder[0]).toBeLessThan(
      hasActive.mock.invocationCallOrder[0] as number,
    );
  });

  it('honours an explicit "do not make this current"', async () => {
    const { file } = spyFile('draft.pdf', 2048);

    await post(formWith(file, { versionLabel: '0.9', makeCurrent: 'false' }));

    expect(start).toHaveBeenCalledWith(
      expect.objectContaining({ makeCurrent: false }),
    );
  });
});

describe('GET', () => {
  it('reports recent jobs for the workbook', async () => {
    listForProduct.mockResolvedValue([{ id: 'j1', status: 'done' }]);

    const response = await GET(new Request('http://x'), {
      params: Promise.resolve({ slug: 'cloud-security' }),
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      jobs: [{ id: 'j1', status: 'done' }],
    });
  });

  it('is editor-only too', async () => {
    requireEditor.mockRejectedValue(new Error('NEXT_REDIRECT'));

    await expect(
      GET(new Request('http://x'), {
        params: Promise.resolve({ slug: 'cloud-security' }),
      }),
    ).rejects.toThrow('NEXT_REDIRECT');
  });
});
