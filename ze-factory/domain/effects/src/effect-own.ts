import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import {
  WORK_STATE_NAMES,
  attempt,
  isUnsent,
  ownerUnknownCause,
  ownerWaits,
  withBudget,
} from '@better-effect/zf-model';
import type { TrackerError, FailureClass, RunRecord, WorkState } from '@better-effect/zf-model';
import { freshComments } from '@better-effect/zf-ports';
import type { ClaimRefsPort, IssueTrackerPort, OwnerProof } from '@better-effect/zf-ports';
import type { Backed, EffectDeps, EffectInput } from './effect-types.ts';
import { newestOf, parseMarker } from '@better-effect/zf-process-rules';
import type { MarkerComment, ParsedMarker, Stage } from '@better-effect/zf-process-rules';

export type OwnerRead =
  | { readonly kind: 'own' | 'released' }
  | { readonly kind: 'lost'; readonly holderState: WorkState | undefined };
export type Gate =
  | { readonly kind: 'verified' }
  | { readonly kind: 'lost'; readonly holderState: WorkState | undefined }
  | {
      readonly kind: 'unknown-used-up';
      readonly cls: FailureClass;
      readonly retryAfterMs?: number;
    };
type OwnerDeps = Pick<EffectDeps, 'git' | 'budgets' | 'wait'> & {
  readonly clock: { readonly now: () => number };
  readonly standing?: EffectDeps['standing'];
  readonly tracker: IssueTrackerPort & ClaimRefsPort;
};

export function currentRun(d: Pick<EffectDeps, 'state'>, i: EffectInput): RunRecord {
  const slot = d.state.get().slots.find((item) => item.slot === i.slot);
  return slot?.run ?? i.run;
}

export function workStateOf(text: string): WorkState | undefined {
  return WORK_STATE_NAMES.find((name) => name === text);
}

export function claimMarkersOf(comments: readonly MarkerComment[]): readonly ParsedMarker[] {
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
  tracker: IssueTrackerPort,
  run: Pick<RunRecord, 'issue' | 'runId'>,
): Op<OwnerRead, TrackerError> {
  return op<{ errors: TrackerError }>('read-owner')(async (ctx) =>
    ownerOf(claimMarkersOf(await ctx.use(freshComments(tracker, run.issue))), run.runId),
  );
}

function holdsRef(refs: readonly string[], ref: string): boolean {
  const full = ref.startsWith('refs/') ? ref : `refs/heads/${ref}`;
  return refs.some((each) => each === ref || each === full);
}

function refBack(d: OwnerDeps, run: RunRecord): Op<boolean> {
  return op('own-ref-back')(async (ctx) => {
    const refs = await ctx.use(attempt(d.tracker.claimRefs()));
    if (refs.kind === 'failed') return !isUnsent(refs.error);
    if (holdsRef(refs.value, run.claimRef)) return true;
    const main = await ctx.use(attempt(d.git.remoteHead('main')));
    const sha = main.kind === 'ok' && main.value !== undefined ? main.value : run.head;
    if (sha === '') return true;
    const made = await ctx.use(attempt(d.tracker.createRef(run.claimRef, sha)));
    return made.kind === 'ok' || !isUnsent(made.error);
  });
}

function isSound(d: OwnerDeps): boolean {
  return d.standing?.() === 'sound';
}

function backStep(
  d: OwnerDeps,
  run: RunRecord,
  backed: Backed | undefined,
  proof: OwnerProof | undefined,
): Op<void> {
  return op('own-back-step')(async (ctx) => {
    if (backed !== undefined) backed.proof = proof;
    if (backed?.done === true) return;
    const done = await ctx.use(refBack(d, run));
    if (backed !== undefined) backed.done = done;
  });
}

export function ownershipGate(d: OwnerDeps, run: RunRecord, backed?: Backed): Op<Gate> {
  return op('ownership-gate')(async (ctx) => {
    const at = d.clock.now();
    const leaseEnd = Date.parse(run.leaseUntil);
    const before = isSound(d) && at < leaseEnd;
    const read = await ctx.use(
      attempt(withBudget(() => readOwner(d.tracker, run), { budgets: d.budgets, wait: d.wait })),
    );
    if (read.kind === 'failed') {
      const after = read.error.retryAfterMs;
      return {
        kind: 'unknown-used-up',
        cls: read.error.class,
        ...(after === undefined ? {} : { retryAfterMs: after }),
      };
    }
    if (read.value.kind === 'lost') return { kind: 'lost', holderState: read.value.holderState };
    if (backed !== undefined) backed.verifiedAt = at;
    if (read.value.kind === 'own') {
      const proof = before && isSound(d) ? { at, leaseEnd } : undefined;
      await ctx.use(backStep(d, run, backed, proof));
    }
    return { kind: 'verified' };
  });
}

export function unknownCauseOf(gate: Gate, fallback: string): string {
  return gate.kind === 'unknown-used-up' && ownerWaits(gate.cls)
    ? ownerUnknownCause(gate.cls)
    : fallback;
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
