import type { WorkState } from './model.ts';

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
  | 'missing'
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
  | 'withdraw'
  | 'notReady'
  | 'ejected'
  | 'queued'
  | 'queue';

function routeLine(file: RouteFile, condition: string, handling: RouteLine['handling']): RouteLine {
  return Object.freeze({ file, condition, handling });
}

function buildLines(): Readonly<Record<LineName, RouteLine>> {
  return {
    waits: routeLine('by-state', 'When the issue waits on a person', 'mechanical'),
    decide: routeLine(
      'by-state',
      'When the issue is in decide and holds no other stage label',
      'mechanical',
    ),
    asked: routeLine(
      'by-state',
      'When the newest marker is a marker with no ANSWER after it',
      'mechanical',
    ),
    missing: routeLine(
      'by-state',
      'When an input of the state is missing, the issue holds two or more stage labels, or the tests-frozen line disagrees with the frozen commit (ai-sdlc/common-knowledge/tracker/inputs-before-execution.md)',
      'mechanical',
    ),
    plan: routeLine('by-state', 'When the issue is in plan', 'model'),
    planReview: routeLine('by-state', 'When the issue is in plan review', 'mechanical'),
    red: routeLine('by-state', 'When the issue is in red', 'model'),
    redReview: routeLine('by-state', 'When the issue is in red review', 'mechanical'),
    green: routeLine('by-state', 'When the issue is in green', 'model'),
    codeReview: routeLine('by-state', 'When the issue is in code review', 'mechanical'),
    merge: routeLine('by-state', 'When the issue is in merge', 'mechanical'),
    noState: routeLine('by-state', 'When the issue has no state', 'mechanical'),
    otherwise: routeLine('by-state', 'Otherwise', 'mechanical'),
    closed: routeLine('in-plan', 'When the issue is closed', 'mechanical'),
    verified: routeLine('in-plan-review', 'When it is "verified"', 'mechanical'),
    planApproved: routeLine(
      'in-plan-review',
      'When the newest marker is an approved verdict',
      'mechanical',
    ),
    byConclusion: routeLine('in-plan-review', 'Otherwise', 'model'),
    conflict: routeLine(
      'in-code-review',
      'When the PR conflicts with the main branch',
      'mechanical',
    ),
    failed: routeLine('in-code-review', 'When a check on the PR failed', 'mechanical'),
    running: routeLine('in-code-review', 'When a check on the PR still runs', 'mechanical'),
    approved: routeLine(
      'in-code-review',
      'When the newest verdict is a VERDICT: APPROVED for the current head and its verdict status is success',
      'mechanical',
    ),
    review: routeLine('in-code-review', 'Otherwise', 'mechanical'),
    withdraw: routeLine('in-merge', 'When the head is not the approved commit', 'mechanical'),
    notReady: routeLine('in-merge', 'When the PR is not merge-ready any more', 'mechanical'),
    ejected: routeLine('in-merge', 'When the queue ejected the PR', 'mechanical'),
    queued: routeLine(
      'in-merge',
      'When the PR is merged, or it is in the merge queue (mergeQueueEntry set) for the approved head',
      'mechanical',
    ),
    queue: routeLine('in-merge', 'Otherwise', 'mechanical'),
  };
}

export const L = Object.freeze(buildLines());

function buildPick(): Readonly<Record<'open' | 'agreed' | 'own', RouteLine>> {
  return {
    open: routeLine(
      'pick-an-option',
      'the decision is not open: a question or a disagreement',
      'mechanical',
    ),
    agreed: routeLine('pick-an-option', 'the decision is not open: the models agree', 'mechanical'),
    own: routeLine('pick-an-option', 'a pick of your vendor stands', 'mechanical'),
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

export function conditionOf(switchLine: string): string {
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
  return bare.slice(0, end).replaceAll('`', '').replaceAll(/\s+/gu, ' ').trim();
}
