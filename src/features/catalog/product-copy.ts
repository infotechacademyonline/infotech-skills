export interface ProductCopy {
  promise: string;
  learn: readonly string[];
  labs: readonly { title: string; summary: string }[];
}

const COPY: Record<string, ProductCopy> = {
  'power-bi-portfolio-mastery': {
    promise: 'Turn a messy dataset into a portfolio-ready Power BI story.',
    learn: [
      'Shape a clean model from a practical business dataset.',
      'Choose measures and visuals that answer a decision, not just look busy.',
      'Build a dashboard walkthrough you can explain in an interview.',
      'Package your work with a clear portfolio readme and next steps.',
    ],
    labs: [
      {
        title: 'Define the decision',
        summary: 'Turn a vague reporting request into a useful brief.',
      },
      {
        title: 'Prepare the model',
        summary: 'Clean, relate and validate the data before you design.',
      },
      {
        title: 'Build the measures',
        summary: 'Create measures that make the important comparisons obvious.',
      },
      {
        title: 'Design the dashboard',
        summary: 'Use hierarchy and context so a reader knows where to look.',
      },
      {
        title: 'Present the portfolio piece',
        summary: 'Write the story that makes your work easy to review.',
      },
    ],
  },
  'trace-incident-investigation': {
    promise:
      'Run a repeatable incident investigation from first signal to final report.',
    learn: [
      'Triage an alert without losing the evidence trail.',
      'Use the TRACE method to structure your investigation.',
      'Separate facts, assumptions and follow-up questions.',
      'Write a concise report that another analyst can act on.',
    ],
    labs: [
      {
        title: 'Start with the signal',
        summary: 'Scope the incident and record what is known.',
      },
      {
        title: 'Build the timeline',
        summary: 'Put events in order and identify the first useful pivot.',
      },
      {
        title: 'Test the hypothesis',
        summary: 'Follow evidence instead of guessing at the cause.',
      },
      {
        title: 'Contain and recover',
        summary: 'Choose practical actions that reduce further risk.',
      },
      {
        title: 'Write the report',
        summary: 'Leave a clear record for the next responder.',
      },
    ],
  },
  'incident-investigation-lab': {
    promise:
      'Practise the fundamentals of incident response with guided scenarios.',
    learn: [
      'Move from alert intake to a focused investigation plan.',
      'Collect useful evidence while preserving context.',
      'Explain severity and impact in plain language.',
      'Finish with actions a team can actually own.',
    ],
    labs: [
      {
        title: 'Triage the alert',
        summary: 'Decide what deserves attention first.',
      },
      {
        title: 'Capture the evidence',
        summary: 'Create a useful evidence checklist.',
      },
      {
        title: 'Map the impact',
        summary: 'Identify affected systems, users and data.',
      },
      {
        title: 'Recommend next actions',
        summary: 'Turn findings into a practical response plan.',
      },
    ],
  },
  'cloud-security': {
    promise:
      'Harden a cloud environment with checks you can repeat on every project.',
    learn: [
      'Review identity, network and storage controls.',
      'Spot risky defaults before they become incidents.',
      'Prioritise fixes by impact and effort.',
      'Document a cloud security baseline for your team.',
    ],
    labs: [
      {
        title: 'Map the cloud surface',
        summary: 'Find the accounts and services that matter.',
      },
      {
        title: 'Lock down identity',
        summary: 'Reduce privilege without blocking useful work.',
      },
      {
        title: 'Review network exposure',
        summary: 'Trace paths into the environment.',
      },
      {
        title: 'Create the baseline',
        summary: 'Turn checks into a repeatable review.',
      },
    ],
  },
  'python-automation-builder': {
    promise: 'Build small Python automations that remove repetitive work.',
    learn: [
      'Break a manual task into a clear scriptable workflow.',
      'Work safely with files, inputs and errors.',
      'Add tests so automation stays trustworthy.',
      'Package a script another person can run.',
    ],
    labs: [
      {
        title: 'Choose the right task',
        summary: 'Find a safe, high-value first automation.',
      },
      {
        title: 'Build the script',
        summary: 'Turn the workflow into readable Python.',
      },
      {
        title: 'Handle failures',
        summary: 'Make the happy path and the edge cases explicit.',
      },
      {
        title: 'Ship the tool',
        summary: 'Document setup, usage and maintenance.',
      },
    ],
  },
  'it-job-ready': {
    promise: 'Turn your IT practice into evidence an employer can understand.',
    learn: [
      'Translate hands-on work into clear CV evidence.',
      'Build interview stories from real troubleshooting decisions.',
      'Choose a portfolio project that shows how you think.',
      'Create a practical job-search rhythm you can sustain.',
    ],
    labs: [
      {
        title: 'Choose your target role',
        summary: 'Match your next project to the job you want.',
      },
      {
        title: 'Write the evidence',
        summary: 'Show the problem, action and result.',
      },
      {
        title: 'Practise the interview',
        summary: 'Answer with structure and specifics.',
      },
      {
        title: 'Plan the search',
        summary: 'Build a weekly system for applications and learning.',
      },
    ],
  },
};

