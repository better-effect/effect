import { op, run, scope, settle } from '@better-effect/kernel';
import type { Clock, Op } from '@better-effect/kernel';
import { leaseEndOf } from './beat-lease.ts';
import {
  abortLoop,
  applied,
  beatStands,
  markLost,
  newMemory,
  proofOf,
  standingOf,
  waitOf,
} from './beat-memory.ts';
import type { Step } from './beat-memory.ts';
import { markersOf, refAfterLoss, refIsIn, tried } from './claim-io.ts';
import type { TrackerError, RetryBudget, RunRecord, WorkState } from '@better-effect/zf-model';
import { claimLine, newestOf } from '@better-effect/zf-process-rules';
import type { ClaimMarker } from '@better-effect/zf-process-rules';
import {
  BEAT_EVERY_MS,
  BEAT_RETRY_MS,
  isoOf,
  isUnsent,
  leaseUntilOf,
  partSentOf,
  withStep,
} from '@better-effect/zf-model';
import { heldAtOf, heldOf } from '@better-effect/zf-ports';
import type { ClaimRefsPort, GitPort, IssueTrackerPort, Log } from '@better-effect/zf-ports';
import type { SessionHost } from '@better-effect/zf-session-host-contract';
import type { StateCell } from '@better-effect/zf-state';
import { patchSlot } from '@better-effect/zf-state';
import type { BeatEnd, BeatHandle, BeatResult, Claimed } from './claim-types.ts';

export const BEAT_INTERVAL_MS = BEAT_EVERY_MS;
export const UNKNOWN_RETRY_MS = BEAT_RETRY_MS;
const SINGLE_TRY: RetryBudget = Object.freeze({
  outage: 1,
  'rate-limited': 1,
  'ambiguous-write': 1,
  stale: 1,
  'credentials-lost': 1,
  'permission-denied': 1,
  'invalid-transition': 1,
  unrecognized: 1,
});
const NOBODY = (): void => undefined;
const ONE = Object.freeze({ retry: SINGLE_TRY, waitOf: () => 0 });

export type OwnershipRead =
  | { readonly kind: 'verified'; readonly claim: ClaimMarker; readonly refPresent: boolean }
  | {
      readonly kind: 'lost';
      readonly holder: ClaimMarker | undefined;
      readonly why: string;
      readonly released?: true;
    }
  | { readonly kind: 'unknown'; readonly error: TrackerError; readonly read: 'markers' | 'ref' };

export interface BeatInput {
  readonly slot: string;
  readonly runId: string;
  readonly issue: number;
  readonly state: WorkState;
  readonly ref: string;
  readonly claimCommentId: number;
  readonly fields: { readonly worker: string; readonly model: string };
  readonly progress: () => { readonly step: string; readonly head: string };
  readonly tracker: IssueTrackerPort & ClaimRefsPort;
  readonly git: GitPort;
  readonly core: SessionHost;
  readonly clock: Clock;
  readonly log: Log;
  readonly cell: StateCell;
  readonly leaseMs: number;
  readonly retry: RetryBudget;
  readonly breakerMs: number;
  readonly onEnd: (end: BeatEnd) => void;
  readonly intervalMs?: number;
  readonly gridMs?: number;
}

export interface BeatPorts {
  readonly tracker: IssueTrackerPort & ClaimRefsPort;
  readonly git: GitPort;
  readonly core: SessionHost;
  readonly clock: Clock;
  readonly log: Log;
  readonly cell: StateCell;
  readonly leaseMs: number;
  readonly retry: RetryBudget;
  readonly breakerMs: number;
  readonly gridMs?: number;
}

export function beatInputOf(
  ports: BeatPorts,
  claimed: Claimed,
  onEnd: (end: BeatEnd) => void,
): BeatInput {
  const record = ports.cell.get().slots.find((slot) => slot.slot === claimed.slot);
  const progress = (): { readonly step: string; readonly head: string } => {
    const held = ports.cell.get().slots.find((slot) => slot.slot === claimed.slot)?.run;
    return { step: held?.step ?? 'claim-an-item', head: held?.head ?? 'none' };
  };
  return {
    ...ports,
    slot: claimed.slot,
    runId: claimed.runId,
    issue: claimed.issue,
    state: claimed.state,
    ref: claimed.claimRef,
    claimCommentId: claimed.claimCommentId,
    fields: { worker: record?.agentId ?? '', model: record?.model ?? '' },
    progress,
    onEnd,
  };
}

