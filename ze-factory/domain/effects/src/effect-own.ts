import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { WORK_STATE_NAMES } from '@better-effect/zf-model/internal/constants.ts';
import { attempt } from '@better-effect/zf-model/internal/attempt.ts';
import type { TrackerError } from '@better-effect/zf-model/internal/errors.ts';
import type { EffectDeps } from './effect-types.ts';
import { newestOf, parseMarker } from '@better-effect/zf-process-rules/internal/markers.ts';
import type { ParsedMarker } from '@better-effect/zf-process-rules/internal/markers.ts';
import type { FailureClass, RunRecord, WorkState } from '@better-effect/zf-model/internal/model.ts';
import type { Stage } from '@better-effect/zf-process-rules/internal/transition-rows.ts';
import { withBudget } from '@better-effect/zf-model/internal/retry-budget.ts';

export type OwnerRead =
  | { readonly kind: 'own' | 'released' }
  | { readonly kind: 'lost'; readonly holderState: WorkState | undefined };
export type Gate =
  | { readonly kind: 'verified' }
  | { readonly kind: 'lost'; readonly holderState: WorkState | undefined }
  | { readonly kind: 'unknown-used-up'; readonly cls: FailureClass };
type OwnerDeps = Pick<EffectDeps, 'tracker' | 'git' | 'budgets' | 'wait'>;

export function workStateOf(text: string): WorkState | undefined {
  return WORK_STATE_NAMES.find((name) => name === text);
}

function markersOf(
  comments: readonly { readonly id: number; readonly createdAt: string; readonly body: string }[],
): readonly ParsedMarker[] {
  return comments.flatMap((comment) => {
    const marker = parseMarker(comment);
    return marker === undefined ? [] : [marker];
  });
}

export function ownerOf(markers: readonly ParsedMarker[], run: string): OwnerRead {
  const newest = newestOf(markers);
  if (newest?.run === run) {
    return newest.kind === 'released' && newest.reason === 'lease-expired'
      ? { kind: 'lost', holderState: undefined }
      : { kind: newest.kind === 'released' ? 'released' : 'own' };
  }
  return {
    kind: 'lost',
    holderState: newest === undefined ? undefined : workStateOf(newest.stage),
  };
}

export function readOwner(
  tracker: OwnerDeps['tracker'],
  run: RunRecord,
): Op<OwnerRead, TrackerError> {
  return op<{ errors: TrackerError }>('read-owner')(async (ctx) =>
    ownerOf(markersOf(await ctx.use(tracker.comments(run.issue))), run.runId),
  );
}

function refBack(d: OwnerDeps, run: RunRecord): Op<void> {
  return op('own-ref-back')(async (ctx) => {
    const refs = await ctx.use(attempt(d.tracker.claimRefs()));
    if (refs.kind === 'failed' || refs.value.includes(run.claimRef)) return;
    const main = await ctx.use(attempt(d.git.remoteHead('main')));
    const sha = main.kind === 'ok' && main.value !== undefined ? main.value : run.head;
    if (sha !== '') await ctx.use(attempt(d.tracker.createRef(run.claimRef, sha)));
  });
}

export function ownershipGate(d: OwnerDeps, run: RunRecord): Op<Gate> {
  return op('ownership-gate')(async (ctx) => {
    const read = await ctx.use(
      attempt(withBudget(() => readOwner(d.tracker, run), { budgets: d.budgets, wait: d.wait })),
    );
    if (read.kind === 'failed') return { kind: 'unknown-used-up', cls: read.error.class };
    if (read.value.kind === 'lost') return { kind: 'lost', holderState: read.value.holderState };
    if (read.value.kind === 'own') await ctx.use(refBack(d, run));
    return { kind: 'verified' };
  });
}

const STAGES: readonly string[] = Object.freeze([
  'plan',
  'plan-review',
  'red',
  'red-review',
  'green',
  'code-review',
  'merge',
  'decide',
  'approval',
]);

export function stageOf(text: string): Stage | undefined {
  return STAGES.find((name): name is Stage => name === text);
}
