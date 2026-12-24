import { op } from '@better-effect/kernel';
import type { EffectKind, ResultEffect } from '@better-effect/zf-model';
import type { EffectOf, WriteFailure, WriteJob } from './effect-types.ts';
import type { Receipt } from '@better-effect/zf-state';
import { TrackerError } from '@better-effect/zf-model';
import type { Op } from '@better-effect/kernel';

export type Out = Op<Receipt, WriteFailure>;
export type Back = Op<Receipt | undefined, WriteFailure>;
export type IssueA = EffectOf<
  'comment' | 'swap-state-label' | 'add-label' | 'remove-label' | 'edit-issue-body'
>;
export type IssueB = EffectOf<
  'close-issue' | 'file-issue' | 'add-dependency' | 'remove-dependency'
>;
export type PullA = EffectOf<
  'open-pr' | 'mark-pr-ready' | 'convert-pr-to-draft' | 'edit-pr-body' | 'review' | 'verdict-status'
>;
export type ThreadEffect = EffectOf<'reply-thread' | 'resolve-thread' | 'reopen-thread'>;
export type PullB = EffectOf<
  | 'rerun-verdict'
  | 'rerun-failed-jobs'
  | 'dismiss-review'
  | 'update-branch'
  | 'queue-pr'
  | 'enqueue-pr'
>;

const ISSUE_A: readonly EffectKind[] = Object.freeze([
  'comment',
  'swap-state-label',
  'add-label',
  'remove-label',
  'edit-issue-body',
]);
const ISSUE_B: readonly EffectKind[] = Object.freeze([
  'close-issue',
  'file-issue',
  'add-dependency',
  'remove-dependency',
]);
const PULL_A: readonly EffectKind[] = Object.freeze([
  'open-pr',
  'mark-pr-ready',
  'convert-pr-to-draft',
  'edit-pr-body',
  'review',
  'verdict-status',
]);
const PULL_B: readonly EffectKind[] = Object.freeze([
  'rerun-verdict',
  'rerun-failed-jobs',
  'dismiss-review',
  'update-branch',
  'queue-pr',
  'enqueue-pr',
]);
const THREAD: readonly EffectKind[] = Object.freeze([
  'reply-thread',
  'resolve-thread',
  'reopen-thread',
]);
export const STAGE = 'stage:';
export const WRITE_KINDS: readonly EffectKind[] = Object.freeze([
  ...ISSUE_A,
  ...ISSUE_B,
  ...PULL_A,
  ...THREAD,
  'push',
  'rerun-verdict',
  'rerun-failed-jobs',
  'dismiss-review',
  'update-branch',
  'queue-pr',
  'enqueue-pr',
]);

export function isIssueA(e: ResultEffect): e is IssueA {
  return ISSUE_A.includes(e.kind);
}
export function isIssueB(e: ResultEffect): e is IssueB {
  return ISSUE_B.includes(e.kind);
}
export function isPullA(e: ResultEffect): e is PullA {
  return PULL_A.includes(e.kind);
}
export function isThread(e: ResultEffect): e is ThreadEffect {
  return THREAD.includes(e.kind);
}
export function isPullB(e: ResultEffect): e is PullB {
  return PULL_B.includes(e.kind);
}

export function unknownEffect(kind: string): Out {
  return op<{ errors: TrackerError }>('unknown-effect')(async (ctx) =>
    Promise.resolve(
      ctx.fail(
        new TrackerError({
          message: `${kind} is no effect of the agent-director`,
          class: 'unrecognized',
          status: undefined,
          write: true,
        }),
      ),
    ),
  );
}

export function targetOf(
  target: number | { readonly fromEffect: string } | undefined,
  job: WriteJob,
): number {
  if (target === undefined) return job.i.order.issue.number;
  if (typeof target === 'number') return target;
  return job.refs.issues.get(target.fromEffect) ?? job.i.order.issue.number;
}

export function backWithPull(job: WriteJob, make: (pr: number) => Back): Back {
  const { pull } = job;
  return pull === undefined
    ? op('no-pull-back')(async () => Promise.resolve(undefined))
    : make(pull);
}

export function nothing(): Back {
  return op('nothing-to-read')(async () => Promise.resolve(undefined));
}

export function nothingOut(): Out {
  return op('no-receipt')(async () => Promise.resolve({}));
}
