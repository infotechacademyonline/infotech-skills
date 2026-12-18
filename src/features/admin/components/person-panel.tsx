'use client';

/**
 * person-panel.tsx
 * One customer, opened beside the list.
 *
 * Everything here answers a question support is actually asked: what do
 * they own, is their email confirmed, how much of their download
 * allowance is gone, and - when it comes to it - can we get them back
 * in without resetting anything.
 *
 * A client component for the staff note alone, which is a form with
 * local state. The rest would render fine on the server.
 */

import { cn } from 'cn';
import { ArrowUpRight, ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { useId, useState } from 'react';
import { Avatar, displayNameOf } from '@/components/ui/avatar';

export interface PanelPerson {
  id: string;
  name: string | null;
  email: string;
  role: string;
  emailVerified: boolean;
  joined: string;
  spentLabel: string;
  ownedCount: number;
  downloadsUsed: number;
  downloadLimit: number | null;
  owned: { title: string; slug: string; boughtAt: string | null }[];
}

export function PersonPanel({
  person,
  canManage,
}: {
  person: PanelPerson;
  /*
   * Hides the staff-only controls. As on the orders panel, this is a
   * courtesy rather than a control: the server actions check the role
   * themselves, and they run whether or not this rendered.
   */
  canManage: boolean;
}) {
  const noteId = useId();
  const [note, setNote] = useState('');

  const name = displayNameOf(person.name, person.email);
  const isStaff = person.role !== 'customer';

  return (
    <aside className="border-border-default bg-bg-raised overflow-hidden rounded-2xl border shadow-sm">
      {/* The dark band the design puts behind the avatar. */}
      <div className="bg-navy-900 h-20" />

      <div className="-mt-10 px-5 pb-5">
        <div className="flex items-end gap-3">
          <Avatar
            name={person.name}
            email={person.email}
            size="lg"
            className="ring-bg-raised ring-4"
          />
          <div className="min-w-0 pb-1">
            <p className="text-fg truncate font-semibold">{name}</p>
            <p className="text-fg-muted truncate text-xs">{person.email}</p>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          <span
            className={cn(
              'rounded-full px-2.5 py-1 text-xs font-semibold',
              person.emailVerified
                ? 'bg-success/15 text-success'
                : 'bg-warning/15 text-warning',
            )}
          >
            {person.emailVerified ? 'Email verified' : 'Email unverified'}
          </span>
          <span className="bg-bg-sunken text-fg-muted rounded-full px-2.5 py-1 text-xs font-medium">
            Customer since {person.joined}
          </span>
          {isStaff ? (
            <span className="bg-navy-900 text-on-navy inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold capitalize">
              <ShieldCheck className="size-3" /> {person.role}
            </span>
          ) : null}
        </div>

        <div className="mt-4 grid grid-cols-3 gap-2">
          <Figure label="Owned" value={String(person.ownedCount)} />
          <Figure label="Spent" value={person.spentLabel} />
          <Figure
            label="Downloads"
            value={
              person.downloadLimit === null
                ? String(person.downloadsUsed)
                : `${person.downloadsUsed}/${person.downloadLimit}`
            }
          />
        </div>

        {person.owned.length === 0 ? (
          <p className="border-border-default text-fg-muted mt-4 rounded-xl border border-dashed px-3 py-4 text-center text-sm">
            Nothing in their library yet.
          </p>
        ) : (
          <ul className="mt-4 flex list-none flex-col gap-2 p-0">
            {person.owned.map((item) => (
              <li key={item.slug}>
                <Link
                  href={`/admin/products?edit=${item.slug}`}
                  className="border-border-default hover:border-accent flex items-center gap-3 rounded-xl border p-3 transition-colors"
                >
                  <span
                    className="bg-accent size-8 shrink-0 rounded-md"
                    aria-hidden="true"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="text-fg block truncate text-sm font-semibold">
                      {item.title}
                    </span>
                    <span className="text-fg-muted block text-xs">
                      {item.boughtAt
                        ? `Owned · bought ${item.boughtAt}`
                        : 'Owned · granted by staff'}
                    </span>
                  </span>
                  <ArrowUpRight className="text-fg-subtle size-4 shrink-0" />
                </Link>
              </li>
            ))}
          </ul>
        )}

        <div className="mt-5">
          <label htmlFor={noteId} className="text-fg block text-sm font-medium">
            Staff note
          </label>
          <textarea
            id={noteId}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            rows={2}
            placeholder="Only the team can see this"
            className="border-border-default bg-bg focus:border-accent mt-1.5 w-full rounded-xl border px-3 py-2 text-sm outline-none"
          />
          {/*
            Said plainly rather than hidden behind a Save button that
            would throw the text away. There is no notes column on the
            user table yet, so this box cannot keep anything - and a
            note somebody believed was saved is worse than no box.
          */}
          <p className="text-fg-subtle mt-1 text-xs">
            Not saved yet — customer notes have nowhere to live in the database.
            Coming with Settings.
          </p>
        </div>

        {canManage ? (
          <div className="mt-5 flex flex-wrap gap-2">
            <Link
              href={`/admin/members?email=${encodeURIComponent(person.email)}`}
              className="bg-navy-900 text-on-navy flex-1 rounded-xl px-4 py-2.5 text-center text-sm font-semibold"
            >
              Manage access
            </Link>
            <Link
              href={`/admin/orders?q=${encodeURIComponent(person.email)}`}
              className="border-border-default text-fg hover:border-accent hover:text-accent rounded-xl border px-4 py-2.5 text-sm font-medium transition-colors"
            >
              Their orders
            </Link>
          </div>
        ) : (
          <p className="bg-bg-sunken text-fg-muted mt-5 rounded-xl px-3 py-2 text-sm">
            Granting or revoking access needs the admin role.
          </p>
        )}
      </div>
    </aside>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div className="border-border-default bg-bg-sunken rounded-xl border p-3 text-center">
      <p className="text-fg text-lg font-bold tracking-tight">{value}</p>
      <p className="text-fg-muted text-xs">{label}</p>
    </div>
  );
}
