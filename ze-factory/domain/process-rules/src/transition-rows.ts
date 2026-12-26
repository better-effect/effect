import type { EffectKind, ReleaseReason, WorkState } from '@better-effect/zf-model';
import { ALWAYS_MARKERS } from './marker-keys.ts';
import type { MarkerKey } from './marker-keys.ts';

export type Stage = WorkState | 'approval';
export type Target =
  | Stage
  | 'closed-completed'
  | 'closed-not-planned'
  | 'same'
  | 'before-frozen-line'
  | 'earlier-review';
export type Events =
  | { readonly kind: 'none' }
  | { readonly kind: 'all' | 'one-of' | 'optional'; readonly markers: readonly MarkerKey[] };
export interface RowRule {
  readonly key: string;
  readonly from: readonly Stage[];
  readonly to: readonly Target[];
  readonly events: Events;
  readonly release: 'before-swap' | 'after-swap';
  readonly reason: ReleaseReason | undefined;
  readonly evidence: readonly MarkerKey[] | undefined;
  readonly labels: readonly string[];
  readonly settledFrom?: readonly Stage[] | undefined;
}
export interface TransitionTable {
  readonly rules: ReadonlyMap<string, RowRule>;
}
const NOT_WORKER_ROWS: readonly string[] = Object.freeze([
  'take-into-plan',
  'adopt-a-pr',
  'quorum-short',
  'quorum-reachable',
  'quorum-unreachable',
  'person-approves',
  'person-rejects',
  'decision-answer',
  'merge-done',
  'broken-pr-return',
  'answer-moves',
  'spec-contradicts',
  'rejected-decision-replan',
]);

export function notWorkerRows(): readonly string[] {
  return NOT_WORKER_ROWS;
}

interface RowOptions {
  readonly release?: 'before-swap';
  readonly reason?: ReleaseReason;
  readonly evidence?: readonly MarkerKey[];
  readonly labels?: readonly string[];
  readonly settledFrom?: readonly Stage[];
}

function rowOf(
  key: string,
  from: readonly Stage[],
  to: readonly Target[],
  events: Events,
  options: RowOptions = {},
): RowRule {
  return {
    key,
    from,
    to,
    events,
    release: options.release ?? 'after-swap',
    reason: options.reason,
    evidence: options.evidence,
    labels: options.labels ?? [],
    settledFrom: options.settledFrom,
  };
}

function all(...markers: MarkerKey[]): Events {
  return { kind: 'all', markers };
}
function oneOf(...markers: MarkerKey[]): Events {
  return { kind: 'one-of', markers };
}
function optional(...markers: MarkerKey[]): Events {
  return { kind: 'optional', markers };
}

