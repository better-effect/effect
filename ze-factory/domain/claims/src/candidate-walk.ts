import type { Op } from '@better-effect/kernel';
import type { Board, Details, Pick } from '@better-effect/tools-pick';
import { NO_CHECKS_WHY, checkLine, workStateOf } from './candidate-check.ts';
import type { Deferral, LineCheck } from './candidate-check.ts';
import { cheapSkip, holdOf, samePullSkip, windowOf } from './candidate-order.ts';
import type { Wip } from './candidate-order.ts';
import type { CandidatePorts } from './candidate-ports.ts';
import { lineWithPull } from './candidate-pull.ts';
import type { PullFound } from './candidate-pull.ts';
import { PREFETCH_LIMIT, prefetchSnapshots } from './candidate-prefetch.ts';
import type { Prefetched } from './candidate-prefetch.ts';
import type { SnapshotRead } from './candidate-snapshot.ts';
import { clearReleasedRef, claimItem, continuePaused, takeOverExpired } from './claim.ts';
import type { ClaimInput, ClaimResult } from './claim.ts';
import { markersOf } from './claim-io.ts';
import type { ClaimLimit } from './claim-io.ts';
import { notePeers } from './claim-share.ts';
import type { ClaimTurns } from './claim-turn.ts';
import { skipOf } from '@better-effect/zf-model';
import {
  CLEAR_REF_CODE,
  DEFER_CODE,
  TAKE_OVER_CODE,
  heldEvent,
  skipped,
  skippedQuiet,
  skippedStop,
  unknownState,
} from './candidate-skip.ts';
import { flowWalk, startsPr } from './flow-cap.ts';
import type { FlowState } from './flow-cap.ts';
import { escalationSkip } from './escalation.ts';
import type { Independence, Skip, SlotRecord, StateError } from '@better-effect/zf-model';
import type { ClaimMarker } from '@better-effect/zf-process-rules';
import { pausedAnswer } from './paused-eligibility.ts';
import { markFinishing } from './recover.ts';
import type { Claimed, ClaimTick } from './claim-types.ts';
import { startRefusedOf } from './candidate-gate-start.ts';
import { op } from '@better-effect/kernel';
import { checkLimitsOf } from './candidate-limits.ts';
import { slotWorkerOf } from './candidate-worker.ts';
import { knownQueued, queuedSkipOf } from './candidate-queued.ts';
import { knownRefusal, noteUnclear, rememberRefusal } from './candidate-refusals.ts';
import type { ReadBudget, TickReads } from './tick-reads.ts';

export interface Shared {
  readonly now: number;
  readonly board: Board;
  readonly details: Details;
  readonly wip: Wip;
  readonly flow: FlowState;
  readonly reserved: Set<number>;
  readonly reads: TickReads;
  readonly turns: ClaimTurns;
  readonly keepGoing?: () => boolean;
  readonly onClaimed?: (claimed: Claimed) => void;
}

export type SlotWalk =
  | { readonly kind: 'claimed'; readonly claimed: Claimed }
  | { readonly kind: 'none'; readonly capped?: true }
  | { readonly kind: 'stop' }
  | { readonly kind: 'cut' }
  | { readonly kind: 'fatal'; readonly fatal: NonNullable<ClaimTick['fatal']> }
  | {
      readonly kind: 'outage';
      readonly failure: 'outage' | 'rate-limited';
      readonly waitMs?: number;
    };

type LineWalk = SlotWalk | { readonly kind: 'next' };

function claimInputOf(
  slot: SlotRecord,
  line: Pick,
  check: { readonly independence: Independence | null },
  extra: {
    readonly snapshot: ClaimInput['snapshot'];
    readonly runID: string;
    readonly seenClaimId: number | undefined;
  },
): ClaimInput | undefined {
  const state = workStateOf(line.state);
  if (state === undefined) return undefined;
  return {
    slot: slot.slot,
    worker: slotWorkerOf(slot),
    issue: line.number,
    state,
    pull: line.pull,
    mode: extra.seenClaimId === undefined ? 'fresh' : 'takeover',
    seenClaimId: extra.seenClaimId,
    independence: check.independence,
    snapshot: extra.snapshot,
    runId: extra.runID,
  };
}