export function readOwnership(
  tracker: IssueTrackerPort & ClaimRefsPort,
  input: { readonly issue: number; readonly runId: string; readonly ref: string },
): Op<OwnershipRead> {
  return op('beat-read-ownership')(async (ctx) => {
    const comments = await ctx.use(tried(ONE, () => tracker.comments(input.issue)));
    if (!comments.ok) return { kind: 'unknown', error: comments.error, read: 'markers' };
    const newest = newestOf(markersOf(comments.value));
    if (newest === undefined) return { kind: 'lost', holder: undefined, why: 'no claim marker' };
    if (newest.kind === 'released') {
      return newest.run === input.runId
        ? {
            kind: 'lost',
            holder: undefined,
            why: 'a released marker names this run',
            ...(newest.reason === 'lease-expired' ? {} : { released: true }),
          }
        : { kind: 'lost', holder: undefined, why: 'no claim of this run is newest' };
    }
    if (newest.run !== input.runId) {
      return {
        kind: 'lost',
        holder: newest,
        why: `the claim of ${newest.run ?? 'another run'} is newest`,
      };
    }
    const refs = await ctx.use(tried(ONE, () => tracker.claimRefs()));
    if (!refs.ok) return { kind: 'unknown', error: refs.error, read: 'ref' };
    return { kind: 'verified', claim: newest, refPresent: refIsIn(refs.value, input.ref) };
  });
}

function lostStep(
  input: BeatInput,
  holder: ClaimMarker | undefined,
  why: string,
  onLost: () => void,
): Op<Step> {
  return op('beat-lost')(async (ctx) => {
    onLost();
    await ctx.use(settle(input.core.keys(input.slot, ['esc'])));
    if (refAfterLoss(input.state, holder) === 'delete-own') {
      await ctx.use(tried(ONE, () => input.tracker.deleteRef(input.ref)));
    }
    input.log.event({
      slot: input.slot,
      runId: input.runId,
      event: 'ownership-lost',
      detail: { why },
    });
    input.onEnd({ kind: 'ownership-lost', why });
    return { result: { kind: 'lost', why }, failed: undefined };
  });
}

function recreateRef(input: BeatInput): Op<'ok' | 'lost' | 'failed'> {
  return op('beat-recreate-ref')(async (ctx) => {
    const head = await ctx.use(settle(input.git.remoteHead('main')));
    const sha = head.kind === 'ok' ? head.value : undefined;
    if (sha === undefined) return 'failed';
    const made = await ctx.use(tried(ONE, () => input.tracker.createRef(input.ref, sha)));
    if (!made.ok) return 'failed';
    if (made.value === 'created') return 'ok';
    const again = await ctx.use(readOwnership(input.tracker, input));
    return again.kind === 'lost' ? 'lost' : 'ok';
  });
}

function editLease(
  input: BeatInput,
  line: string,
  leaseUntil: string,
): Op<TrackerError | undefined> {
  return op('beat-edit-lease')(async (ctx) => {
    const edited = await ctx.use(
      tried(ONE, () => input.tracker.editComment(input.claimCommentId, line)),
    );
    if (edited.ok) return undefined;
    if (edited.error.class !== 'ambiguous-write') return edited.error;
    const read = await ctx.use(tried(ONE, () => input.tracker.comments(input.issue)));
    if (!read.ok) return partSentOf(read.error);
    const landed = read.value.some(
      (comment) =>
        comment.id === input.claimCommentId && comment.body.includes(`lease-until=${leaseUntil}`),
    );
    return landed ? undefined : edited.error;
  });
}

function stepped(record: RunRecord, step: string, now: number): RunRecord {
  const timing = withStep(record.timing, step, isoOf(now));
  return timing === undefined ? record : { ...record, timing };
}

function verifiedStep(
  input: BeatInput,
  own: OwnershipRead & { readonly kind: 'verified' },
  onLost: () => void,
): Op<Step> {
  return op('beat-verified')(async (ctx) => {
    if (own.claim.id !== input.claimCommentId) {
      input.log.event({ slot: input.slot, runId: input.runId, event: 'beat-comment-mismatch' });
      return { result: { kind: 'unknown', failures: 1 }, failed: 'unrecognized' };
    }
    const now = input.clock.now();
    if (!own.refPresent) {
      const made = await ctx.use(recreateRef(input));
      if (made === 'lost')
        return ctx.use(
          lostStep(input, undefined, 'the claim ref is held by another claim', onLost),
        );
    }
    const leaseUntil = leaseUntilOf(now, input.leaseMs);
    const progress = input.progress();
    const line = claimLine({
      stage: input.state,
      worker: input.fields.worker,
      model: input.fields.model,
      leaseUntil,
      step: progress.step,
      head: progress.head,
      run: input.runId,
    });
    const edited = await ctx.use(editLease(input, line, leaseUntil));
    if (edited !== undefined) {
      return {
        result: { kind: 'unknown', failures: 1 },
        failed: edited.class,
        retryAfterMs: edited.retryAfterMs,
        unsent: isUnsent(edited),
      };
    }
    const stored = await ctx.use(
      settle(
        patchSlot(input.cell, input.slot, (slot) =>
          slot.run === null
            ? slot
            : { ...slot, run: stepped({ ...slot.run, leaseUntil }, progress.step, now) },
        ),
      ),
    );
    if (stored.kind !== 'ok') {
      input.log.event({ slot: input.slot, runId: input.runId, event: 'beat-state-not-written' });
    }
    input.log.event({
      slot: input.slot,
      runId: input.runId,
      event: 'claim-beaten',
      detail: { leaseUntil },
    });
    return { result: { kind: 'beaten', leaseUntil }, failed: undefined, at: now };
  });
}

