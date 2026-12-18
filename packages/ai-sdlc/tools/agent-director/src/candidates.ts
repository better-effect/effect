import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import {
  GhRateLimitError,
  WORK_STATES,
  cacheFolder,
  choose,
  fileStore,
  loadBoard,
  openCache,
  readAuthToken,
  tokenOf,
  trackerDetails,
  vendorOf,
} from '@better-effect/tools-pick';
import type { Board, Details, GhFailure, Pick, Worker } from '@better-effect/tools-pick';
import { checkLine, workStateOf } from './candidate-check.ts';
import type { Deferral, LineCheck } from './candidate-check.ts';
import {
  PICK_LIMIT,
  cheapSkip,
  holdOf,
  isFree,
  missingFirst,
  orderLines,
} from './candidate-order.ts';
import type { HoldCheck, Wip } from './candidate-order.ts';
import { readSnapshot } from './candidate-snapshot.ts';
import { clearReleasedRef, claimItem, continuePaused, takeOverExpired } from './claim.ts';
import type { ClaimInput, ClaimResult } from './claim.ts';
import type { StateError } from './errors.ts';
import { limitOf } from './limits.ts';
import { isoOf, runIDOf } from './model.ts';
import type { DirectorState, Limits, SlotRecord } from './model.ts';
import type { SlotWorker, VendorPolicy } from './eligibility.ts';
import type { PendingPorts } from './recover.ts';
import { markFinishing, resolvePending } from './recover.ts';
import type { Claimed, ClaimTick } from './steps.ts';

export { readSnapshot } from './candidate-snapshot.ts';
export type { SnapshotRead } from './candidate-snapshot.ts';

export const PICK_STATES: readonly string[] = Object.freeze([...WORK_STATES, 'decide']);

export interface BoardRead {
  readonly board: Board;
  readonly details: Details;
}

export interface BoardSource {
  readonly board: (now: number) => Op<BoardRead, GhFailure>;
}

export interface CandidateMemory {
  readonly deferrals: Map<number, Deferral>;
  readonly said: Set<string>;
  readonly idleSeen: Set<string>;
}

export interface CandidatePorts extends PendingPorts {
  readonly source: BoardSource;
  readonly policy: VendorPolicy;
  readonly limits: Limits;
  readonly limitsText: string;
  readonly first: readonly number[];
  readonly once: boolean;
  readonly memory: CandidateMemory;
}

export function createCandidateMemory(): CandidateMemory {
  return { deferrals: new Map(), said: new Set(), idleSeen: new Set() };
}

export function pickBoardSource(input: {
  readonly repository: string;
  readonly env: Readonly<Record<string, string | undefined>>;
}): BoardSource {
  let token: string | undefined;
  return {
    board: (now) =>
      op<{ errors: GhFailure }>('pick-board')(async (ctx) => {
        token ??= await ctx.use(tokenOf(input.env, readAuthToken));
        const cache = openCache(fileStore(cacheFolder()), true);
        const board = await ctx.use(loadBoard(input.repository, now, cache, token));
        return { board, details: trackerDetails(input.repository, cache, token, board) };
      }),
  };
}

interface Shared {
  readonly now: number;
  readonly board: Board;
  readonly details: Details;
  readonly wip: Wip;
  readonly reserved: Set<number>;
}

type SlotWalk =
  | { readonly kind: 'claimed'; readonly claimed: Claimed }
  | { readonly kind: 'none' }
  | { readonly kind: 'stop' }
  | { readonly kind: 'fatal'; readonly fatal: 'credentials-lost' | 'permission-denied' };

type LineWalk = SlotWalk | { readonly kind: 'next' };

function workerOf(slot: SlotRecord): Worker {
  return { id: slot.agentId, model: slot.model, vendor: vendorOf(slot.model), states: PICK_STATES };
}

function slotWorkerOf(slot: SlotRecord): SlotWorker {
  return { agentId: slot.agentId, model: slot.model, vendor: slot.vendor };
}