function refusedWalk(
  ports: CandidatePorts,
  next: LineWalk,
  limited: ClaimLimit | undefined,
): LineWalk {
  if (ports.stopOnLimit !== true || limited === undefined) return next;
  const { waitMs } = limited;
  const waits = waitMs === undefined ? {} : { waitMs };
  return { kind: 'outage', failure: 'rate-limited', ...waits };
}

function afterClaim(
  ports: CandidatePorts,
  slot: SlotRecord,
  line: Pick,
  result: ClaimResult,
): Op<LineWalk, StateError> {
  return op<{ errors: StateError }>('candidate-after-claim')(async (ctx) => {
    switch (result.kind) {
      case 'claimed':
        ports.memory.deferrals.delete(line.number);
        return { kind: 'claimed', claimed: result.claimed };
      case 'rejected':
        return refusedWalk(ports, skipped(ports, slot, line, result), result.limited);
      case 'pending':
        return { kind: 'stop' };
      case 'own-untrusted':
        ports.memory.own.untrusted = true;
        ports.log.warn(
          `contribute: ${result.why}. No slot claims again until the runner starts again.`,
        );
        return { kind: 'stop' };
      case 'lost':
        await ctx.use(
          markFinishing(ports, slot.slot, { outcome: 'ownership-lost', cause: result.why }),
        );
        return { kind: 'stop' };
      default:
        return result satisfies never;
    }
  });
}

const LANE_STEP_MS = 1000;

function laneWaitOf(
  ports: CandidatePorts,
  shared: Shared,
  result: ClaimResult,
): number | undefined {
  const waitMs = result.kind === 'rejected' ? result.limited?.waitMs : undefined;
  if (waitMs === undefined || waitMs > (ports.laneWaitMs ?? 0)) return undefined;
  return shared.keepGoing?.() === false ? undefined : Math.max(waitMs, LANE_STEP_MS);
}

function claimWhenOpen(
  ports: CandidatePorts,
  shared: Shared,
  claim: () => Op<ClaimResult, StateError>,
): Op<ClaimResult, StateError> {
  return op<{ errors: StateError }>('candidate-claim-when-open')(async (ctx) => {
    for (;;) {
      const result = await ctx.use(claim());
      const waitMs = laneWaitOf(ports, shared, result);
      if (waitMs === undefined) return result;
      await ports.clock.sleep(waitMs, { signal: ctx.signal });
    }
  });
}

function inTurn(
  ports: CandidatePorts,
  shared: Shared,
  work: Op<LineWalk, StateError>,
): Op<LineWalk, StateError> {
  return shared.turns.take<LineWalk, StateError>(work, {
    refuses: () => {
      if (shared.turns.shut() || shared.keepGoing?.() === false) return { kind: 'cut' };
      return ports.memory.own.untrusted ? { kind: 'stop' } : undefined;
    },
    shuts: (walked) => walked.kind === 'outage' || walked.kind === 'fatal',
  });
}

interface PassedInput {
  readonly slot: SlotRecord;
  readonly line: Pick;
  readonly check: Extract<LineCheck, { kind: 'pass' }>;
  readonly snapshot: ClaimInput['snapshot'];
  readonly runID: string;
}

function passed(
  ports: CandidatePorts,
  shared: Shared,
  input: PassedInput,
): Op<LineWalk, StateError> {
  return op<{ errors: StateError }>('candidate-passed')(async (ctx) => {
    const { slot, line, check } = input;
    const claimInput = claimInputOf(slot, line, check, { ...input, seenClaimId: check.claimId });
    if (claimInput === undefined) return skipped(ports, slot, line, unknownState());
    const refused = await ctx.use(startRefusedOf(ports, { slot, line, state: claimInput.state }));
    if (refused !== undefined) return refused;
    const queued = await ctx.use(queuedSkipOf(ports, input));
    if (queued !== undefined) return skipped(ports, slot, line, queued);
    return ctx.use(inTurn(ports, shared, claimPassed(ports, shared, input, claimInput)));
  });
}