function unknownStep(error: TrackerError): Op<Step> {
  return op('beat-unknown')(async () =>
    Promise.resolve({
      result: { kind: 'unknown', failures: 1 } as const,
      failed: error.class,
      retryAfterMs: error.retryAfterMs,
      unsent: isUnsent(error),
    }),
  );
}

function finishing(input: BeatInput): boolean {
  const slot = input.cell.get().slots.find((each) => each.slot === input.slot);
  return slot?.phase === 'finishing';
}

function releasedStep(input: BeatInput): Step {
  input.log.event({ slot: input.slot, runId: input.runId, event: 'beat-released' });
  return { result: { kind: 'stopped' }, failed: undefined };
}

function stepOf(input: BeatInput, onLost: () => void): Op<Step> {
  return op('beat-step')(async (ctx) => {
    const own = await ctx.use(readOwnership(heldOf(input.tracker), input));
    switch (own.kind) {
      case 'lost':
        if (own.released === true && finishing(input)) return releasedStep(input);
        return ctx.use(lostStep(input, own.holder, own.why, onLost));
      case 'unknown':
        return ctx.use(unknownStep(own.error));
      case 'verified':
        return ctx.use(verifiedStep(input, own, onLost));
      default:
        return own satisfies never;
    }
  });
}

export function beatOnce(input: BeatInput): Op<BeatResult> {
  return op('beat-once')(async (ctx) => (await ctx.use(stepOf(input, NOBODY))).result);
}

export function holdOnce(input: BeatInput): Op<BeatResult> {
  return op('hold-once')(async (ctx) => {
    const own = await ctx.use(readOwnership(heldOf(input.tracker), input));
    if (own.kind === 'verified') return (await ctx.use(verifiedStep(input, own, NOBODY))).result;
    return own.kind === 'lost' ? { kind: 'lost', why: own.why } : { kind: 'unknown', failures: 1 };
  });
}

export function startBeat(input: BeatInput): BeatHandle {
  const startedAt = input.clock.now();
  const lease = input.cell.get().slots.find((slot) => slot.slot === input.slot)?.run?.leaseUntil;
  const memory = newMemory(leaseEndOf(lease, startedAt + input.leaseMs));
  if (Number.isNaN(leaseEndOf(lease, Number.NaN))) memory.brokenAt = startedAt;
  const ended = (): boolean => memory.status === 'lost' || memory.stopped || memory.gaveUp;
  const serial = <A, E>(work: Op<A, E>): Op<A, E> =>
    op<{ errors: E }>('beat-serial')(async (ctx) => {
      const previous = memory.tail;
      let release: () => void = () => undefined;
      memory.tail = new Promise<void>((resolve) => {
        release = resolve;
      });
      await previous;
      try {
        return await ctx.use(work);
      } finally {
        release();
      }
    });
  const beat = op('beat-now')(async (ctx): Promise<BeatResult> => {
    if (memory.stopped) return { kind: 'stopped' };
    if (memory.status === 'lost') return { kind: 'lost', why: 'ownership lost' };
    const now = input.clock.now();
    const readAt = Math.min(now, heldAtOf(input.tracker, input.issue) ?? now);
    const step = await ctx.use(
      stepOf(input, () => {
        markLost(memory);
      }),
    );
    return applied(memory, input, step, readAt);
  });
  const beatNow = (): Op<BeatResult> => serial(beat);
  const timerBeat = (failures: number): Op<void> =>
    op('beat-timer')(async (ctx) => {
      if (beatStands(memory, input) || memory.failures > failures) return;
      await ctx.use(beat);
    });
  const loop = op('beat-loop')(async (ctx) => {
    while (!ended()) {
      await input.clock.sleep(waitOf(memory, input), { signal: ctx.signal });
      if (ended()) return;
      await ctx.use(serial(timerBeat(memory.failures)));
    }
  });
  memory.background = run(
    scope<undefined, never, object>(async (tasks) => {
      memory.tasks = tasks;
      if (!memory.stopped) await tasks.spawn(loop).done;
      return undefined;
    }),
  );
  return {
    beatNow,
    hold: serial,
    ownership: () => memory.status,
    proof: () => proofOf(memory),
    standing: () => standingOf(memory, input.clock.now()),
    stop: () => {
      memory.stopped = true;
      abortLoop(memory, 'beat stopped');
    },
  };
}
