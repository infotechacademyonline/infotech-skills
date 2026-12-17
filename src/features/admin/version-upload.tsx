'use client';

/**
 * The admin release uploader.
 *
 * A release may contain a workbook PDF and an answer-sheet PDF. Both are
 * sent in one request and are published atomically by the server. The XHR is
 * intentional: fetch does not expose upload progress in the browser, while
 * a large PDF otherwise leaves an editor staring at an apparently frozen
 * button.
 */
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Card } from '@/components/ui/card';

interface Job {
  id: string;
  filename: string;
  answerSheetFilename: string | null;
  versionLabel: string;
  status: 'queued' | 'running' | 'done' | 'failed';
  pagesRendered: number;
  error: string | null;
}

const POLL_MS = 3000;

function describe(job: Job): string {
  if (job.status === 'queued') return 'Waiting to start…';
  if (job.status === 'running') {
    return job.pagesRendered > 0
      ? `Rendering — ${job.pagesRendered} pages done`
      : 'Reading the release…';
  }
  if (job.status === 'done') return 'Published.';
  return job.error ?? 'It failed.';
}

function sendUpload(
  url: string,
  body: FormData,
  onProgress: (percent: number) => void,
): Promise<{ ok: boolean; data: { error?: string } }> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open('POST', url);
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        onProgress(Math.round((event.loaded / event.total) * 100));
      }
    };
    request.onerror = () => reject(new Error('network'));
    request.onload = () => {
      let data: { error?: string } = {};
      try {
        data = JSON.parse(request.responseText) as { error?: string };
      } catch {
        data = {};
      }
      resolve({ ok: request.status >= 200 && request.status < 300, data });
    };
    request.send(body);
  });
}