function claimPassed(
  ports: CandidatePorts,
  shared: Shared,
  input: PassedInput,
  claimInput: ClaimInput,
): Op<LineWalk, StateError> {
  return op<{ errors: StateError }>('candidate-claim-passed')(async (ctx) => {
    const { slot, line, check } = input;
    if (check.ref === 'expired' && check.expired !== undefined) {
      const taken = await ctx.use(
        takeOverExpired(ports, { ...claimInput, expired: check.expired }),
      );
      if (taken !== 'go') {
        return skipped(ports, slot, line, skipOf(TAKE_OVER_CODE[taken], `take-over ${taken}`));
      }
    }
    if (check.ref === 'released') {
      const { state } = claimInput;
      const cleared = await ctx.use(
        clearReleasedRef(ports, { issue: line.number, state, seenClaimId: check.claimId }),
      );
      if (cleared !== 'go') {
        const skip = skipOf(CLEAR_REF_CODE[cleared], `released ref ${cleared}`);
        return skipped(ports, slot, line, skip);
      }
    }
    const { mainHead } = ports.memory;
    const createsAfter = Math.max(1, ports.writeWidth ?? 0);
    const result = await ctx.use(
      claimWhenOpen(ports, shared, () =>
        claimItem({ ...ports, mainHead, createsAfter }, claimInput),
      ),
    );
    return ctx.use(afterClaim(ports, slot, line, result));
  });
}

function pausedWalk(
  ports: CandidatePorts,
  shared: Shared,
  input: {
    readonly slot: SlotRecord;
    readonly line: Pick;
    readonly snapshot: ClaimInput['snapshot'];
    readonly runID: string;
    readonly old: ClaimMarker;
  },
): Op<LineWalk, StateError> {
  return op<{ errors: StateError }>('candidate-paused-walk')(async (ctx) => {
    const { slot, line, old } = input;
    const state = workStateOf(line.state);
    if (state === undefined) return skipped(ports, slot, line, unknownState());
    const answer = pausedAnswer(input.snapshot, slotWorkerOf(slot), state, ports.policy);
    if (answer.kind === 'refused') {
      const why = `paused run not eligible: ${answer.why}`;
      return skipped(ports, slot, line, skipOf(answer.code, why));
    }
    const claimInput = claimInputOf(
      slot,
      line,
      { independence: answer.independence },
      { ...input, seenClaimId: old.id },
    );
    if (claimInput === undefined) return skipped(ports, slot, line, unknownState());
    const resume = op<{ errors: StateError }>('candidate-resume-paused')(async (inner) => {
      const result = await inner.use(
        claimWhenOpen(ports, shared, () => continuePaused(ports, { ...claimInput, old })),
      );
      return inner.use(afterClaim(ports, slot, line, result));
    });
    return ctx.use(inTurn(ports, shared, resume));
  });
}

function decided(
  ports: CandidatePorts,
  shared: Shared,
  input: {
    readonly slot: SlotRecord;
    readonly line: Pick;
    readonly check: LineCheck;
    readonly snapshot: ClaimInput['snapshot'];
    readonly runID: string;
  },
): Op<LineWalk, StateError> {
  return op<{ errors: StateError }>('candidate-decided')(async (ctx) => {
    const { slot, line, check } = input;
    switch (check.kind) {
      case 'skip':
        return skipped(ports, slot, line, check);
      case 'unknown':
        return skipped(ports, slot, line, skipOf('unknown', check.why));
      case 'defer': {
        ports.memory.deferrals.set(line.number, check.deferral);
        const { why } = check.deferral;
        return skipped(ports, slot, line, skipOf(DEFER_CODE[why], `deferred: ${why}`));
      }
      case 'own-live': {
        const key = `own-live-${String(line.number)}`;
        if (!ports.memory.said.has(key)) {
          ports.memory.said.add(key);
          const text = `another session works as ${slot.agentId} on #${String(line.number)}; choose another prefix`;
          ports.log.warn(text);
        }
        return { kind: 'stop' };
      }
      case 'escalate': {
        const skip = await ctx.use(
          escalationSkip(ports, {
            slot: slot.slot,
            issue: line.number,
            check,
            owed: ports.memory.owedNotes,
          }),
        );
        return skipped(ports, slot, line, skip);
      }
      case 'continue-paused':
        return ctx.use(pausedWalk(ports, shared, { ...input, old: check.old }));
      case 'pass':
        return ctx.use(passed(ports, shared, { ...input, check }));
      default:
        return check satisfies never;
    }
  });
}