const TRACK_DEFAULTS: Record<string, ProductCopy> = {
  cybersecurity: {
    promise:
      'Practise a focused security workflow with realistic hands-on scenarios.',
    learn: [
      'Scope the problem clearly.',
      'Follow evidence to a useful finding.',
      'Choose a practical next action.',
      'Write down what another teammate needs to know.',
    ],
    labs: [
      {
        title: 'Frame the problem',
        summary: 'Turn the scenario into a clear working brief.',
      },
      {
        title: 'Work the evidence',
        summary: 'Follow the signals that change your decision.',
      },
      {
        title: 'Share the outcome',
        summary: 'Leave a concise record and next step.',
      },
    ],
  },
  'cloud-devops': {
    promise: 'Build a repeatable path from setup to a reliable deployment.',
    learn: [
      'Diagnose the environment.',
      'Automate the repeatable parts.',
      'Test before you ship.',
      'Document the handover.',
    ],
    labs: [
      {
        title: 'Prepare the environment',
        summary: 'Make the starting state observable.',
      },
      { title: 'Fix and automate', summary: 'Remove the manual bottleneck.' },
      {
        title: 'Deploy with confidence',
        summary: 'Verify the outcome and record the runbook.',
      },
    ],
  },
  'data-analytics': {
    promise: 'Turn a practical data question into a result you can explain.',
    learn: [
      'Clarify the decision behind the analysis.',
      'Prepare trustworthy data.',
      'Choose a useful view.',
      'Communicate the result.',
    ],
    labs: [
      {
        title: 'Frame the question',
        summary: 'Start with the decision, not the chart.',
      },
      {
        title: 'Prepare the data',
        summary: 'Clean and validate before analysing.',
      },
      {
        title: 'Tell the story',
        summary: 'Make the result useful to a real reader.',
      },
    ],
  },
  'programming-ai': {
    promise: 'Use code and AI tools to make a real project move forward.',
    learn: [
      'Break work into small, testable steps.',
      'Use tools without outsourcing judgement.',
      'Debug with evidence.',
      'Ship a clear result.',
    ],
    labs: [
      {
        title: 'Define the build',
        summary: 'Choose a useful outcome and constraints.',
      },
      {
        title: 'Make the first pass',
        summary: 'Build a small version that can be tested.',
      },
      {
        title: 'Improve and ship',
        summary: 'Fix the rough edges and document the result.',
      },
    ],
  },
  career: {
    promise:
      'Make your next career step concrete, visible and easier to explain.',
    learn: [
      'Choose a clear target.',
      'Collect evidence of your skills.',
      'Practise the conversation.',
      'Build a next-step routine.',
    ],
    labs: [
      {
        title: 'Pick the target',
        summary: 'Define the role and outcome you want.',
      },
      {
        title: 'Build the evidence',
        summary: 'Turn practice into a credible artefact.',
      },
      {
        title: 'Make the move',
        summary: 'Plan the next applications, conversations and improvements.',
      },
    ],
  },
};

export function productCopy(slug: string, trackSlug?: string): ProductCopy {
  const fallback = TRACK_DEFAULTS.career;
  if (!fallback) {
    throw new Error('Career product copy is not configured.');
  }

  return COPY[slug] ?? TRACK_DEFAULTS[trackSlug ?? 'career'] ?? fallback;
}
