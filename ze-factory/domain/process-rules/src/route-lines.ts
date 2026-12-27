import type { WorkState } from '@better-effect/zf-model';

export type RouteFile =
  | 'by-state'
  | 'in-plan'
  | 'in-plan-review'
  | 'in-code-review'
  | 'in-merge'
  | 'pick-an-option';
export interface RouteLine {
  readonly file: RouteFile;
  readonly condition: string;
  readonly handling: 'mechanical' | 'model';
  readonly target: string;
}
export interface RequiredInput {
  readonly states: readonly WorkState[];
  readonly markers: readonly string[];
  readonly what: string;
}

type LineName =
  | 'waits'
  | 'decide'
  | 'asked'
  | 'missingInput'
  | 'missing'
  | 'pullClosed'
  | 'plan'
  | 'planReview'
  | 'red'
  | 'redReview'
  | 'green'
  | 'codeReview'
  | 'merge'
  | 'noState'
  | 'otherwise'
  | 'closed'
  | 'verified'
  | 'planApproved'
  | 'byConclusion'
  | 'conflict'
  | 'failed'
  | 'running'
  | 'approved'
  | 'review'
  | 'mergedOpen'
  | 'withdraw'
  | 'notReady'
  | 'ejected'
  | 'queued'
  | 'queue';

const P = 'responsibilities';
const R = 'routes';

function routeLine(
  file: RouteFile,
  condition: string,
  handling: RouteLine['handling'],
  target = '',
): RouteLine {
  return Object.freeze({ file, condition, handling, target });
}

function buildLines(): Readonly<Record<LineName, RouteLine>> {
  return {
    waits: routeLine('by-state', 'When the issue waits on a person', 'mechanical'),
    decide: routeLine(
      'by-state',
      'When the issue is in decide and holds no other stage label',
      'mechanical',
      `${P}/decide/pick-an-option.md`,
    ),
    asked: routeLine(
      'by-state',
      'When the newest marker is a marker with no ANSWER after it',
      'mechanical',
    ),
    missingInput: routeLine('by-state', 'When an input of the state is missing', 'mechanical'),
    missing: routeLine(
      'by-state',
      'When the issue holds two or more stage labels, or the tests-frozen line disagrees with the frozen commit (ai-sdlc/common-knowledge/tracker/inputs-before-execution.md)',
      'mechanical',
      `${P}/any-stage/stop-an-inconsistent-item.md`,
    ),
    pullClosed: routeLine(
      'by-state',
      'When the item has a PR of its branch, and the PR is closed and not merged',
      'mechanical',
    ),
    plan: routeLine('by-state', 'When the issue is in plan', 'model', `${R}/in-plan.md`),
    planReview: routeLine(
      'by-state',
      'When the issue is in plan review',
      'mechanical',
      `${R}/in-plan-review.md`,
    ),
    red: routeLine('by-state', 'When the issue is in red', 'model', `${R}/in-red.md`),
    redReview: routeLine(
      'by-state',
      'When the issue is in red review',
      'mechanical',
      `${P}/red-review/review-tests.md`,
    ),
    green: routeLine('by-state', 'When the issue is in green', 'model', `${R}/in-green.md`),
    codeReview: routeLine(
      'by-state',
      'When the issue is in code review',
      'mechanical',
      `${R}/in-code-review.md`,
    ),
    merge: routeLine('by-state', 'When the issue is in merge', 'mechanical', `${R}/in-merge.md`),
    noState: routeLine('by-state', 'When the issue has no state', 'mechanical'),
    otherwise: routeLine('by-state', 'Otherwise', 'mechanical'),
    closed: routeLine('in-plan', 'When the issue is closed', 'mechanical'),
    verified: routeLine(
      'in-plan-review',
      'When it is "verified"',
      'mechanical',
      `${P}/plan-review/confirm-a-verification.md`,
    ),
    planApproved: routeLine(
      'in-plan-review',
      'When the newest marker is an approved verdict',
      'mechanical',
      `${P}/plan-review/write-the-plan-verdict.md`,
    ),
    byConclusion: routeLine(
      'in-plan-review',
      'Otherwise',
      'model',
      `${R}/in-plan-review-by-conclusion.md`,
    ),
    conflict: routeLine(
      'in-code-review',
      'When the PR conflicts with the main branch',
      'mechanical',
      `${P}/code-review/return-a-pr-with-a-conflict.md`,
    ),
    failed: routeLine(
      'in-code-review',
      'When a check on the PR failed',
      'mechanical',
      `${P}/code-review/return-a-pr-with-a-failed-check.md`,
    ),
    running: routeLine('in-code-review', 'When a check on the PR still runs', 'mechanical'),
    approved: routeLine(
      'in-code-review',
      'When the newest verdict is a VERDICT: APPROVED for the current head and its verdict status is success',
      'mechanical',
      `${P}/code-review/approve-code.md`,
    ),
    review: routeLine(
      'in-code-review',
      'Otherwise',
      'mechanical',
      `${P}/code-review/review-code.md`,
    ),
    mergedOpen: routeLine(
      'in-merge',
      'When the PR is merged and the issue is still open',
      'mechanical',
    ),
    withdraw: routeLine(
      'in-merge',
      'When the head is not the approved commit',
      'mechanical',
      `${P}/merge/withdraw-a-merge-after-a-new-commit.md`,
    ),
    notReady: routeLine(
      'in-merge',
      'When the PR is not merge-ready any more',
      'mechanical',
      `${P}/merge/withdraw-a-merge-that-is-not-ready.md`,
    ),
    ejected: routeLine(
      'in-merge',
      'When the queue ejected the PR',
      'mechanical',
      `${R}/in-merge-after-an-ejection.md`,
    ),
    queued: routeLine(
      'in-merge',
      'When the PR is merged, or it is in the merge queue (entry set) for the approved head',
      'mechanical',
    ),
    queue: routeLine('in-merge', 'Otherwise', 'mechanical', `${P}/merge/queue-a-merge.md`),
  };
}