function noteOnce(ports: CandidatePorts, key: string, say: () => void): void {
  if (ports.memory.said.has(key)) return;
  ports.memory.said.add(key);
  say();
}

function skipped(ports: CandidatePorts, slot: SlotRecord, line: Pick, why: string): LineWalk {
  ports.log.event({ slot: slot.slot, event: 'line-skipped', detail: { issue: line.number, why } });
  return { kind: 'next' };
}

function claimInputOf(
  slot: SlotRecord,
  line: Pick,
  check: Extract<LineCheck, { kind: 'pass' }> | { readonly independence: null },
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
        return skipped(ports, slot, line, result.why);
      case 'pending':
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
    if (claimInput === undefined) return skipped(ports, slot, line, 'unknown state');
    if (check.ref === 'expired' && check.expired !== undefined) {
      const taken = await ctx.use(
        takeOverExpired(ports, { ...claimInput, expired: check.expired }),
      );
      if (taken !== 'go') return skipped(ports, slot, line, `take-over ${taken}`);
    }
    if (check.ref === 'released') {
      const cleared = await ctx.use(
        clearReleasedRef(ports, { issue: line.number, state: claimInput.state, seenClaimId: seen }),
      );
      if (cleared !== 'go') return skipped(ports, slot, line, `released ref ${cleared}`);
    }
    const result = await ctx.use(claimItem(ports, claimInput));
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
      case 'unknown':
        return skipped(ports, slot, line, check.why);
      case 'defer':
        ports.memory.deferrals.set(line.number, check.deferral);
        return skipped(ports, slot, line, `deferred: ${check.deferral.why}`);
      case 'own-live': {
        const key = `own-live-${String(line.number)}`;
        if (!ports.memory.said.has(key)) {
          ports.memory.said.add(key);
          const text = `another session works as ${slot.agentId} on #${String(line.number)}; choose another prefix`;
          ports.log.warn(text);
          await ctx.use(settle(ports.herdr.notify('contribute', text)));
        }
        return { kind: 'stop' };
      }
      case 'continue-paused': {
        const claimInput = claimInputOf(
          slot,
          line,
          { independence: null },
          { ...input, seenClaimId: check.old.id },
        );
        if (claimInput === undefined) return skipped(ports, slot, line, 'unknown state');
        const result = await ctx.use(continuePaused(ports, { ...claimInput, old: check.old }));
        return ctx.use(afterClaim(ports, slot, line, result));
      }
      case 'pass':
        return ctx.use(passed(ports, { ...input, check }));
      default:
        return check satisfies never;
    }
  });
}

function tryLine(
  ports: CandidatePorts,
  shared: Shared,
  input: { readonly slot: SlotRecord; readonly line: Pick; readonly runID: string },
): Op<LineWalk, StateError> {
  return op<{ errors: StateError }>('candidate-try-line')(async (ctx) => {
    const { slot, line } = input;
    shared.reserved.add(line.number);
    const read = await ctx.use(readSnapshot(ports, { issue: line.number, pull: line.pull }));
    if (read.kind === 'failed') {
      const fatal = read.error.class;
      if (fatal === 'credentials-lost' || fatal === 'permission-denied') {
        return { kind: 'fatal', fatal };
      }
      return skipped(ports, slot, line, `unknown: ${read.read} not read`);
    }
    const blocking =
      shared.board.issues.find((issue) => issue.number === line.number)?.blocking ?? 0;
    const check = await ctx.use(
      checkLine(ports, {
        line,
        snapshot: read.snapshot,
        worker: slotWorkerOf(slot),
        slotRunID: slot.run?.runId,
        policy: ports.policy,
        deferral: ports.memory.deferrals.get(line.number),
        blocking,
        now: shared.now,
      }),
    );
    return ctx.use(decided(ports, { ...input, check, snapshot: read.snapshot, now: shared.now }));
  });
}

