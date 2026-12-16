'use client';

/**
 * version-upload.tsx
 * The upload form on a product page, and what it says while it works.
 * Called by: (admin)/admin/products/[slug]/page.tsx, for editors only.
 *
 * WHY THIS IS NOT A SERVER ACTION. A Server Action's request body is
 * capped at 1 MB and the cap is global, so raising it for a PDF would
 * raise it for every form in the application. This posts to a route
 * handler, which is why there is a fetch here rather than useActionState.
 *
 * WHY IT POLLS. Rendering takes about two seconds a page - a minute and a
 * half for a fifty-page workbook - and finishes long after the upload
 * request has returned. The job row is the only thing that knows how it
 * went, so the form asks.
 */
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Card } from '@/components/ui/card';

interface Job {
  id: string;
  filename: string;
  versionLabel: string;
  status: 'queued' | 'running' | 'done' | 'failed';
  pagesRendered: number;
  error: string | null;
}

/** Slow enough not to hammer the server, quick enough to feel alive. */
const POLL_MS = 3000;

function describe(job: Job): string {
  if (job.status === 'queued') return 'Waiting to start…';
  if (job.status === 'running') {
    return job.pagesRendered > 0
      ? `Rendering — ${job.pagesRendered} pages done`
      : 'Reading the file…';
  }
  if (job.status === 'done') return 'Published.';
  return job.error ?? 'It failed.';
}

export function VersionUpload({ slug }: { slug: string }) {
  const router = useRouter();
  const [jobs, setJobs] = useState<Job[]>([]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  /* True while anything is still in flight, which is what drives polling. */
  const busy = jobs.some(
    (j) => j.status === 'queued' || j.status === 'running',
  );

  const refresh = useCallback(async () => {
    try {
      const response = await fetch(`/api/admin/products/${slug}/versions`);
      if (!response.ok) return;
      const data = (await response.json()) as { jobs: Job[] };
      setJobs(data.jobs);
      return data.jobs;
    } catch {
      /* A failed poll is not worth a message; the next one will do. */
    }
  }, [slug]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!busy) return;

    const timer = setInterval(() => {
      void refresh().then((next) => {
        /*
         * When the last job stops running, reload the page data so the
         * new version appears in the list above without the editor
         * having to work out that they should press reload.
         */
        const stillBusy = next?.some(
          (j) => j.status === 'queued' || j.status === 'running',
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

    try {
      const response = await fetch(`/api/admin/products/${slug}/versions`, {
        method: 'POST',
        body: new FormData(event.currentTarget),
      });

      const data = (await response.json()) as { error?: string };

      if (!response.ok) {
        setError(data.error ?? 'That upload was refused.');
        return;
      }

      formRef.current?.reset();
      setSelectedFile(null);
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
            Delivery file
          </p>
          <h3 className="text-fg mt-1 text-lg font-semibold">
            Upload a release
          </h3>
          <p className="text-fg-muted mt-1 max-w-2xl text-sm">
            PDF or EPUB files are checked, stored, and rendered for buyers in
            the background. You can leave this screen while it finishes.
          </p>
        </div>
        <span className="bg-accent-subtle text-accent rounded-full px-3 py-1 text-xs font-medium">
          Max 200 MB
        </span>
      </div>

      <form ref={formRef} onSubmit={onSubmit} className="flex flex-col gap-3">
        <label className="border-border-default bg-bg-sunken text-fg hover:border-accent flex min-h-28 cursor-pointer items-center justify-center rounded-2xl border border-dashed p-4 text-center text-sm transition-colors">
          <span>
            <span className="text-fg block font-semibold">
              {selectedFile ?? 'Choose a PDF or EPUB'}
            </span>
            <span className="text-fg-muted mt-1 block text-xs">
              {selectedFile
                ? 'Ready to upload and validate.'
                : 'The file will be validated before it can go live.'}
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

        {/*
          Defaulted ON, and said plainly.

          A file uploaded and not made current is invisible to buyers -
          the exact state that had nineteen products on sale delivering
          nothing. The safe default is the one where the upload does what
          the person obviously meant.
        */}
        <label className="text-fg-muted flex items-center gap-2 text-xs">
          <input
            type="checkbox"
            name="makeCurrent"
            value="true"
            defaultChecked
          />
          Make this the file buyers receive
        </label>

        <div>
          <button
            type="submit"
            disabled={sending || busy}
            className="bg-accent text-bg rounded px-3 py-1.5 text-sm font-medium disabled:opacity-50"
          >
            {sending ? 'Uploading…' : 'Upload'}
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
              <span className="font-medium">{job.filename}</span>{' '}
              {job.versionLabel} — {describe(job)}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
