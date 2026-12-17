'use client';

import { useRef, useState } from 'react';
import { Card } from '@/components/ui/card';

export function ThumbnailUpload({
  slug,
  hasThumbnail,
}: {
  slug: string;
  hasThumbnail: boolean;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);
    setSending(true);
    setProgress(0);

    const request = new XMLHttpRequest();
    request.open('POST', `/api/admin/products/${slug}/thumbnail`);
    request.upload.onprogress = (uploadEvent) => {
      if (uploadEvent.lengthComputable) {
        setProgress(Math.round((uploadEvent.loaded / uploadEvent.total) * 100));
      }
    };
    request.onerror = () => {
      setMessage('The thumbnail did not reach the server.');
      setSending(false);
    };
    request.onload = () => {
      let data: { error?: string } = {};
      try {
        data = JSON.parse(request.responseText) as { error?: string };
      } catch {
        data = {};
      }
      if (request.status < 200 || request.status >= 300) {
        setMessage(data.error ?? 'The thumbnail was refused.');
      } else {
        setMessage('Thumbnail saved.');
        formRef.current?.reset();
        setFileName(null);
      }
      setSending(false);
    };
    request.send(new FormData(event.currentTarget));
  }

  return (
    <Card className="mb-6 rounded-[1.5rem] p-5 sm:p-6">
      <div className="mb-4">
        <p className="text-accent text-[11px] font-semibold tracking-[0.18em] uppercase">
          Product thumbnail
        </p>
        <h3 className="text-fg mt-1 text-lg font-semibold">
          {hasThumbnail ? 'Replace the thumbnail' : 'Add a thumbnail'}
        </h3>
        <p className="text-fg-muted mt-1 text-sm">
          This image is used on product cards, the product page, and future
          catalogue surfaces. JPG, PNG, or WebP up to 8 MB.
        </p>
      </div>

      <form
        ref={formRef}
        onSubmit={submit}
        className="flex flex-wrap items-end gap-3"
      >
        <label className="border-border-default bg-bg-sunken text-fg hover:border-accent flex min-h-20 min-w-64 cursor-pointer items-center justify-center rounded-2xl border border-dashed px-4 py-3 text-center text-sm">
          <span>
            <span className="text-fg block font-semibold">
              {fileName ?? 'Choose image'}
            </span>
            <span className="text-fg-muted mt-1 block text-xs">
              {fileName
                ? 'Ready to upload.'
                : 'Recommended: 3:4 portrait artwork.'}
            </span>
          </span>
          <input
            type="file"
            name="thumbnail"
            accept="image/jpeg,image/png,image/webp"
            required
            className="sr-only"
            onChange={(event) =>
              setFileName(event.target.files?.[0]?.name ?? null)
            }
          />
        </label>

        <button
          type="submit"
          disabled={sending}
          className="bg-accent text-bg rounded px-4 py-2 text-sm font-medium disabled:opacity-50"
        >
          {sending ? `Uploading… ${progress}%` : 'Save thumbnail'}
        </button>
      </form>

      {sending && (
        <div className="mt-3">
          <div
            className="bg-border-default h-2 overflow-hidden rounded-full"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progress}
            aria-label="Thumbnail upload progress"
          >
            <div
              className="bg-accent h-full rounded-full transition-[width] duration-200"
              style={{ width: `${progress}%` }}
            />
          </div>
        </div>
      )}

      {message && (
        <p className="text-fg-muted mt-3 text-xs" role="status">
          {message}
        </p>
      )}
    </Card>
  );
}
