import type { Op } from '@better-effect/kernel';
import type { Board, Details, Pick, Worker } from '@better-effect/tools-pick';
import { checkLine, workStateOf } from './candidate-check.ts';
import type { Deferral, LineCheck } from './candidate-check.ts';
import { cheapSkip, hardSkip, holdOf } from './candidate-order.ts';
import type { Wip } from './candidate-order.ts';
import type { CandidatePorts } from './candidate-ports.ts';
import { prefetchSnapshots } from './candidate-prefetch.ts';
import type { Prefetched } from './candidate-prefetch.ts';
import { readSnapshot } from './candidate-snapshot.ts';
import type { SnapshotRead } from './candidate-snapshot.ts';
import { clearReleasedRef, claimItem, continuePaused, takeOverExpired } from './claim.ts';
import type { ClaimInput, ClaimResult } from './claim.ts';
import { skipOf } from '@better-effect/zf-model';
import {
  CLEAR_REF_CODE,
  DEFER_CODE,
  TAKE_OVER_CODE,
  heldEvent,
  noteOnce,
  skipped,
  unknownState,
} from './candidate-skip.ts';
import { escalationLimitsOf, escalationSkip } from './escalation.ts';
import type { EscalationLimits } from './escalation.ts';
import type { Independence, SlotRecord, StateError, VendorPolicy } from '@better-effect/zf-model';
import type { SlotWorker } from '@better-effect/zf-eligibility';
import { limitOf } from '@better-effect/zf-process-rules';
import type { ClaimMarker } from '@better-effect/zf-process-rules';
import { pausedAnswer } from './paused-eligibility.ts';
import { markFinishing } from './recover.ts';
import type { Claimed, ClaimTick } from './claim-types.ts';
import { startRefusedOf } from './candidate-gate-start.ts';
import { op } from '@better-effect/kernel';
import { statesOf } from './pick-states.ts';

export interface Shared {
  readonly now: number;
  readonly board: Board;
  readonly details: Details;
  readonly wip: Wip;
  readonly reserved: Set<number>;
  readonly keepGoing?: () => boolean;
  readonly onClaimed?: (claimed: Claimed) => void;
}

export type SlotWalk =
  | { readonly kind: 'claimed'; readonly claimed: Claimed }
  | { readonly kind: 'none' }
  | { readonly kind: 'stop' }
  | { readonly kind: 'cut' }
  | { readonly kind: 'fatal'; readonly fatal: NonNullable<ClaimTick['fatal']> }
  | { readonly kind: 'outage'; readonly failure: 'outage' | 'rate-limited' };

type LineWalk = SlotWalk | { readonly kind: 'next' };

export function workerOf(
  slot: SlotRecord,
  policy?: VendorPolicy,
  noDecision?: readonly string[],
  allowed?: readonly string[],
): Worker {
  const own = statesOf(slot.model, noDecision);
  return {
    id: slot.agentId,
    model: slot.model,
    vendor: policy?.vendorOf(slot.model) ?? slot.vendor,
    states: allowed === undefined ? own : own.filter((state) => allowed.includes(state)),
    sameVendorAllowed: policy?.unknownAuthorsAllowed === true,
    vendorRules: policy?.vendors ?? [],
  };
}

function slotWorkerOf(slot: SlotRecord): SlotWorker {
  return { agentId: slot.agentId, model: slot.model, vendor: slot.vendor };
}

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
        return skipped(ports, slot, line, result);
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

function passed(
  ports: CandidatePorts,
  input: {
    readonly slot: SlotRecord;
    readonly line: Pick;
    readonly check: Extract<LineCheck, { kind: 'pass' }>;
    readonly snapshot: ClaimInput['snapshot'];
    readonly runID: string;
  },
): Op<LineWalk, StateError> {
  return op<{ errors: StateError }>('candidate-passed')(async (ctx) => {
    const { slot, line, check } = input;
    const seen = check.claimId;
    const claimInput = claimInputOf(slot, line, check, { ...input, seenClaimId: seen });
    if (claimInput === undefined) return skipped(ports, slot, line, unknownState());
    const refused = await ctx.use(startRefusedOf(ports, { slot, line, state: claimInput.state }));
    if (refused !== undefined) return refused;
    if (check.ref === 'expired' && check.expired !== undefined) {
      const taken = await ctx.use(
        takeOverExpired(ports, { ...claimInput, expired: check.expired }),
      );
      if (taken !== 'go') {
        return skipped(ports, slot, line, skipOf(TAKE_OVER_CODE[taken], `take-over ${taken}`));
      }
    }
    if (check.ref === 'released') {
      const cleared = await ctx.use(
        clearReleasedRef(ports, { issue: line.number, state: claimInput.state, seenClaimId: seen }),
      );
      if (cleared !== 'go') {
        return skipped(
          ports,
          slot,
          line,
          skipOf(CLEAR_REF_CODE[cleared], `released ref ${cleared}`),
        );
      }
    }
    const result = await ctx.use(claimItem(ports, claimInput));
    return ctx.use(afterClaim(ports, slot, line, result));
  });
}

