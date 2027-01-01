import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { Pick } from '@better-effect/tools-pick';
import { skipOf } from '@better-effect/zf-model';
import type { Independence, SlotRecord, StateError } from '@better-effect/zf-model';
import type { ClaimMarker } from '@better-effect/zf-process-rules';
import { workStateOf } from './candidate-check.ts';
import type { LineCheck } from './candidate-check.ts';
import { startRefusedOf } from './candidate-gate-start.ts';
import type { CandidatePorts } from './candidate-ports.ts';
import { queuedSkipOf } from './candidate-queued.ts';
import { CLEAR_REF_CODE, TAKE_OVER_CODE, skipped, unknownState } from './candidate-skip.ts';
import type { Shared, SlotWalk } from './candidate-walk.ts';
import { slotWorkerOf } from './candidate-worker.ts';
import { clearReleasedRef, claimItem, continuePaused, takeOverExpired } from './claim.ts';
import type { ClaimInput, ClaimResult } from './claim.ts';
import type { ClaimLimit } from './claim-io.ts';
import { pausedAnswer } from './paused-eligibility.ts';
import { markFinishing } from './recover.ts';

export type LineWalk = SlotWalk | { readonly kind: 'next' };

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

export function passed(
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

export function pausedWalk(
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