function heldEvent(ports: CandidatePorts, slot: SlotRecord, line: Pick, hold: HoldCheck): void {
  if (hold.kind === 'held-invalid') {
    ports.log.event({
      slot: slot.slot,
      event: 'limit-invalid',
      detail: { key: hold.guard, issue: line.number },
    });
  }
}

function walkLines(
  ports: CandidatePorts,
  shared: Shared,
  input: { readonly slot: SlotRecord; readonly lines: readonly Pick[]; readonly runID: string },
): Op<SlotWalk, StateError> {
  return op<{ errors: StateError }>('candidate-walk-lines')(async (ctx) => {
    const { slot, runID } = input;
    const heldLines: Pick[] = [];
    const visit = async (line: Pick, held: boolean): Promise<LineWalk> => {
      const why = cheapSkip(line, slot, ports.state.get(), shared.reserved, shared.now);
      if (why !== undefined) return skipped(ports, slot, line, why);
      const hold = held ? ({ kind: 'free' } as const) : holdOf(line, shared.board, shared.wip);
      if (hold.kind !== 'free') {
        heldEvent(ports, slot, line, hold);
        heldLines.push(line);
        return { kind: 'next' };
      }
      return ctx.use(tryLine(ports, shared, { slot, line, runID }));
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

function wipOf(text: string): Wip {
  return { 'wip-plan': limitOf(text, 'wip-plan'), 'wip-code': limitOf(text, 'wip-code') };
}

function freeSlots(
  ports: CandidatePorts,
  input: { readonly now: number; readonly exclude: readonly string[] },
): Op<readonly SlotRecord[], StateError> {
  return op<{ errors: StateError }>('candidate-free-slots')(async (ctx) => {
    const state = ports.state.get();
    const free: SlotRecord[] = [];
    for (const slot of state.slots) {
      if (slot.role !== 'worker' || input.exclude.includes(slot.slot)) continue;
      const found = await ctx.use(settle(ports.herdr.agent(slot.slot)));
      const agent = found.kind === 'ok' ? found.value : undefined;
      if (isFree(slot, agent, state, { now: input.now, once: ports.once })) free.push(slot);
    }
    return free;
  });
}

function setPickTime(
  ports: CandidatePorts,
  slots: readonly SlotRecord[],
  at: number,
): Op<void, StateError> {
  return op<{ errors: StateError }>('candidate-set-pick-time')(async (ctx) => {
    const names = new Set(slots.map((slot) => slot.slot));
    await ctx.use(
      ports.state.update((state) => ({
        ...state,
        slots: state.slots.map((slot) =>
          names.has(slot.slot) ? { ...slot, nextPickAt: isoOf(at) } : slot,
        ),
      })),
    );
  });
}

const EMPTY: ClaimTick = Object.freeze({
  claimed: Object.freeze([]),
  idle: Object.freeze([]),
  boardFailure: undefined,
  fatal: undefined,
});

function earliestDeferral(ports: CandidatePorts, picks: readonly Pick[], now: number): number {
  const times = picks.flatMap((pick) => {
    const found = ports.memory.deferrals.get(pick.number);
    return found !== undefined && found.until > now ? [found.until] : [];
  });
  return Math.min(Number.POSITIVE_INFINITY, ...times);
}

function room(state: DirectorState): boolean {
  return state.caps.maxItems === null || state.counters.runs < state.caps.maxItems;
}

function boardFailed(
  ports: CandidatePorts,
  slots: readonly SlotRecord[],
  now: number,
  failure: 'pick' | 'rate-limited',
): Op<ClaimTick, StateError> {
  return op<{ errors: StateError }>('candidate-board-failed')(async (ctx) => {
    if (slots.length > 0) await ctx.use(setPickTime(ports, slots, now + ports.limits.breaker));
    return { claimed: [], idle: [], boardFailure: failure, fatal: undefined };
  });
}

type BoardOutcome =
  | { readonly kind: 'read'; readonly read: BoardRead }
  | { readonly kind: 'failed'; readonly tick: ClaimTick };

function readBoard(
  ports: CandidatePorts,
  free: readonly SlotRecord[],
  now: number,
): Op<BoardOutcome, StateError> {
  return op<{ errors: StateError }>('candidate-read-board')(async (ctx) => {
    const read = await ctx.use(settle(ports.source.board(now)));
    if (read.kind === 'ok') return { kind: 'read', read: read.value };
    if (read.kind === 'failure') {
      const limited = read.error instanceof GhRateLimitError;
      ports.log.warn(`contribute: ${read.error.message}`);
      const tick = await ctx.use(
        boardFailed(ports, limited ? free : [], now, limited ? 'rate-limited' : 'pick'),
      );
      return { kind: 'failed', tick };
    }
    return { kind: 'failed', tick: await ctx.use(boardFailed(ports, free, now, 'pick')) };
  });
}

function serveSlot(
  ports: CandidatePorts,
  shared: Shared,
  slot: SlotRecord,
): Op<SlotWalk, StateError> {
  return op<{ errors: StateError }>('candidate-serve-slot')(async (ctx) => {
    const picks = await ctx.use(choose(shared.board, workerOf(slot), shared.details, PICK_LIMIT));
    for (const number of missingFirst(picks, ports.first)) {
      noteOnce(ports, `first-${slot.slot}-${String(number)}`, () => {
        ports.log.say(`${slot.slot}: #${String(number)} is not pickable for ${slot.slot}`);
      });
    }
    const runID = runIDOf(slot.agentId, shared.now);
    const lines = orderLines(picks, ports.first);
    const walked = await ctx.use(walkLines(ports, shared, { slot, lines, runID }));
    if (walked.kind === 'none') {
      ports.memory.idleSeen.add(slot.slot);
      const retry = earliestDeferral(ports, picks, shared.now);
      const wait = Math.min(shared.now + ports.limits.pickWait, retry);
      await ctx.use(setPickTime(ports, [slot], wait));
    }
    return walked;
  });
}

function serveSlots(
  ports: CandidatePorts,
  shared: Shared,
  free: readonly SlotRecord[],
): Op<ClaimTick, StateError> {
  return op<{ errors: StateError }>('candidate-serve-slots')(async (ctx) => {
    const claimed: Claimed[] = [];
    const idle: string[] = [];
    for (const slot of free) {
      if (!room(ports.state.get())) break;
      const walked = await ctx.use(serveSlot(ports, shared, slot));
      if (walked.kind === 'fatal') {
        return { claimed, idle, boardFailure: undefined, fatal: walked.fatal };
      }
      if (walked.kind === 'claimed') claimed.push(walked.claimed);
      if (walked.kind === 'none') idle.push(slot.slot);
    }
    return { claimed, idle, boardFailure: undefined, fatal: undefined };
  });
}

export function claimForFreeSlots(
  ports: CandidatePorts,
  input: { readonly now: number; readonly exclude: readonly string[] },
): Op<ClaimTick, StateError> {
  return op<{ errors: StateError }>('candidate-claim-for-free-slots')(async (ctx) => {
    for (const slot of ports.state.get().slots) {
      if (slot.role === 'worker' && slot.run !== null && slot.run.claimCommentId === null) {
        await ctx.use(resolvePending(ports, slot));
      }
    }
    if (ports.state.get().hold !== null) return EMPTY;
    const free = await ctx.use(freeSlots(ports, input));
    if (free.length === 0) return EMPTY;
    const outcome = await ctx.use(readBoard(ports, free, input.now));
    if (outcome.kind === 'failed') return outcome.tick;
    const shared: Shared = {
      now: input.now,
      board: outcome.read.board,
      details: outcome.read.details,
      wip: wipOf(ports.limitsText),
      reserved: new Set(),
    };
    return ctx.use(serveSlots(ports, shared, free));
  });
}
