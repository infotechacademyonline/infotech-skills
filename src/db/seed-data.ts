/**
 * seed-data.ts
 * The real catalogue from blueprint section 4: 6 tracks and 19 workbooks.
 * Called by: src/db/seed.ts.
 *
 * Data only, no database code, so it can be read and corrected by someone
 * who does not write TypeScript — which matters, because section 4 says the
 * prices are "starting suggestions for the team to confirm".
 *
 * Deliberately absent: subtitles and descriptions. Section 4 lists "who
 * writes the product descriptions and makes cover mockups?" as an open
 * question for the team, so inventing nineteen marketing promises here would
 * be putting words in their mouth and would look authoritative once seeded.
 * The product page handles the empty case (blueprint section 7 requires all
 * five screen states).
 */

/** A topic shoppers browse by. `colourToken` names a CSS token, never a hex value. */
export interface TrackSeed {
  slug: string;
  name: string;
  icon: string;
  colourToken: string;
  sortOrder: number;
}

export const TRACKS: readonly TrackSeed[] = [
  {
    slug: 'cybersecurity',
    name: 'Cybersecurity',
    icon: 'shield-check',
    colourToken: 'track-cybersecurity',
    sortOrder: 1,
  },
  {
    slug: 'cloud-devops',
    name: 'Cloud & DevOps',
    icon: 'cloud',
    colourToken: 'track-cloud',
    sortOrder: 2,
  },
  {
    slug: 'data-analytics',
    name: 'Data & Analytics',
    icon: 'chart-column',
    colourToken: 'track-data',
    sortOrder: 3,
  },
  {
    slug: 'programming-ai',
    name: 'Programming & AI',
    icon: 'code',
    colourToken: 'track-programming',
    sortOrder: 4,
  },
  {
    slug: 'networking-support',
    name: 'Networking & Support',
    icon: 'network',
    colourToken: 'track-networking',
    sortOrder: 5,
  },
  {
    slug: 'career',
    name: 'Career',
    icon: 'briefcase',
    colourToken: 'track-career',
    sortOrder: 6,
  },
] as const;

export type SeedLevel =
  | 'beginner'
  | 'beginner_intermediate'
  | 'intermediate'
  | 'all_levels';

export interface ProductSeed {
  /** Position in the blueprint's table, kept so the two can be compared. */
  n: number;
  slug: string;
  title: string;
  /** The marketplace format; omitted entries remain playbooks (PDFs). */
  type?: 'pdf' | 'bundle' | 'video_course' | 'file_pack';
  trackSlugs: readonly string[];
  level: SeedLevel;
  /**
   * Whole cents, written out rather than computed from dollars. $29 is 2900.
   * Null means not sold for money: CertReady is free in exchange for an
   * email, so it gets no price row at all rather than a row saying zero.
   */
  priceCents: number | null;
  isFree?: boolean;
}

/**
 * The 19 workbooks, in the blueprint's own order.
 *
 * Prices are section 4's suggestions, to be confirmed by the team. They live
 * here only to seed a local database; production prices are rows in the
 * `prices` table, read from there and never from code.
 */
export const PRODUCTS: readonly ProductSeed[] = [
  {
    n: 1,
    slug: 'trace-incident-investigation',
    title: 'TRACE Cybersecurity Incident Investigation Workbook',
    trackSlugs: ['cybersecurity'],
    level: 'intermediate',
    priceCents: 2900,
  },
  {
    n: 2,
    slug: 'incident-investigation-lab',
    title: 'Cybersecurity Incident Investigation Lab Workbook',
    trackSlugs: ['cybersecurity'],
    level: 'beginner_intermediate',
    priceCents: 2900,
  },
  {
    n: 3,
    slug: 'cloud-security',
    title: 'Cloud Security Workbook',
    trackSlugs: ['cybersecurity'],
    level: 'intermediate',
    priceCents: 2900,
  },
  {
    n: 4,
    slug: 'azure-deployment-lab',
    title: 'Azure Deployment Lab Workbook',
    type: 'file_pack',
    trackSlugs: ['cloud-devops'],
    level: 'intermediate',
    priceCents: 2900,
  },
  {
    n: 5,
    slug: 'dev-environment-fix-lab',
    title: 'Development Environment Fix Lab Workbook',
    trackSlugs: ['cloud-devops'],
    level: 'beginner',
    priceCents: 1900,
  },
  {
    n: 6,
    slug: 'automated-testing-starter-lab',
    title: 'Automated Testing Starter Lab Workbook',
    type: 'bundle',
    trackSlugs: ['cloud-devops'],
    level: 'beginner',
    priceCents: 1900,
  },
  {
    n: 7,
    slug: 'sql-performance',
    title: 'SQL Performance Workbook',
    trackSlugs: ['data-analytics'],
    level: 'intermediate',
    priceCents: 2900,
  },
  {
    n: 8,
    slug: 'power-bi-portfolio-mastery',
    title: 'Power BI Portfolio Mastery Workbook',
    type: 'video_course',
    trackSlugs: ['data-analytics'],
    level: 'intermediate',
    priceCents: 2900,
  },
  {
    n: 9,
    slug: 'power-bi-dashboard-builder',
    title: 'Power BI Dashboard Builder (Printable Analysis Workbook)',
    trackSlugs: ['data-analytics'],
    level: 'beginner',
    priceCents: 2400,
  },
  {
    n: 10,
    slug: 'python-automation-builder',
    title: 'Python Automation Builder (Student Workbook)',
    trackSlugs: ['programming-ai'],
    level: 'beginner',
    priceCents: 2400,
  },
  {
    n: 11,
    slug: 'ai-code-fix-lab',
    title: 'AI Code Fix Lab Workbook',
    trackSlugs: ['programming-ai'],
    level: 'intermediate',
    priceCents: 2400,
  },
  {
    n: 12,
    slug: 'ai-skills-pathfinder',
    title: 'AI Skills Pathfinder Workbook',
    type: 'bundle',
    trackSlugs: ['programming-ai'],
    level: 'beginner',
    priceCents: 1900,
  },
  {
    n: 13,
    slug: 'codebase-navigator',
    title: 'Codebase Navigator Workbook',
    trackSlugs: ['programming-ai'],
    level: 'beginner_intermediate',
    priceCents: 2400,
  },
  {
    n: 14,
    slug: 'code-to-portfolio',
    title: 'Code to Portfolio Workbook',
    trackSlugs: ['programming-ai'],
    level: 'beginner',
    priceCents: 2400,
  },
  {
    n: 15,
    slug: 'network-troubleshooting-lab',
    title: 'Network Troubleshooting Lab Workbook',
    trackSlugs: ['networking-support'],
    level: 'beginner',
    priceCents: 2400,
  },
  {
    n: 16,
    slug: 'it-job-ready',
    title: 'IT Job Ready Workbook',
    trackSlugs: ['career'],
    level: 'all_levels',
    priceCents: 1900,
  },
  {
    n: 17,
    slug: 'it-career-pathfinder-lab',
    title: 'IT Career Pathfinder Lab Workbook',
    trackSlugs: ['career'],
    level: 'beginner',
    priceCents: 1900,
  },
  {
    n: 18,
    slug: 'techdocs-made-simple-answers',
    title: 'TechDocs Made Simple — Completed Answers',
    trackSlugs: ['career'],
    level: 'all_levels',
    priceCents: 1400,
  },
  {
    n: 19,
    slug: 'certready',
    title: 'CertReady Workbook',
    trackSlugs: ['career'],
    level: 'all_levels',
    priceCents: null,
    isFree: true,
  },
] as const;