export function rowRules(): readonly RowRule[] {
  const none: Events = { kind: 'none' };
  const before = 'before-swap';
  return [
    rowOf('first-pick', ['decide'], ['same'], all('pick'), { labels: ['picked-by:<vendor>'] }),
    rowOf('agreed-pick', ['decide'], ['approval'], all('pick', 'decided-by-models')),
    rowOf('picks-differ', ['decide'], ['same'], all('models-disagree'), {
      labels: ['wait:owner'],
    }),
    rowOf('plan-handoff', ['plan'], ['plan-review'], all('plan-ready'), {
      release: before,
      reason: 'handoff',
    }),
    rowOf('plan-verify', ['plan', 'green'], ['plan-review'], all('verified')),
    rowOf('plan-handoff-swap-repair', ['plan'], ['plan-review'], none, {
      evidence: ['plan-ready'],
    }),
    rowOf('lint-gap-files', ['plan'], ['red', 'green'], all('plan-files-added')),
    rowOf(
      'verify-confirm',
      ['plan-review', 'plan'],
      ['closed-completed'],
      all('verdict-approved'),
      { settledFrom: ['plan'] },
    ),
    rowOf('plan-verdict-swap-repair', ['plan-review', 'plan'], ['green', 'red'], none, {
      evidence: ['verdict-approved'],
    }),
    rowOf(
      'not-needed-approve',
      ['plan-review', 'plan'],
      ['closed-not-planned'],
      all('verdict-approved'),
      { settledFrom: ['plan'] },
    ),
    rowOf('plan-approve-no-red', ['plan-review'], ['green'], all('verdict-approved')),
    rowOf('plan-approve', ['plan-review'], ['red'], all('verdict-approved')),
    rowOf('plan-changes', ['plan-review'], ['plan'], all('verdict-changes-requested')),
    rowOf('red-handoff', ['red'], ['red-review'], all('tests-ready'), {
      release: before,
      reason: 'handoff',
    }),
    rowOf('red-handoff-swap-repair', ['red'], ['red-review'], none, { evidence: ['tests-ready'] }),
    rowOf('red-no-red-files-repair', ['red'], ['green'], none, { evidence: ['verdict-approved'] }),
    rowOf('red-to-plan', ['red'], ['plan'], optional('plan-gap')),
    rowOf('dispute-accept', ['red'], ['red-review'], all('dispute-accepted', 'tests-ready')),
    rowOf('dispute-reject', ['red'], ['green'], all('dispute-rejected')),
    rowOf('frozen-line-restore', ['red-review'], ['before-frozen-line'], none),
    rowOf('tests-approve', ['red-review', 'red'], ['green'], optional('verdict-approved')),
    rowOf('tests-changes', ['red-review'], ['red'], all('verdict-changes-requested')),
    rowOf('tests-carried', ['green'], ['red-review'], all('tests-carried')),
    rowOf('green-handoff', ['green'], ['code-review'], all('implementation-ready'), {
      release: before,
      reason: 'handoff',
    }),
    rowOf('green-dispute', ['green'], ['red'], all('dispute'), { reason: 'handoff' }),
    rowOf('green-plan-gap', ['green'], ['plan'], all('plan-gap')),
    rowOf('lint-plan-gap', ['green'], ['plan'], all('lint-plan-gap')),
    rowOf('approval-swap-repair', ['green'], ['code-review'], none, {
      evidence: ['verdict-approved'],
    }),
    rowOf('green-handoff-swap-repair', ['green'], ['code-review'], none, {
      evidence: ['implementation-ready'],
    }),
    rowOf('code-conflict', ['code-review'], ['green'], all('conflict')),
    rowOf('code-failed-check', ['code-review'], ['green'], all('failed-check'), {
      reason: 'handoff',
    }),
    rowOf('code-approve', ['code-review'], ['merge'], optional('verdict-approved'), {
      reason: 'waiting',
    }),
    rowOf('code-open-threads', ['code-review'], ['green'], all('not-ready')),
    rowOf('code-changes', ['code-review'], ['green'], all('verdict-changes-requested')),
    rowOf('code-changes-swap-repair', ['code-review'], ['green'], none, {
      evidence: ['verdict-changes-requested'],
      reason: 'handoff',
    }),
    rowOf('merge-new-head', ['merge'], ['code-review'], all('merge-withdrawn')),
    rowOf('merge-not-ready', ['merge'], ['green'], all('merge-withdrawn')),
    rowOf('merge-retry', ['merge'], ['same'], all('queue-retry')),
    rowOf(
      'merge-return',
      ['merge'],
      ['green'],
      oneOf('merge-check-failed', 'conflict', 'queue-ejected'),
      { reason: 'handoff' },
    ),
    rowOf('merge-queue', ['merge'], ['same'], all('queued'), { reason: 'waiting' }),
    rowOf('merge-owner', ['merge'], ['same'], all('ready-for-owner-merge'), {
      reason: 'waiting',
      labels: ['wait:owner'],
    }),
    rowOf(
      'stop-frozen-line-missing',
      ['green', 'code-review', 'merge'],
      ['red-review'],
      all('frozen-line-missing'),
      { reason: 'handoff' },
    ),
    rowOf(
      'stop-frozen-commit-missing',
      ['green', 'code-review', 'merge'],
      ['red-review'],
      all('none'),
      { reason: 'handoff' },
    ),
    rowOf(
      'review-plan-gap',
      ['red-review', 'code-review'],
      ['plan'],
      all('verdict-changes-requested', 'plan-gap'),
    ),
    rowOf(
      'review-to-earlier-review',
      ['red-review', 'code-review'],
      ['earlier-review'],
      all('verdict-changes-requested'),
    ),
    rowOf(
      'decision-amends-plan',
      ['red', 'red-review', 'green', 'code-review', 'merge'],
      ['same', 'plan-review'],
      all('plan-amendment'),
    ),
  ];
}

export function tableOf(rules: readonly RowRule[] = rowRules()): TransitionTable {
  return { rules: new Map(rules.map((rule) => [rule.key, rule])) };
}

export function allowedEffectsOf(state: WorkState): readonly EffectKind[] {
  const base: readonly EffectKind[] = [
    'comment',
    'add-label',
    'remove-label',
    'file-issue',
    'add-dependency',
  ];
  switch (state) {
    case 'plan':
      return [...base, 'swap-state-label', 'edit-issue-body', 'close-issue'];
    case 'plan-review':
      return [...base, 'swap-state-label', 'close-issue'];
    case 'red':
      return [
        ...base,
        'push',
        'swap-state-label',
        'open-pr',
        'edit-pr-body',
        'convert-pr-to-draft',
        'reply-thread',
        'resolve-thread',
      ];
    case 'red-review':
      return [...base, 'swap-state-label', 'edit-pr-body'];
    case 'green':
      return [
        ...base,
        'push',
        'swap-state-label',
        'open-pr',
        'mark-pr-ready',
        'convert-pr-to-draft',
        'edit-pr-body',
        'rerun-failed-jobs',
        'reply-thread',
        'resolve-thread',
      ];
    case 'code-review':
      return [
        ...base,
        'swap-state-label',
        'review',
        'verdict-status',
        'rerun-verdict',
        'rerun-failed-jobs',
        'dismiss-review',
        'update-branch',
        'resolve-thread',
        'reopen-thread',
      ];
    case 'merge':
      return [
        ...base,
        'swap-state-label',
        'queue-pr',
        'enqueue-pr',
        'update-branch',
        'rerun-verdict',
        'rerun-failed-jobs',
      ];
    case 'decide':
      return [
        'comment',
        'add-label',
        'remove-label',
        'swap-state-label',
        'file-issue',
        'add-dependency',
      ];
    default:
      return state satisfies never;
  }
}

export function eventMarkersOf(state: WorkState, table: TransitionTable): ReadonlySet<MarkerKey> {
  const markers = new Set<MarkerKey>(ALWAYS_MARKERS);
  for (const rule of table.rules.values()) {
    if (!rule.from.includes(state) || rule.settledFrom?.includes(state) === true) continue;
    if (rule.events.kind === 'none') continue;
    for (const marker of rule.events.markers) markers.add(marker);
  }
  return markers;
}

export function allowedMarkersOf(state: WorkState): readonly MarkerKey[] {
  return [...eventMarkersOf(state, tableOf())].toSorted();
}