function forgetAfterCheck(
  ports: CandidatePorts,
  shared: Shared,
  seen: { readonly line: Pick; readonly deferral: Deferral | undefined; readonly check: LineCheck },
): void {
  const { line, deferral, check } = seen;
  const refused = (check.kind === 'skip' || check.kind === 'unknown') && check.scope === 'worker';
  if (deferral !== undefined && deferral.until <= shared.now && !refused) {
    ports.memory.deferrals.delete(line.number);
  }
  if (refused) shared.reserved.delete(line.number);
}

function rememberLasting(
  ports: CandidatePorts,
  asked: Parameters<typeof rememberRefusal>[1],
): void {
  const { check } = asked;
  if (check.kind === 'skip' && check.why === NO_CHECKS_WHY) return;
  rememberRefusal(ports.memory, asked);
}

export function quickSkip(
  ports: CandidatePorts,
  shared: Shared,
  slot: SlotRecord,
  line: Pick,
): Skip | undefined {
  const window = windowOf(ports.limits, shared.now);
  const state = ports.state.get();
  return (
    cheapSkip(line, slot, state, shared.reserved, window) ??
    (ports.seats === undefined ? undefined : samePullSkip(line, state)) ??
    knownQueued(ports.memory, { board: shared.board, line, now: shared.now }) ??
    knownRefusal(ports.memory, { board: shared.board, line, worker: slot.agentId, now: shared.now })
  );
}

function unreadWalk(
  ports: CandidatePorts,
  input: {
    readonly slot: SlotRecord;
    readonly line: Pick;
    readonly read: Extract<SnapshotRead, { kind: 'failed' }>;
  },
): LineWalk {
  const { read } = input;
  const failure = read.error.class;
  if (failure === 'credentials-lost') return { kind: 'fatal', fatal: failure };
  if (failure === 'permission-denied') {
    return skipped(ports, input.slot, input.line, skipOf('unknown', 'permission-denied'));
  }
  if (failure === 'outage' || failure === 'rate-limited') return { kind: 'outage', failure };
  return skipped(
    ports,
    input.slot,
    input.line,
    skipOf('unknown', `unknown: ${read.read} not read`),
  );
}

function readAhead(
  prefetched: Prefetched,
  sought: Extract<PullFound, { kind: 'line' }>,
): ReturnType<Prefetched['get']> {
  return sought.found ? undefined : prefetched.get(sought.line.number);
}

function blockingOf(shared: Shared, line: Pick): number {
  return shared.board.issues.find((issue) => issue.number === line.number)?.blocking ?? 0;
}