function pausedWalk(
  ports: CandidatePorts,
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
    const result = await ctx.use(continuePaused(ports, { ...claimInput, old }));
    return ctx.use(afterClaim(ports, slot, line, result));
  });
}

function decided(
  ports: CandidatePorts,
  input: {
    readonly slot: SlotRecord;
    readonly line: Pick;
    readonly check: LineCheck;
    readonly snapshot: ClaimInput['snapshot'];
    readonly runID: string;
    readonly now: number;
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
          escalationSkip(ports, { slot: slot.slot, issue: line.number, check }),
        );
        return skipped(ports, slot, line, skip);
      }
      case 'continue-paused':
        return ctx.use(pausedWalk(ports, { ...input, old: check.old }));
      case 'pass':
        return ctx.use(passed(ports, { ...input, check }));
      default:
        return check satisfies never;
    }
  });
}

function limitsOf(ports: CandidatePorts, slot: SlotRecord): EscalationLimits {
  const limits = escalationLimitsOf(ports.limitsText);
  for (const key of limits.invalid) {
    noteOnce(ports, `limit-invalid-${key}`, () => {
      ports.log.event({ slot: slot.slot, event: 'limit-invalid', detail: { key } });
    });
  }
  return limits;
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
    const { slot, line } = input;
    if (shared.keepGoing?.() === false) return { kind: 'cut' };
    if (ports.memory.own.untrusted) return { kind: 'stop' };
    shared.reserved.add(line.number);
    const read =
      input.prefetched.get(line.number) ??
      (await ctx.use(readSnapshot(ports, { issue: line.number, pull: line.pull })));
    if (read.kind === 'failed') return unreadWalk(ports, { slot, line, read });
    const blocking =
      shared.board.issues.find((issue) => issue.number === line.number)?.blocking ?? 0;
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
        escalation: limitsOf(ports, slot),
      }),
    );
    forgetAfterCheck(ports, shared, { line, deferral, check });
    return ctx.use(decided(ports, { ...input, check, snapshot: read.snapshot, now: shared.now }));
  });
}

function readable(
  ports: CandidatePorts,
  shared: Shared,
  input: { readonly slot: SlotRecord; readonly lines: readonly Pick[] },
): readonly Pick[] {
  if (ports.memory.own.untrusted) return [];
  const window = { now: shared.now, ms: ports.limits.itemFailureWindow };
  const state = ports.state.get();
  return input.lines.filter(
    (line) =>
      cheapSkip(line, input.slot, state, shared.reserved, window) === undefined &&
      holdOf(line, shared.board, shared.wip).kind === 'free',
  );
}

export function walkLines(
  ports: CandidatePorts,
  shared: Shared,
  input: { readonly slot: SlotRecord; readonly lines: readonly Pick[]; readonly runID: string },
): Op<SlotWalk, StateError> {
  return op<{ errors: StateError }>('candidate-walk-lines')(async (ctx) => {
    const { slot, runID } = input;
    const heldLines: Pick[] = [];
    const prefetched = await ctx.use(prefetchSnapshots(ports, readable(ports, shared, input)));
    const visit = async (line: Pick, held: boolean): Promise<LineWalk> => {
      const cheap = cheapSkip(line, slot, ports.state.get(), shared.reserved, {
        now: shared.now,
        ms: ports.limits.itemFailureWindow,
      });
      if (cheap !== undefined) return skipped(ports, slot, line, cheap);
      const hold = held ? ({ kind: 'free' } as const) : holdOf(line, shared.board, shared.wip);
      const full = hardSkip(hold, ports.state.get());
      if (full !== undefined) return skipped(ports, slot, line, full);
      if (hold.kind !== 'free') {
        heldEvent(ports, slot, line, hold);
        heldLines.push(line);
        return { kind: 'next' };
      }
      return ctx.use(tryLine(ports, shared, { slot, line, runID, prefetched }));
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

export function wipOf(text: string): Wip {
  return { 'wip-plan': limitOf(text, 'wip-plan'), 'wip-code': limitOf(text, 'wip-code') };
}
