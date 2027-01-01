export function parkedP3(issue: {
  readonly labels: readonly string[];
  readonly blocking: number;
}): boolean {
  return issue.labels.includes('priority:P3') && !(issue.blocking > 0);
}

export const DELIVERY = Object.freeze([
  'plan',
  'plan-review',
  'red',
  'red-review',
  'green',
  'code-review',
  'merge',
] as const);
export const FLOWS = Object.freeze([
  'Delivery',
  'Process',
  'Decision',
  'System change',
  'Tracking',
  'Unclassified',
] as const);
export type Flow = (typeof FLOWS)[number];
export const KINDS = Object.freeze([
  'Bug fixes',
  'Tech debt',
  'Hotfixes',
  'Refactors',
  'Features',
  'Tooling',
] as const);
export type WorkKind = (typeof KINDS)[number];
export type WorkflowName = WorkKind | Exclude<Flow, 'Unclassified'>;
export interface WorkflowInput {
  readonly labels: readonly string[];
  readonly title: string;
  readonly body?: string;
  readonly mentionsDebt?: boolean;
}
export interface StageDefinition {
  readonly actor: string;
  readonly action: string;
  readonly check: string;
  readonly review: boolean;
  readonly code: boolean;
}
function stage(
  actor: string,
  action: string,
  check: string,
  review = false,
  code = false,
): StageDefinition {
  return { actor, action, check, review, code };
}
export const STAGES: Readonly<Record<string, StageDefinition>> = Object.freeze({
  plan: Object.freeze(
    stage('Planner', 'Write a plan', 'A second reviewer checks scope, risks and expected results.'),
  ),
  'plan-review': Object.freeze(
    stage(
      'Plan reviewer',
      'Review the plan',
      'Check the request against the plan. Return unclear or incomplete plans.',
      true,
    ),
  ),
  red: Object.freeze(
    stage(
      'Test writer',
      'Write tests',
      'The director runs checks. A reviewer checks the test against the plan.',
      false,
      true,
    ),
  ),
  'red-review': Object.freeze(
    stage(
      'Test reviewer',
      'Review tests',
      'Check what the tests prove and which revision they cover.',
      true,
    ),
  ),
  green: Object.freeze(
    stage(
      'Developer',
      'Implement the change',
      'The director runs the project checks before a push. A reviewer checks the result.',
      false,
      true,
    ),
  ),
  'code-review': Object.freeze(
    stage(
      'Code reviewer',
      'Review the change',
      'Compare the diff and test results with the approved plan. Return failures to the author.',
      true,
    ),
  ),
  merge: Object.freeze(
    stage(
      'Merge reviewer',
      'Check and merge',
      'Confirm approval still matches the latest commit and all required checks passed.',
      true,
    ),
  ),
  decide: Object.freeze(
    stage(
      'Two AI reviewers',
      'Choose independently',
      'Two different providers must vote independently. Ask the owner if they disagree.',
    ),
  ),
  approval: Object.freeze(
    stage('Owner', 'Approve or reject', 'A person accepts or rejects the recommendation.', true),
  ),
});
export interface Blueprint {
  readonly stages: readonly string[];
  readonly goal: string;
  readonly steps: Readonly<Record<string, string>>;
  readonly proof: string;
  readonly requireTests: boolean;
}
function delivery(
  goal: string,
  plan: string,
  test: string,
  change: string,
  proof: string,
  requireTests = false,
): Blueprint {
  return { stages: DELIVERY, goal, steps: { plan, red: test, green: change }, proof, requireTests };
}
export const WORKFLOWS: Readonly<Record<WorkflowName, Blueprint>> = Object.freeze({
  Delivery: Object.freeze(
    delivery(
      'Deliver the requested change',
      'Define the expected result',
      'Test the requirement',
      'Implement the plan',
      'Show how the result meets the request.',
    ),
  ),
  Features: Object.freeze(
    delivery(
      'Give someone a new capability',
      'Define who needs it and why',
      'Test acceptance criteria',
      'Build the feature',
      'Show a user scenario, the expected result and evidence for each acceptance criterion.',
      true,
    ),
  ),
  'Bug fixes': Object.freeze(
    delivery(
      'Stop a reported failure from happening again',
      'Reproduce and isolate the cause',
      'Write a failing regression test',
      'Fix the cause',
      'Show how to reproduce the bug and the expected and actual behavior. If reproduction fails, request more evidence. Confirm the test fails before the fix and passes afterwards.',
      true,
    ),
  ),
  Refactors: Object.freeze(
    delivery(
      'Improve the structure without changing behavior',
      'Record current behavior',
      'Cover existing behavior',
      'Refactor in small steps',
      'Compare behavior before and after, including public interfaces.',
    ),
  ),
  'Tech debt': Object.freeze(
    delivery(
      'Remove a measurable maintenance cost',
      'Measure the current cost',
      'Capture a baseline',
      'Remove the source of debt',
      'Compare the same measure before and after. Keep existing behavior covered.',
    ),
  ),
  Tooling: Object.freeze(
    delivery(
      'Make a development task easier',
      'Identify the affected tools',
      'Check supported environments',
      'Update the tool',
      'Show a representative run and check compatibility with existing users.',
    ),
  ),
  Hotfixes: Object.freeze(
    delivery(
      'Restore service safely',
      'Assess impact and mitigation',
      'Reproduce the failure',
      'Apply the smallest safe fix',
      'Record impact, rollback steps and how to verify recovery. Keep review and checks.',
    ),
  ),
  'System change': Object.freeze(
    delivery(
      'Protect the factory itself',
      'Assess scope and rollback',
      'Test safety boundaries',
      'Change the protected system',
      'Document risks, recovery and the human responsible for merge.',
    ),
  ),
  Process: Object.freeze(
    delivery(
      'Improve how work is done',
      'Identify a process failure',
      'Test the affected routes',
      'Update the procedure',
      'Validate affected routes and check that responsibilities remain reachable.',
    ),
  ),
  Decision: Object.freeze({
    stages: Object.freeze(['decide', 'approval']),
    goal: 'Choose between options',
    steps: Object.freeze({}),
    proof: 'Record the independent votes and the owner’s decision.',
    requireTests: false,
  }),
  Tracking: Object.freeze({
    stages: Object.freeze([]),
    goal: 'Coordinate an epic',
    steps: Object.freeze({}),
    proof: 'Check child issues and validate the combined result before closing.',
    requireTests: false,
  }),
});
export function mentionsDebt(text: string): boolean {
  return /\btech(?:nical)?[ -]debt\b/iu.test(text);
}
export function kindMatch(
  kind: WorkKind,
  title: string,
  labels: readonly string[],
  debt: boolean,
): boolean {
  const debtMatch = () => debt || mentionsDebt(title) || labels.some(mentionsDebt);
  switch (kind) {
    case 'Hotfixes':
      return labels.includes('priority:hotfix');
    case 'Tech debt':
      return debtMatch();
    case 'Bug fixes':
      return (
        /^(?:fix|bugfix|bug)(?:\([^)]*\))?!?:/iu.test(title) ||
        labels.some((l) => ['bug', 'kind:bug', 'type:bug'].includes(l))
      );
    case 'Refactors':
      return /^refactor(?:\([^)]*\))?!?:/iu.test(title) || labels.includes('kind:refactor');
    case 'Features':
      return (
        /^feat(?:\([^)]*\))?!?:/iu.test(title) ||
        labels.some((l) => ['kind:feature', 'feature', 'type:feature'].includes(l))
      );
    case 'Tooling':
      return labels.includes('kind:tooling');
  }
}
export const TRACKING_LABELS: readonly string[] = Object.freeze([
  'epic',
  'kind:tracking',
  'kind:sweep-log',
  'kind:question-queue',
]);
export function workflow(labels: readonly string[]): Flow {
  if (labels.some((l) => ['kind:decision', 'stage:decide', 'stage:approval'].includes(l)))
    return 'Decision';
  if (labels.includes('system-change')) return 'System change';
  if (labels.includes('process') || labels.includes('kind:process-polish')) return 'Process';
  if (labels.some((l) => TRACKING_LABELS.includes(l))) return 'Tracking';
  return DELIVERY.some((s) => labels.includes(`stage:${s}`)) ||
    labels.some((l) => l.startsWith('scope:'))
    ? 'Delivery'
    : 'Unclassified';
}
export function workflowOf(item: WorkflowInput): WorkflowName {
  const group = workflow(item.labels);
  if (group !== 'Delivery' && group !== 'Unclassified') return group;
  for (const kind of [
    'Bug fixes',
    'Tooling',
    'Refactors',
    'Features',
    'Tech debt',
    'Hotfixes',
  ] as const) {
    if (
      kindMatch(kind, item.title, item.labels, item.mentionsDebt ?? mentionsDebt(item.body ?? ''))
    )
      return kind;
  }
  return 'Delivery';
}
export function stepOf(name: WorkflowName, key: string): string {
  const def = WORKFLOWS[name];
  return def.steps[key] ?? STAGES[key]?.action ?? key;
}
export function workflowCheck(name: WorkflowName, key: string, urgent: boolean): string {
  const def = WORKFLOWS[name];
  return [
    `${name} · ${stepOf(name, key)}`,
    def.proof,
    urgent && name !== 'Hotfixes' ? WORKFLOWS.Hotfixes.proof : '',
    STAGES[key]?.check,
    def.requireTests
      ? 'New work must pass through test writing and test review before implementation.'
      : '',
  ]
    .filter(Boolean)
    .join(' ');
}

export function allowedTarget(
  name: WorkflowName,
  from: string,
  row: string | undefined,
  target: string,
): boolean {
  return (
    !WORKFLOWS[name].requireTests ||
    target !== 'green' ||
    (from !== 'plan' && from !== 'plan-review' && row !== 'red-no-red-files-repair')
  );
}

export function isWorkflow(name: string): name is WorkflowName {
  return Object.hasOwn(WORKFLOWS, name);
}
