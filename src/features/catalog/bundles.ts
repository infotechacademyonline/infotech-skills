export interface BundleDefinition {
  slug: string;
  name: string;
  description: string;
  productSlugs: readonly string[];
  accent: 'navy' | 'cobalt' | 'violet';
}

/** Editorial bundles are composed from catalogue products, never new SKUs. */
export const BUNDLES: readonly BundleDefinition[] = [
  {
    slug: 'cybersecurity-pack',
    name: 'Cybersecurity Pack',
    description: 'From your first investigation to securing the cloud.',
    productSlugs: [
      'incident-investigation-lab',
      'trace-incident-investigation',
      'cloud-security',
    ],
    accent: 'navy',
  },
  {
    slug: 'data-analyst-pack',
    name: 'Data Analyst Pack',
    description: 'SQL and Power BI, ready for your portfolio.',
    productSlugs: [
      'sql-performance',
      'power-bi-portfolio-mastery',
      'power-bi-dashboard-builder',
    ],
    accent: 'cobalt',
  },
  {
    slug: 'developer-starter-pack',
    name: 'Developer Starter Pack',
    description: 'Set up, test, automate and ship real code.',
    productSlugs: [
      'dev-environment-fix-lab',
      'automated-testing-starter-lab',
      'python-automation-builder',
      'codebase-navigator',
      'code-to-portfolio',
    ],
    accent: 'cobalt',
  },
  {
    slug: 'ai-builder-pack',
    name: 'AI Builder Pack',
    description: 'Use AI tools to write, fix and automate.',
    productSlugs: [
      'ai-skills-pathfinder',
      'ai-code-fix-lab',
      'python-automation-builder',
    ],
    accent: 'violet',
  },
  {
    slug: 'career-launch-pack',
    name: 'Career Launch Pack',
    description: 'Plan your path, then get the job. CertReady included.',
    productSlugs: [
      'it-career-pathfinder-lab',
      'it-job-ready',
      'techdocs-made-simple-answers',
      'certready',
    ],
    accent: 'violet',
  },
] as const;

export function bundleBySlug(slug: string) {
  return BUNDLES.find((bundle) => bundle.slug === slug) ?? null;
}
