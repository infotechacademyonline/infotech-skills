'use client';

/**
 * catalogue-table.tsx
 * The workbook list, with the selection bar above it.
 *
 * A client component because selecting rows is browser state and
 * nothing else: which boxes are ticked is not worth a round trip, is
 * meaningless to anyone else, and should survive none of a reload.
 *
 * The DATA is all props, read on the server. This component fetches
 * nothing; it decides which rows are ticked and what the bar may do.
 */

import { cn } from 'cn';
import { AlertTriangle, Check, FileUp, Tag } from 'lucide-react';
import Link from 'next/link';
import { useActionState, useId, useState } from 'react';
import { ProductCover } from '@/features/catalog/components/product-cover';
import { LEVEL_LABELS } from '@/features/catalog/labels';
import { bulkUnpublishAction } from '../actions';

export interface CatalogueRow {
  id: string;
  slug: string;
  title: string;
  type: string;
  status: string;
  level: string;
  trackName: string | null;
  /* That track's colour token, for the cover's hue and foot label. */
  trackColourToken: string | null;
  priceLabel: string;
  membersIncluded: boolean;
  hasCurrentVersion: boolean;
  /*
   * Where clicking the row goes: this same list with the editor open.
   * Built on the SERVER and carried in the row, because a function
   * cannot cross into a client component - React has no way to send
   * one over the wire, and passing one is a render-time crash rather
   * than a type error.
   */
  href: string;
}