export const L = Object.freeze(buildLines());

function buildPick(): Readonly<Record<'open' | 'agreed' | 'own' | 'ownWorker', RouteLine>> {
  return {
    open: routeLine(
      'pick-an-option',
      'the decision is not open: a question or a disagreement',
      'mechanical',
    ),
    agreed: routeLine('pick-an-option', 'the decision is not open: the models agree', 'mechanical'),
    own: routeLine('pick-an-option', 'a pick of your vendor stands', 'mechanical'),
    ownWorker: routeLine('pick-an-option', 'a pick of your worker id stands', 'mechanical'),
  };
}

export const PICK = Object.freeze(buildPick());

export const ROUTE_LINES: readonly RouteLine[] = Object.freeze(Object.values(L));

function requiredInputs(): readonly RequiredInput[] {
  return [
    {
      states: ['plan-review'],
      markers: ['plan-ready', 'verified'],
      what: 'a plan-ready or verified marker',
    },
    { states: ['red'], markers: ['verdict-approved'], what: 'an approving plan verdict' },
    { states: ['red-review'], markers: ['tests-ready'], what: 'a tests-ready marker' },
    {
      states: ['code-review'],
      markers: ['implementation-ready'],
      what: 'an implementation-ready marker',
    },
    {
      states: ['green', 'code-review', 'merge'],
      markers: ['tests-ready'],
      what: 'a frozen commit',
    },
  ];
}

export const REQUIRED_INPUTS: readonly RequiredInput[] = Object.freeze(requiredInputs());

function splitLine(switchLine: string): { readonly condition: string; readonly rest: string } {
  const bare = switchLine.replace(/^\s*-\s*/u, '').replaceAll(/<fact>.*?<\/fact>/gu, '');
  let inCode = false;
  let end = bare.length;
  for (let at = 0; at < bare.length; at += 1) {
    const char = bare.charAt(at);
    if (char === '`') inCode = !inCode;
    if (!inCode && char === ':' && bare.charAt(at + 1) === ' ') {
      end = at;
      break;
    }
  }
  return {
    condition: bare.slice(0, end).replaceAll('`', '').replaceAll(/\s+/gu, ' ').trim(),
    rest: bare.slice(end),
  };
}

export function conditionOf(switchLine: string): string {
  return splitLine(switchLine).condition;
}

export function targetOf(switchLine: string, folder: string): string {
  const path = /\b(?:read|with) `([^`]+\.md)`/u.exec(splitLine(switchLine).rest)?.[1] ?? '';
  return path.startsWith(`${folder}/`) ? path.slice(folder.length + 1) : path;
}

export function routeSteps(stage: string): readonly string[] {
  const entry = new Map([
    ['plan', L.plan],
    ['plan-review', L.planReview],
    ['red', L.red],
    ['red-review', L.redReview],
    ['green', L.green],
    ['code-review', L.codeReview],
    ['merge', L.merge],
    ['decide', L.decide],
  ]).get(stage);
  if (!entry) return [];
  const file = (target: string) => target.split('/').at(-1)?.replace(/\.md$/u, '') ?? '';
  return [entry, ...ROUTE_LINES.filter((line) => line.file === file(entry.target))]
    .map((line) => file(line.target))
    .filter(Boolean);
}
