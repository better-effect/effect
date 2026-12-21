import { op, run, scope, settle } from '@better-effect/kernel';
import type { Clock, Op, Scope } from '@better-effect/kernel';
import { markersOf, refAfterLoss, refIsIn, tried } from './claim-io.ts';
import type {
  TrackerError,
  FailureClass,
  RetryBudget,
  RunRecord,
  WorkState,
} from '@better-effect/zf-model';
import { claimLine, newestOf } from '@better-effect/zf-process-rules';
import type { ClaimMarker } from '@better-effect/zf-process-rules';
import {
  BEAT_EVERY_MS,
  BEAT_RETRY_MS,
  isoOf,
  leaseUntilOf,
  withStep,
} from '@better-effect/zf-model';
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
const ONE = Object.freeze({ retry: SINGLE_TRY, waitMs: 0 });
const SLOW_CLASSES: readonly FailureClass[] = Object.freeze(['outage', 'rate-limited']);

export type OwnershipRead =
  | { readonly kind: 'verified'; readonly claim: ClaimMarker; readonly refPresent: boolean }
  | { readonly kind: 'lost'; readonly holder: ClaimMarker | undefined; readonly why: string }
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
}

interface Step {
  readonly result: BeatResult;
  readonly failed: FailureClass | undefined;
  readonly esc?: boolean;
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
        ? { kind: 'lost', holder: undefined, why: 'a released marker names this run' }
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

function lostStep(input: BeatInput, holder: ClaimMarker | undefined, why: string): Op<Step> {
  return op('beat-lost')(async (ctx) => {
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
    if (!read.ok) return read.error;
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
): Op<Step> {
  return op('beat-verified')(async (ctx) => {
    if (own.claim.id !== input.claimCommentId) {
      input.log.event({ slot: input.slot, runId: input.runId, event: 'beat-comment-mismatch' });
      return { result: { kind: 'unknown', failures: 1 }, failed: 'unrecognized' };
    }
    if (!own.refPresent) {
      const made = await ctx.use(recreateRef(input));
      if (made === 'lost')
        return ctx.use(lostStep(input, undefined, 'the claim ref is held by another claim'));
    }
    const now = input.clock.now();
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
    if (edited !== undefined)
      return { result: { kind: 'unknown', failures: 1 }, failed: edited.class };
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
    return { result: { kind: 'beaten', leaseUntil }, failed: undefined };
  });
}

function unknownStep(input: BeatInput, error: TrackerError, escaped: boolean): Op<Step> {
  return op('beat-unknown')(async (ctx) => {
    const lease = input.cell.get().slots.find((slot) => slot.slot === input.slot)?.run?.leaseUntil;
    const lapsed = lease !== undefined && input.clock.now() > Date.parse(lease);
    const send = lapsed && !escaped;
    if (send) await ctx.use(settle(input.core.keys(input.slot, ['esc'])));
    return { result: { kind: 'unknown', failures: 1 }, failed: error.class, esc: send };
  });
}

function stepOf(input: BeatInput, escaped: boolean): Op<Step> {
  return op('beat-step')(async (ctx) => {
    const own = await ctx.use(readOwnership(input.tracker, input));
    switch (own.kind) {
      case 'lost':
        return ctx.use(lostStep(input, own.holder, own.why));
      case 'unknown':
        return ctx.use(unknownStep(input, own.error, escaped));
      case 'verified':
        return ctx.use(verifiedStep(input, own));
      default:
        return own satisfies never;
    }
  });
}

export function beatOnce(input: BeatInput): Op<BeatResult> {
  return op('beat-once')(async (ctx) => (await ctx.use(stepOf(input, false))).result);
}

interface Memory {
  status: 'verified' | 'unknown' | 'lost';
  stopped: boolean;
  failures: number;
  failed: FailureClass | undefined;
  escaped: boolean;
  gaveUp: boolean;
  tail: Promise<void>;
  tasks: Scope<never, object> | undefined;
  background: Promise<unknown> | undefined;
  aborting: Promise<unknown> | undefined;
}

function abortLoop(memory: Memory, why: string): void {
  const tasks = memory.tasks;
  if (tasks !== undefined) memory.aborting = run(op('beat-abort')(async () => tasks.abort(why)));
}

function applied(memory: Memory, input: BeatInput, step: Step): BeatResult {
  const { result } = step;
  if (result.kind === 'beaten') {
    memory.status = 'verified';
    memory.failures = 0;
    memory.failed = undefined;
    memory.escaped = false;
  } else if (result.kind === 'lost') {
    memory.status = 'lost';
    abortLoop(memory, 'ownership lost');
  } else if (result.kind === 'unknown') {
    memory.status = 'unknown';
    memory.failures += 1;
    memory.failed = step.failed;
    memory.escaped ||= step.esc === true;
    const budget = step.failed === undefined ? 1 : input.retry[step.failed];
    if (memory.failures >= budget && !memory.gaveUp) {
      memory.gaveUp = true;
      input.onEnd({
        kind: 'ownership-unknown',
        why: `ownership unknown after ${String(memory.failures)} reads`,
      });
    }
    return { kind: 'unknown', failures: memory.failures };
  }
  return result;
}

function waitOf(memory: Memory, input: BeatInput): number {
  if (memory.status !== 'unknown') return input.intervalMs ?? BEAT_INTERVAL_MS;
  const slow = memory.failed !== undefined && SLOW_CLASSES.includes(memory.failed);
  return slow ? input.breakerMs : UNKNOWN_RETRY_MS;
}

export function startBeat(input: BeatInput): BeatHandle {
  const memory: Memory = {
    status: 'verified',
    stopped: false,
    failures: 0,
    failed: undefined,
    escaped: false,
    gaveUp: false,
    tail: Promise.resolve(),
    tasks: undefined,
    background: undefined,
    aborting: undefined,
  };
  const ended = (): boolean => memory.status === 'lost' || memory.stopped || memory.gaveUp;
  const beatNow = (): Op<BeatResult> =>
    op('beat-now')(async (ctx) => {
      const previous = memory.tail;
      let release: () => void = () => undefined;
      memory.tail = new Promise<void>((resolve) => {
        release = resolve;
      });
      await previous;
      try {
        if (memory.stopped) return { kind: 'stopped' };
        if (memory.status === 'lost') return { kind: 'lost', why: 'ownership lost' };
        const step = await ctx.use(stepOf(input, memory.escaped));
        return applied(memory, input, step);
      } finally {
        release();
      }
    });
  const loop = op('beat-loop')(async (ctx) => {
    while (!ended()) {
      await input.clock.sleep(waitOf(memory, input), { signal: ctx.signal });
      if (ended()) return;
      await ctx.use(beatNow());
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
    ownership: () => memory.status,
    stop: () => {
      memory.stopped = true;
      abortLoop(memory, 'beat stopped');
    },
  };
}