export function CatalogueTable({
  rows,
  editingSlug,
}: {
  rows: CatalogueRow[];
  editingSlug: string | null;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const [state, unpublish, working] = useActionState(bulkUnpublishAction, {});
  const headingId = useId();

  const allOnPage = rows.map((row) => row.slug);
  const everySelected =
    allOnPage.length > 0 && allOnPage.every((slug) => selected.includes(slug));

  function toggle(slug: string) {
    setSelected((current) =>
      current.includes(slug)
        ? current.filter((value) => value !== slug)
        : [...current, slug],
    );
  }

  /*
   * Only what is on this page. "Select all" that silently included rows
   * the person cannot see is how somebody unpublishes the whole shop
   * while meaning to unpublish six things.
   */
  function toggleAll() {
    setSelected(everySelected ? [] : allOnPage);
  }

  const one = selected.length === 1 ? selected[0] : null;
  const onlyRow = one ? rows.find((row) => row.slug === one) : undefined;

  return (
    <div>
      {selected.length > 0 ? (
        <form
          action={unpublish}
          className="bg-navy-900 text-on-navy flex flex-wrap items-center gap-x-5 gap-y-2 px-5 py-3 text-sm"
        >
          {selected.map((slug) => (
            <input key={slug} type="hidden" name="slug" value={slug} />
          ))}

          <span className="font-semibold">{selected.length} selected</span>

          {/*
            These two need exactly one row: there is no screen that
            uploads a different file to six products, and a price box
            cannot show six different prices at once. Shown as plain
            text rather than hidden, so the bar does not change shape
            as rows are ticked.
          */}
          {one ? (
            <Link
              href={`/admin/products/${one}`}
              className="text-cobalt-300 inline-flex items-center gap-1.5 hover:underline"
            >
              <FileUp className="size-4" /> Upload PDF
            </Link>
          ) : (
            <span className="text-on-navy-subtle inline-flex items-center gap-1.5">
              <FileUp className="size-4" /> Upload PDF · pick one
            </span>
          )}

          <button
            type="submit"
            disabled={working}
            className="hover:text-cobalt-300 font-medium disabled:opacity-50"
          >
            {working ? 'Taking off sale…' : 'Unpublish'}
          </button>

          {one ? (
            <Link
              href={onlyRow?.href ?? '#'}
              className="text-cobalt-300 inline-flex items-center gap-1.5 hover:underline"
            >
              <Tag className="size-4" /> Change price
            </Link>
          ) : (
            <span className="text-on-navy-subtle inline-flex items-center gap-1.5">
              <Tag className="size-4" /> Change price · pick one
            </span>
          )}

          <button
            type="button"
            onClick={() => setSelected([])}
            className="text-on-navy-subtle hover:text-on-navy ml-auto"
          >
            Clear
          </button>
        </form>
      ) : null}

      {state.error ? (
        <p
          role="alert"
          className="bg-danger/10 text-danger px-5 py-2 text-sm font-medium"
        >
          {state.error}
        </p>
      ) : null}
      {state.done ? (
        <p
          role="status"
          className="bg-success/10 text-success px-5 py-2 text-sm font-medium"
        >
          {state.done}
        </p>
      ) : null}

      {/* Scrollable rather than clipped. */}
      <div className="overflow-x-auto rounded-b-2xl">
        <table className="w-full min-w-[44rem] border-collapse text-sm">
          <caption id={headingId} className="sr-only">
            Workbooks in the catalogue
          </caption>
          <thead>
            <tr className="border-border-default border-b">
              <th scope="col" className="w-10 px-5 py-3">
                <input
                  type="checkbox"
                  checked={everySelected}
                  onChange={toggleAll}
                  aria-label="Select every workbook on this page"
                  className="accent-accent size-4 align-middle"
                />
              </th>
              <th
                scope="col"
                className="text-fg-muted px-3 py-3 text-left font-medium"
              >
                Workbook
              </th>
              <th
                scope="col"
                className="text-fg-muted px-3 py-3 text-right font-medium"
              >
                Price
              </th>
              <th
                scope="col"
                className="text-fg-muted hidden px-3 py-3 text-left font-medium sm:table-cell"
              >
                Members
              </th>
              <th
                scope="col"
                className="text-fg-muted px-5 py-3 text-right font-medium"
              >
                File
              </th>
            </tr>
          </thead>

          <tbody>
            {rows.map((row) => {
              const ticked = selected.includes(row.slug);
              const open = row.slug === editingSlug;
              const broken =
                row.status === 'published' && !row.hasCurrentVersion;

              return (
                <tr
                  key={row.id}
                  className={cn(
                    'border-border-default border-b last:border-0',
                    open ? 'bg-accent-subtle' : ticked ? 'bg-bg-sunken' : null,
                  )}
                >
                  <td className="px-5 py-3 align-middle">
                    <input
                      type="checkbox"
                      checked={ticked}
                      onChange={() => toggle(row.slug)}
                      aria-label={`Select ${row.title}`}
                      className="accent-accent size-4 align-middle"
                    />
                  </td>

                  <td className="px-3 py-3">
                    <Link href={row.href} className="flex items-center gap-3">
                      <ProductCover
                        slug={row.slug}
                        title={row.title}
                        type={row.type}
                        colourToken={row.trackColourToken ?? undefined}
                        className="h-11 w-9 shrink-0 rounded-md"
                      />
                      <span className="min-w-0">
                        <span className="text-fg block font-semibold">
                          {row.title}
                        </span>
                        <span className="text-fg-muted block text-xs">
                          {[row.trackName, LEVEL_LABELS[row.level] ?? row.level]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      </span>
                    </Link>
                  </td>

                  <td className="text-fg px-3 py-3 text-right font-semibold whitespace-nowrap">
                    {row.priceLabel}
                  </td>

                  <td className="hidden px-3 py-3 sm:table-cell">
                    {row.membersIncluded ? (
                      <span className="text-success text-xs font-medium">
                        Included
                      </span>
                    ) : (
                      <span className="text-fg-subtle text-xs">
                        Not included
                      </span>
                    )}
                  </td>

                  <td className="px-5 py-3 text-right">
                    {broken ? (
                      <span className="bg-danger/10 text-danger inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold">
                        <AlertTriangle className="size-3" /> Missing
                      </span>
                    ) : row.hasCurrentVersion ? (
                      <span className="bg-success/10 text-success inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold">
                        <Check className="size-3" /> Ready
                      </span>
                    ) : (
                      <span className="text-fg-subtle text-xs">—</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
