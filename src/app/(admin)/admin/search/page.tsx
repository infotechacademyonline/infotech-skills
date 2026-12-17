/**
 * (admin)/admin/search/page.tsx
 * Where the box in the top bar lands.
 *
 * This page exists because the design puts a search box on every staff
 * screen, and a box that accepts typing and does nothing is worse than
 * no box: it teaches people the tool is broken. The results are plain -
 * a grouped list of links - which is all the box promised.
 */
import type { Metadata } from 'next';
import Link from 'next/link';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { getDb } from '@/db';
import { requireStaff } from '@/features/admin/server/guard';
import { type SearchHit, searchAdmin } from '@/features/admin/server/search';

export const metadata: Metadata = { title: 'Search' };
export const dynamic = 'force-dynamic';

const GROUPS: { kind: SearchHit['kind']; heading: string }[] = [
  { kind: 'order', heading: 'Orders' },
  { kind: 'product', heading: 'Products' },
  { kind: 'person', heading: 'People' },
];

export default async function AdminSearchPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  /* Checked here, not only in the layout. See features/admin/server/guard. */
  await requireStaff();

  const params = await searchParams;
  const raw = Array.isArray(params.q) ? params.q[0] : params.q;
  const results = await searchAdmin(getDb(), raw ?? '');

  return (
    <div className="pb-6">
      <h1 className="font-display text-fg text-3xl font-bold tracking-tight">
        Search
      </h1>

      {results.tooShort ? (
        <p className="text-fg-muted mt-2 text-sm">
          Type at least two characters in the box above. A single letter matches
          most of the shop and tells you nothing.
        </p>
      ) : (
        <p className="text-fg-muted mt-2 text-sm">
          {results.hits.length === 0
            ? `Nothing matches “${results.query}”.`
            : `${results.hits.length} ${
                results.hits.length === 1 ? 'match' : 'matches'
              } for “${results.query}”.`}
        </p>
      )}

      <div className="mt-6 flex flex-col gap-4">
        {GROUPS.map((group) => {
          const hits = results.hits.filter((hit) => hit.kind === group.kind);

          /* An empty group is left out rather than shown as "0 results":
             three empty headings make a page look broken. */
          if (hits.length === 0) return null;

          return (
            <Card key={group.kind} className="p-0">
              <h2 className="text-fg border-border-default border-b px-5 py-3 text-sm font-semibold">
                {group.heading}
              </h2>

              <ul className="flex list-none flex-col p-0">
                {hits.map((hit) => (
                  <li key={`${hit.kind}-${hit.href}`}>
                    <Link
                      href={hit.href}
                      className="hover:bg-bg-sunken border-border-default flex items-center justify-between gap-4 border-b px-5 py-3 transition-colors last:border-0"
                    >
                      <span className="min-w-0">
                        <span className="text-fg block truncate text-sm font-medium">
                          {hit.title}
                        </span>
                        <span className="text-fg-subtle block truncate text-xs">
                          {hit.detail}
                        </span>
                      </span>
                      <Badge tone="neutral">{group.heading}</Badge>
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