function tryLine(
  ports: CandidatePorts,
  shared: Shared,
  input: {
    readonly slot: SlotRecord;
    readonly line: Pick;
    readonly runID: string;
    readonly prefetched: Prefetched;
  },
): Op<LineWalk, StateError> {
  return op<{ errors: StateError }>('candidate-try-line')(async (ctx) => {
    const { slot } = input;
    if (shared.keepGoing?.() === false) return { kind: 'cut' };
    if (ports.memory.own.untrusted) return { kind: 'stop' };
    shared.reserved.add(input.line.number);
    const sought = await ctx.use(lineWithPull(ports, input.line));
    if (sought.kind === 'failed')
      return unreadWalk(ports, { slot, line: input.line, read: sought });
    const { line } = sought;
    const read =
      readAhead(input.prefetched, sought) ??
      (await ctx.use(shared.reads.snapshot(ports, { issue: line.number, pull: line.pull })));
    if (read.kind === 'failed') return unreadWalk(ports, { slot, line, read });
    notePeers(ports.memory.peers, markersOf(read.snapshot.issueComments));
    const blocking = blockingOf(shared, line);
    const deferral = ports.memory.deferrals.get(line.number);
    const check = await ctx.use(
      checkLine(ports, {
        line,
        snapshot: read.snapshot,
        worker: slotWorkerOf(slot),
        slotRunID: slot.run?.runId,
        policy: ports.policy,
        deferral,
        blocking,
        now: shared.now,
        leaseMs: ports.leaseMs,
        repository: ports.state.get().repository,
        isGraceOver: shared.details.checksDone,
        ...checkLimitsOf(ports, slot),
      }),
    );
    forgetAfterCheck(ports, shared, { line, deferral, check });
    if (check.kind === 'unknown') noteUnclear(ports, line, check);
    rememberLasting(ports, {
      board: shared.board,
      line,
      worker: slot.agentId,
      now: shared.now,
      check,
    });
    return ctx.use(decided(ports, shared, { ...input, line, check, snapshot: read.snapshot }));
  });
}

interface Walk {
  readonly slot: SlotRecord;
  readonly lines: readonly Pick[];
  readonly runID: string;
  readonly budget: ReadBudget;
}

function readable(ports: CandidatePorts, shared: Shared, input: Walk): readonly Pick[] {
  if (ports.memory.own.untrusted) return [];
  const wanted = input.lines.filter(
    (line) =>
      quickSkip(ports, shared, input.slot, line) === undefined &&
      flowWalk(line, shared.flow).kind === 'free' &&
      holdOf(line, shared.board, shared.wip).kind === 'free',
  );
  return wanted
    .slice(0, PREFETCH_LIMIT)
    .filter((line) => input.budget({ issue: line.number, pull: line.pull }));
}

export function walkLines(
  ports: CandidatePorts,
  shared: Shared,
  input: Walk,
): Op<SlotWalk, StateError> {
  return op<{ errors: StateError }>('candidate-walk-lines')(async (ctx) => {
    const { slot, runID } = input;
    const heldLines: Pick[] = [];
    const prefetched = await ctx.use(
      prefetchSnapshots(ports, readable(ports, shared, input), undefined, shared.reads),
    );
    const attempt = async (line: Pick): Promise<LineWalk> => {
      const fresh = startsPr(line) && !shared.flow.started.has(line.number);
      if (fresh) shared.flow.started.add(line.number);
      const walked = await ctx.use(tryLine(ports, shared, { slot, line, runID, prefetched }));
      if (fresh && walked.kind !== 'claimed') shared.flow.started.delete(line.number);
      return walked;
    };
    const visit = async (line: Pick, held: boolean): Promise<LineWalk> => {
      const quick = quickSkip(ports, shared, slot, line);
      if (quick !== undefined) return skippedQuiet(ports, slot, line, quick);
      const flow = flowWalk(line, shared.flow);
      if (flow.kind === 'stop')
        return skippedStop(ports, shared.flow.told, { slot, line, skip: flow.skip });
      if (flow.kind === 'later' && !held) {
        heldLines.push(line);
        return { kind: 'next' };
      }
      const hold = held ? ({ kind: 'free' } as const) : holdOf(line, shared.board, shared.wip);
      if (hold.kind !== 'free') {
        heldEvent(ports, slot, line, hold);
        heldLines.push(line);
        return { kind: 'next' };
      }
      const read = { issue: line.number, pull: line.pull };
      if (!prefetched.has(line.number) && !input.budget(read))
        return { kind: 'none', capped: true };
      return attempt(line);
    };
    for (const line of input.lines) {
      const walked = await visit(line, false);
      if (walked.kind !== 'next') return walked;
    }
    for (const line of heldLines.splice(0)) {
      const walked = await visit(line, true);
      if (walked.kind !== 'next') return walked;
    }
    return { kind: 'none' };
  });
}
