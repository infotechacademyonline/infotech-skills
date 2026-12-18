import {
  ArrowRight,
  BriefcaseBusiness,
  ChartNoAxesCombined,
  Cloud,
  Code2,
  Network,
  ShieldCheck,
} from 'lucide-react';
import Link from 'next/link';

type StoreTrack = {
  id: string;
  slug: string;
  name: string;
  blurb?: string;
};

const TRACK_STYLES = [
  'bg-navy-900 text-on-navy',
  'bg-[#eef2ff] text-navy-900',
  'bg-[#e4f6ff] text-navy-900',
  'bg-[#2d64e8] text-on-navy',
  'bg-[#f0f3f8] text-navy-900',
  'bg-[#5145e5] text-on-navy',
] as const;

const ICONS = [
  ShieldCheck,
  Cloud,
  ChartNoAxesCombined,
  Code2,
  Network,
  BriefcaseBusiness,
] as const;

export function StoreTrackGrid({ tracks }: { tracks: StoreTrack[] }) {
  return (
    <ul className="grid list-none gap-3 p-0 sm:grid-cols-2 lg:grid-cols-3">
      {tracks.slice(0, 6).map((track, index) => {
        const Icon = ICONS[index] ?? ShieldCheck;
        const tone = TRACK_STYLES[index] ?? TRACK_STYLES[0];
        return (
          <li key={track.id}>
            <Link
              href={`/shop?track=${track.slug}`}
              className={`group flex min-h-36 flex-col justify-between rounded-2xl p-5 transition-transform hover:-translate-y-1 ${tone}`}
            >
              <span className="grid size-8 place-items-center rounded-lg bg-white/15">
                <Icon className="size-4" aria-hidden />
              </span>
              <span className="mt-6 flex items-end justify-between gap-3">
                <span>
                  <span className="font-display block text-lg font-bold">
                    {track.name}
                  </span>
                  <span className="mt-1 block text-xs opacity-75">
                    {track.blurb ?? 'Practical resources for your next step.'}
                  </span>
                </span>
                <ArrowRight
                  className="size-4 shrink-0 transition-transform group-hover:translate-x-1"
                  aria-hidden
                />
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
