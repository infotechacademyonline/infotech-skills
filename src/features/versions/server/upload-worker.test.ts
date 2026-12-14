/**
 * upload-worker.test.ts
 * What the worker does when publishing works, and when it does not.
 *
 * The failure paths matter more than the happy one here. The happy path
 * is proved end to end by the publish service's own tests and by running
 * a real PDF through it; what only this file can prove is that a failure
 * is RECORDED rather than lost. A worker runs with nobody watching - an
 * exception that escapes it leaves a row saying 'running' forever, and
 * the editor is left refreshing a page that will never change.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const publish = vi.fn();
const record = vi.fn();
const createPagesPort = vi.fn();

vi.mock('../server', () => ({ versionsWith: () => ({ publish }) }));
vi.mock('@/features/audit/server', () => ({ audit: () => ({ record }) }));
vi.mock('@/features/storage/server', () => ({ storage: () => ({}) }));
vi.mock('./render-port', () => ({
  createPagesPort: (...args: unknown[]) => createPagesPort(...args),
}));

const { runUploadJob } = await import('./upload-worker');
const { VersionError } = await import('./versions.service');

const ACTOR = { id: 'u1', email: 'ed@example.test', role: 'editor' };

function uploadsDouble() {
  return {
    markRunning: vi.fn(async () => {}),
    reportProgress: vi.fn(async () => {}),
    markDone: vi.fn(async () => {}),
    markFailed: vi.fn(async () => {}),
    start: vi.fn(),
    listForProduct: vi.fn(),
    hasActive: vi.fn(),
    failStale: vi.fn(),
  };
}

function input() {
  return {
    jobId: 'job-1',
    productSlug: 'cloud-security',
    versionLabel: '1.0',
    changelog: null,
    makeCurrent: true,
    body: new Uint8Array([1, 2, 3]),
    filename: 'book.pdf',
    actor: ACTOR,
  };
}

const PUBLISHED = {
  id: 'v1',
  versionLabel: '1.0',
  isCurrent: true,
  fileSizeBytes: 3,
  checksumSha256: 'abc',
  pageCount: 3,
};

beforeEach(() => {
  vi.clearAllMocks();
  createPagesPort.mockReturnValue({ build: vi.fn(), save: vi.fn() });
});

describe('when the publish succeeds', () => {
  it('marks the job running, then done with the version it made', async () => {
    publish.mockResolvedValue(PUBLISHED);
    const uploads = uploadsDouble();

    await runUploadJob({} as never, uploads as never, input());

    expect(uploads.markRunning).toHaveBeenCalledWith('job-1');
    expect(uploads.markDone).toHaveBeenCalledWith('job-1', 'v1');
    expect(uploads.markFailed).not.toHaveBeenCalled();
  });

  it('records the publish in the audit log', async () => {
    publish.mockResolvedValue(PUBLISHED);

    await runUploadJob({} as never, uploadsDouble() as never, input());

    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'version.published',
        actor: ACTOR,
        details: expect.objectContaining({ via: 'admin-panel' }),
      }),
    );
  });

  it('marks the job done BEFORE writing the audit entry', async () => {
    /*
     * The order is the point. If the audit write fails, the job must
     * already read as done - otherwise a successful publish looks like
     * an unfinished one and somebody uploads the same file again.
     */
    publish.mockResolvedValue(PUBLISHED);
    const uploads = uploadsDouble();

    await runUploadJob({} as never, uploads as never, input());

    expect(uploads.markDone.mock.invocationCallOrder[0]).toBeLessThan(
      record.mock.invocationCallOrder[0] as number,
    );
  });

  it('still reports done if the audit write throws', async () => {
    publish.mockResolvedValue(PUBLISHED);
    record.mockRejectedValue(new Error('audit table is on fire'));
    const uploads = uploadsDouble();

    await runUploadJob({} as never, uploads as never, input());

    expect(uploads.markDone).toHaveBeenCalledWith('job-1', 'v1');
    /*
     * It is also recorded as failed, because the catch cannot tell which
     * half threw - but the publish is NOT undone and markDone already
     * ran. Honest about something going wrong, without losing the file.
     */
    expect(uploads.markFailed).toHaveBeenCalled();
  });
});

describe('when the publish is refused', () => {
  it('records the refusal in the words the service used', async () => {
    publish.mockRejectedValue(
      new VersionError(
        'ISK-VER-422',
        'That file is named .pdf but does not begin like one.',
      ),
    );
    const uploads = uploadsDouble();

    await runUploadJob({} as never, uploads as never, input());

    expect(uploads.markFailed).toHaveBeenCalledWith(
      'job-1',
      'That file is named .pdf but does not begin like one.',
    );
    expect(uploads.markDone).not.toHaveBeenCalled();
  });

  it('records an unexpected error rather than swallowing it', async () => {
    publish.mockRejectedValue(new Error('the bucket went away'));
    const uploads = uploadsDouble();

    await runUploadJob({} as never, uploads as never, input());

    expect(uploads.markFailed).toHaveBeenCalledWith(
      'job-1',
      'the bucket went away',
    );
  });

  it('never lets an exception escape to kill the process', async () => {
    /*
     * This runs as a floating promise in the route handler. An
     * unhandled rejection takes Node down by default, so one malformed
     * PDF would become an outage.
     */
    publish.mockRejectedValue('not even an Error');

    await expect(
      runUploadJob({} as never, uploadsDouble() as never, input()),
    ).resolves.toBeUndefined();
  });

  it('describes a thrown non-error in words, not as "undefined"', async () => {
    publish.mockRejectedValue({ weird: true });
    const uploads = uploadsDouble();

    await runUploadJob({} as never, uploads as never, input());

    expect(uploads.markFailed).toHaveBeenCalledWith(
      'job-1',
      'The upload failed for an unknown reason.',
    );
  });
});

describe('progress', () => {
  it('reports every fifth page, not every page', async () => {
    publish.mockResolvedValue(PUBLISHED);
    const uploads = uploadsDouble();

    await runUploadJob({} as never, uploads as never, input());

    /* The port was built with an onPage callback; drive it directly. */
    const options = createPagesPort.mock.calls[0]?.[2] as {
      onPage?: (n: number) => Promise<void>;
    };

    for (let page = 1; page <= 12; page += 1) {
      await options.onPage?.(page);
    }

    expect(uploads.reportProgress).toHaveBeenCalledTimes(2);
    expect(uploads.reportProgress).toHaveBeenCalledWith('job-1', 5);
    expect(uploads.reportProgress).toHaveBeenCalledWith('job-1', 10);
  });
});
