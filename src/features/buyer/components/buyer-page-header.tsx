import { HeroNetwork } from '@/components/visual/hero-network';
import { BuyerAccountNav, type BuyerAccountTab } from './buyer-account-nav';
import { BuyerBookCover } from './buyer-book-card';

export function BuyerPageHeader({
  title,
  subtitle,
  active,
}: {
  title: string;
  subtitle: string;
  active: BuyerAccountTab;
}) {
  return (
    <header className="bg-navy-900 text-on-navy relative isolate overflow-hidden pt-10 sm:pt-14">
      <HeroNetwork className="absolute inset-0 -z-10 h-full w-full opacity-35" />
      <div
        aria-hidden
        className="isk-grid-bg absolute inset-0 -z-10 opacity-30"
      />
      <div className="relative z-10 mx-auto w-full max-w-6xl px-4 sm:px-6">
        <h1 className="font-display text-4xl font-extrabold tracking-tight sm:text-5xl">
          {title}
        </h1>
        <p className="text-on-navy-muted mt-3 max-w-2xl text-base sm:text-lg">
          {subtitle}
        </p>
      </div>
      <div className="mt-10">
        <BuyerAccountNav active={active} />
      </div>
    </header>
  );
}

export function BuyerLibraryHero({
  firstName,
  continueItem,
  membershipActive,
}: {
  firstName: string;
  continueItem: { slug: string; title: string } | null;
  membershipActive: boolean;
}) {
  return (
    <header className="bg-navy-900 text-on-navy relative isolate overflow-hidden pt-10 sm:pt-14">
      <HeroNetwork className="absolute inset-0 -z-10 h-full w-full opacity-35" />
      <div
        aria-hidden
        className="isk-grid-bg absolute inset-0 -z-10 opacity-30"
      />
      <div className="relative z-10 mx-auto grid w-full max-w-6xl gap-8 px-4 pb-10 sm:px-6 lg:grid-cols-[1fr_1.1fr] lg:items-center">
        <div>
          <span className="border-cobalt-300/30 bg-cobalt-300/10 text-cobalt-300 inline-flex rounded-full border px-3 py-1.5 text-sm font-semibold">
            ●{' '}
            {membershipActive
              ? 'Monthly member · active'
              : 'Free account · explore membership'}
          </span>
          <h1 className="font-display mt-6 text-4xl font-extrabold tracking-tight sm:text-6xl">
            Welcome back, {firstName}.
          </h1>
          <p className="text-on-navy-muted mt-4 max-w-xl text-lg">
            Your workbooks, your progress, all in one place. Pick up right where
            you stopped.
          </p>
        </div>
        <div className="rounded-3xl border border-white/10 bg-white/5 p-5 shadow-2xl backdrop-blur sm:p-7">
          {continueItem ? (
            <div className="flex gap-5 sm:items-center">
              <BuyerBookCover
                slug={continueItem.slug}
                title={continueItem.title}
                className="h-36 w-24 shrink-0 rounded-md shadow-lg"
              />
              <div className="min-w-0 flex-1">
                <p className="text-cobalt-300 text-xs font-bold tracking-[0.18em] uppercase">
                  Continue reading
                </p>
                <h2 className="font-display mt-2 truncate text-2xl font-bold">
                  {continueItem.title}
                </h2>
                <div className="mt-4 flex items-center gap-3">
                  <div className="h-2 flex-1 rounded-full bg-white/10">
                    <div className="bg-cobalt-300 h-2 w-1/3 rounded-full" />
                  </div>
                  <span className="text-sm font-semibold">33%</span>
                </div>
                <p className="text-on-navy-muted mt-3 text-sm">
                  Ready to continue your next lab.
                </p>
                <a
                  href={`/reader/${continueItem.slug}`}
                  className="text-navy-900 hover:bg-cobalt-300 mt-4 inline-flex items-center rounded-xl bg-white px-4 py-2.5 text-sm font-semibold transition"
                >
                  Resume reading{' '}
                  <span className="ml-2" aria-hidden>
                    →
                  </span>
                </a>
              </div>
            </div>
          ) : (
            <div className="py-4">
              <p className="text-cobalt-300 text-xs font-bold tracking-[0.18em] uppercase">
                Start your shelf
              </p>
              <h2 className="font-display mt-2 text-2xl font-bold">
                Nothing in your library yet.
              </h2>
              <p className="text-on-navy-muted mt-2 text-sm">
                Explore practical playbooks and keep the ones you buy here.
              </p>
              <a
                href="/shop"
                className="text-navy-900 hover:bg-cobalt-300 mt-5 inline-flex items-center rounded-xl bg-white px-4 py-2.5 text-sm font-semibold transition"
              >
                Browse the shop{' '}
                <span className="ml-2" aria-hidden>
                  →
                </span>
              </a>
            </div>
          )}
        </div>
      </div>
      <BuyerAccountNav active="library" />
    </header>
  );
}
