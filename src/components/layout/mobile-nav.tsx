'use client';

/**
 * mobile-nav.tsx
 * The navigation drawer on small screens.
 * Called by: the site header.
 *
 * Earlier I argued against a burger menu, because a drawer costs a client
 * component, a state hook and a focus trap, and three links fit on a
 * phone. That held while there were three links. With the tracks listed
 * out it no longer does, and the right move is to pay the cost properly
 * rather than cram the nav.
 *
 * "Properly" is the whole reason to take shadcn's Sheet rather than write
 * one: it is Base UI's Dialog underneath, so focus moves into the panel
 * on open and returns to the trigger on close, Escape dismisses, the rest
 * of the page is inert to a screen reader while it is open, and the
 * background does not scroll. Hand-rolled drawers get the open animation
 * right and those five things wrong.
 */
import { Menu } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Logo } from '@/components/brand/logo';
import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';
import type { TrackSummary } from '@/features/catalog';
import { TrackChip } from '@/features/catalog';

export function MobileNav({ tracks }: { tracks: TrackSummary[] }) {
  /* Controlled so that choosing a link closes the drawer. Next.js client
     navigation does not unmount the header, so without this the panel
     stays open over the page the visitor just asked for. */
  const [open, setOpen] = useState(false);

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Open menu"
            className="text-on-navy-muted hover:text-on-navy hover:bg-white/10 lg:hidden"
          />
        }
      >
        <Menu className="size-5" aria-hidden="true" />
      </SheetTrigger>

      <SheetContent side="right" className="w-[19rem] p-0">
        <SheetHeader className="border-border-default border-b px-5 py-4">
          <SheetTitle className="text-left">
            <Logo onNavy />
          </SheetTitle>
        </SheetHeader>

        <nav aria-label="Mobile" className="flex flex-col gap-6 px-5 py-6">
          <Link
            href="/shop"
            onClick={() => setOpen(false)}
            className="font-display text-fg text-lg font-bold"
          >
            All products
          </Link>
          <Link
            href="/bundles"
            onClick={() => setOpen(false)}
            className="font-display text-fg text-lg font-bold"
          >
            Bundles
          </Link>
          <Link
            href="/pricing"
            onClick={() => setOpen(false)}
            className="font-display text-fg text-lg font-bold"
          >
            Pricing
          </Link>

          <div className="flex flex-col gap-3">
            <p className="isk-eyebrow text-fg-subtle">Tracks</p>
            <div className="flex flex-wrap gap-2">
              {tracks.map((track) => (
                <Link
                  key={track.id}
                  href={`/shop?track=${track.slug}`}
                  onClick={() => setOpen(false)}
                >
                  <TrackChip
                    name={track.name}
                    colourToken={track.colourToken}
                  />
                </Link>
              ))}
            </div>
          </div>
        </nav>
      </SheetContent>
    </Sheet>
  );
}