export function VersionUpload({
  slug,
  requiresAnswerSheet,
}: {
  slug: string;
  requiresAnswerSheet: boolean;
}) {
  const router = useRouter();
  const [jobs, setJobs] = useState<Job[]>([]);
  const [sending, setSending] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const [selectedAnswerSheet, setSelectedAnswerSheet] = useState<string | null>(
    null,
  );
  const formRef = useRef<HTMLFormElement>(null);

  const busy = jobs.some(
    (job) => job.status === 'queued' || job.status === 'running',
  );

  const refresh = useCallback(async () => {
    try {
      const response = await fetch(`/api/admin/products/${slug}/versions`);
      if (!response.ok) return;
      const data = (await response.json()) as { jobs: Job[] };
      setJobs(data.jobs);
      return data.jobs;
    } catch {
      /* The next poll will retry. */
    }
  }, [slug]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(() => {
      void refresh().then((next) => {
        const stillBusy = next?.some(
          (job) => job.status === 'queued' || job.status === 'running',
        );
        if (next && !stillBusy) router.refresh();
      });
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [busy, refresh, router]);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSending(true);
    setUploadProgress(0);

    try {
      const result = await sendUpload(
        `/api/admin/products/${slug}/versions`,
        new FormData(event.currentTarget),
        setUploadProgress,
      );

      if (!result.ok) {
        setError(result.data.error ?? 'That upload was refused.');
        return;
      }

      formRef.current?.reset();
      setSelectedFile(null);
      setSelectedAnswerSheet(null);
      setUploadProgress(100);
      await refresh();
    } catch {
      setError('The upload did not reach the server. Check your connection.');
    } finally {
      setSending(false);
    }
  }

  return (
    <Card className="mb-6 rounded-[1.5rem] border-dashed p-5 sm:p-6">
      <div className="mb-5 flex flex-col justify-between gap-2 sm:flex-row sm:items-start">
        <div>
          <p className="text-accent text-[11px] font-semibold tracking-[0.18em] uppercase">
            Delivery files
          </p>
          <h3 className="text-fg mt-1 text-lg font-semibold">
            Upload a release
          </h3>
          <p className="text-fg-muted mt-1 max-w-2xl text-sm">
            Upload the workbook and, when included, its answer sheet together.
            Both files are checked and published as one release.
          </p>
        </div>
        <span className="bg-accent-subtle text-accent rounded-full px-3 py-1 text-xs font-medium">
          Max 200 MB each
        </span>
      </div>

      <form ref={formRef} onSubmit={onSubmit} className="flex flex-col gap-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="border-border-default bg-bg-sunken text-fg hover:border-accent flex min-h-28 cursor-pointer items-center justify-center rounded-2xl border border-dashed p-4 text-center text-sm transition-colors">
            <span>
              <span className="text-fg block font-semibold">
                {selectedFile ?? 'Choose workbook PDF or EPUB'}
              </span>
              <span className="text-fg-muted mt-1 block text-xs">
                Primary customer file
              </span>
            </span>
            <input
              type="file"
              name="file"
              accept=".pdf,.epub"
              required
              className="sr-only"
              onChange={(event) =>
                setSelectedFile(event.target.files?.[0]?.name ?? null)
              }
            />
          </label>

          <label className="border-border-default bg-bg-sunken text-fg hover:border-accent flex min-h-28 cursor-pointer items-center justify-center rounded-2xl border border-dashed p-4 text-center text-sm transition-colors">
            <span>
              <span className="text-fg block font-semibold">
                {selectedAnswerSheet ?? 'Choose answer-sheet PDF'}
              </span>
              <span className="text-fg-muted mt-1 block text-xs">
                {requiresAnswerSheet
                  ? 'Required for this product'
                  : 'Optional companion file'}
              </span>
            </span>
            <input
              type="file"
              name="answerSheet"
              accept=".pdf"
              required={requiresAnswerSheet}
              className="sr-only"
              onChange={(event) =>
                setSelectedAnswerSheet(event.target.files?.[0]?.name ?? null)
              }
            />
          </label>
        </div>

        <div className="flex flex-wrap gap-3">
          <label className="text-fg-muted flex flex-col gap-1 text-xs">
            Version label
            <input
              type="text"
              name="versionLabel"
              required
              placeholder="1.0"
              className="border-border text-fg rounded border px-2 py-1 text-sm"
            />
          </label>

          <label className="text-fg-muted flex flex-1 flex-col gap-1 text-xs">
            What changed (optional)
            <input
              type="text"
              name="changelog"
              placeholder="First release"
              className="border-border text-fg rounded border px-2 py-1 text-sm"
            />
          </label>
        </div>

        <label className="text-fg-muted flex items-center gap-2 text-xs">
          <input
            type="checkbox"
            name="makeCurrent"
            value="true"
            defaultChecked
          />
          Make this the file buyers receive
        </label>

        {sending && (
          <div className="flex flex-col gap-2" aria-live="polite">
            <div className="flex items-center justify-between text-xs">
              <span className="text-fg-muted">Uploading release…</span>
              <span className="text-fg font-semibold">{uploadProgress}%</span>
            </div>
            <div
              className="bg-border-default h-2 overflow-hidden rounded-full"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={uploadProgress}
              aria-label="Release upload progress"
            >
              <div
                className="bg-accent h-full rounded-full transition-[width] duration-200"
                style={{ width: `${uploadProgress}%` }}
              />
            </div>
          </div>
        )}

        <div>
          <button
            type="submit"
            disabled={sending || busy}
            className="bg-accent text-bg rounded px-3 py-1.5 text-sm font-medium disabled:opacity-50"
          >
            {sending ? `Uploading… ${uploadProgress}%` : 'Upload release'}
          </button>
        </div>
      </form>

      {error && (
        <p className="text-danger mt-3 text-xs font-medium" role="alert">
          {error}
        </p>
      )}

      {jobs.length > 0 && (
        <ul className="mt-4 flex list-none flex-col gap-1 p-0">
          {jobs.map((job) => (
            <li
              key={job.id}
              className={
                job.status === 'failed'
                  ? 'text-danger text-xs'
                  : 'text-fg-muted text-xs'
              }
            >
              <span className="font-medium">{job.filename}</span>
              {job.answerSheetFilename ? ` + ${job.answerSheetFilename}` : ''}{' '}
              {job.versionLabel} — {describe(job)}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
