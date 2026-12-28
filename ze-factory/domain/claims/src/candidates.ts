import { restoreMissingStages } from './restore-stage.ts';
import { sendOwedNotes } from './escalation.ts';
import { timeout } from '@better-effect/core';
import { causeOf, op, panic, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { GhRateLimitError } from '@better-effect/tools-pick';
import { isFree, slotReady, wipOf } from './candidate-order.ts';
import { slotHeld, probeAllowance } from './candidate-holds.ts';
import { markTerminalGone, probeFreeSlots } from './free-slot.ts';
import type { BoardRead, CandidatePorts } from './candidate-ports.ts';
import { seatRoomOf } from './seat-room.ts';
import { readFlowState } from './plans-in-work.ts';
import { noteDecideGap } from './decide-gap.ts';
import { noteStall, watchRuns } from './flow-stall.ts';
import { noteOwnerWaits } from './owner-waits.ts';
import { notePrLines } from './pr-lines.ts';
import { serveSlot, setPickTime } from './serve-slot.ts';
import type { Shared } from './candidate-walk.ts';
import type { DirectorState, OpMeter, SlotRecord, StateError } from '@better-effect/zf-model';
import { DEFAULT_STAGE_VIEWS, clampCooldowns } from '@better-effect/zf-model';
import { claimParallelOf } from './claim-parallel.ts';
import { claimTurns } from './claim-turn.ts';
import { resolvePending } from './recover.ts';
import { servePool } from './serve-pool.ts';
import { tickReads } from './tick-reads.ts';
import {
  rebuildStageViews,
  STAGE_BUSY_CAP,
  STAGE_BUSY_LIMIT_MS,
  STAGE_REBUILD_EVERY_MS,
  STAGE_REBUILD_LIMIT_MS,
} from './stage-rebuild.ts';
import type { Claimed, ClaimTick } from './claim-types.ts';

export { readSnapshot } from './candidate-snapshot.ts';
export type { SnapshotRead } from './candidate-snapshot.ts';
export { createCandidateMemory } from './candidate-ports.ts';
export type { BoardRead, BoardSource, CandidateMemory, CandidatePorts } from './candidate-ports.ts';
export { PROBE_WIDTH } from './free-slot.ts';
export { PICK_STATES } from './pick-states.ts';

function freeSlots(
  ports: CandidatePorts,
  input: { readonly now: number; readonly exclude: readonly string[] },
): Op<readonly SlotRecord[], StateError> {
  return op<{ errors: StateError }>('candidate-free-slots')(async (ctx) => {
    const state = ports.state.get();
    const free: SlotRecord[] = [];
    const allowed = probeAllowance(state);
    const seats = seatRoomOf(state, ports.seats, input.now);
    const skipped = (slot: SlotRecord): boolean =>
      input.exclude.includes(slot.slot) ||
      !slotReady(slot) ||
      slotHeld(state, slot) ||
      !seats.has(slot.slot);
    const ready = state.slots.filter((slot) => !skipped(slot));
    const probes = await ctx.use(probeFreeSlots(ports, ready));
    for (const slot of ready) {
      const probe = probes.get(slot.slot);
      if (probe === undefined || skipped(slot)) continue;
      if (probe.kind === 'gone') await ctx.use(markTerminalGone(ports, slot));
      if (probe.kind !== 'seen') continue;
      const open = isFree(slot, probe.agent, state, {
        now: input.now,
        once: ports.once,
        shell: probe.shell,
      });
      if (open && seats.take(slot.slot) && allowed(slot)) free.push(slot);
    }
    return free;
  });
}

export const BOARD_LIMIT_MS = 300_000;

const EMPTY: ClaimTick = Object.freeze({
  claimed: Object.freeze([]),
  idle: Object.freeze([]),
  resumed: Object.freeze([]),
  boardFailure: undefined,
  fatal: undefined,
});

function clampTick(ports: CandidatePorts, now: number): Op<void, StateError> {
  return op<{ errors: StateError }>('candidate-clamp-cooldowns')(async (ctx) => {
    const times = {
      cooldownMs: ports.limits.itemCooldown,
      failureWindowMs: ports.limits.itemFailureWindow,
    };
    const before = ports.state.get().cooldowns;
    const after = clampCooldowns(before, now, times);
    if (JSON.stringify(after) === JSON.stringify(before)) return;
    await ctx.use(ports.state.update((state) => ({ ...state, cooldowns: after })));
  });
}

function rebuildCapOf({ stageViews = DEFAULT_STAGE_VIEWS }: CandidatePorts): number {
  return stageViews.perPass === 0 ? Number.POSITIVE_INFINITY : stageViews.perPass;
}

function timedRebuild(ports: CandidatePorts, now: number): Op<void, StateError> {
  return op<{ errors: StateError }>('candidate-timed-rebuild')(async (ctx) => {
    const { rebuild } = ports.memory;
    if (rebuild.at === 0) rebuild.at = now;
    if (now - rebuild.at < STAGE_REBUILD_EVERY_MS) return;
    rebuild.at = now;
    const read = await ctx.use(settle(timeout(ports.source.board(now), BOARD_LIMIT_MS)));
    switch (read.kind) {
      case 'ok':
        noteDecideGap(ports, read.value.board, now);
        await ctx.use(
          rebuildStageViews(ports, read.value.board, STAGE_BUSY_LIMIT_MS, STAGE_BUSY_CAP),
        );
        return;
      case 'failure':
      case 'defect':
        ports.log.event({ event: 'stage-rebuild-board-failed', detail: { reason: read.kind } });
        return;
      case 'aborted':
        return panic(causeOf(read));
      default:
        return read satisfies never;
    }
  });
}

function room(state: DirectorState): boolean {
  return state.caps.maxItems === null || state.counters.runs < state.caps.maxItems;
}

function boardFailed(
  ports: CandidatePorts,
  slots: readonly SlotRecord[],
  at: number,
  failure: 'pick' | 'rate-limited',
): Op<ClaimTick, StateError> {
  return op<{ errors: StateError }>('candidate-board-failed')(async (ctx) => {
    if (slots.length > 0) await ctx.use(setPickTime(ports, slots, at));
    return { claimed: [], idle: [], resumed: [], boardFailure: failure, fatal: undefined };
  });
}

export interface FirstWalk {
  readonly boardAgeMs: number;
}

export type ClaimStep =
  | 'claim:notes'
  | 'claim:pending'
  | 'claim:slots'
  | 'claim:board'
  | 'claim:stages'
  | 'claim:serve'
  | 'claim:rebuild';

export interface TickInput {
  readonly now: number;
  readonly exclude: readonly string[];
  readonly resumeOnly?: boolean;
  readonly keepGoing?: () => boolean;
  readonly first?: FirstWalk;
  readonly onClaimed?: (claimed: Claimed) => void;
  readonly meter?: OpMeter;
  readonly onStep?: (step: ClaimStep) => void;
}

function stepped<A, E>({ meter, onStep }: TickInput, step: ClaimStep, work: Op<A, E>): Op<A, E> {
  if (meter === undefined) return work;
  return op<{ errors: E }>('claim-step')(async (ctx) => {
    const value = await ctx.use(meter.timed(step, work));
    onStep?.(step);
    return value;
  });
}

type BoardOutcome =
  | { readonly kind: 'read'; readonly read: BoardRead }
  | { readonly kind: 'failed'; readonly tick: ClaimTick };

function readBoard(
  ports: CandidatePorts,
  free: readonly SlotRecord[],
  input: TickInput,
): Op<BoardOutcome, StateError> {
  return op<{ errors: StateError }>('candidate-read-board')(async (ctx) => {
    const { now, first } = input;
    const ask = first === undefined ? undefined : { maxAgeMs: first.boardAgeMs };
    const read = await ctx.use(settle(timeout(ports.source.board(now, ask), BOARD_LIMIT_MS)));
    if (read.kind === 'ok') {
      const loads = read.value.loads?.();
      if (loads !== undefined) {
        ports.log.event({ event: 'board-read', detail: { loads: loads.calls, hits: loads.hits } });
      }
      return { kind: 'read', read: read.value };
    }
    if (read.kind === 'failure') {
      const limited = read.error instanceof GhRateLimitError;
      ports.log.warn(`contribute: ${read.error.message}`);
      const gap = limited
        ? Math.min(read.error.retryAfter ?? ports.limits.breaker, ports.limits.breaker)
        : ports.limits.pickWait;
      const tick = await ctx.use(
        boardFailed(ports, free, now + gap, limited ? 'rate-limited' : 'pick'),
      );
      return { kind: 'failed', tick };
    }
    ports.log.warn(`contribute: the board read did not end in ${String(BOARD_LIMIT_MS)} ms`);
    return {
      kind: 'failed',
      tick: await ctx.use(boardFailed(ports, free, now + ports.limits.pickWait, 'pick')),
    };
  });
}

function outageTick(
  ports: CandidatePorts,
  input: {
    readonly free: readonly SlotRecord[];
    readonly claimed: readonly Claimed[];
    readonly idle: readonly string[];
    readonly failure: 'outage' | 'rate-limited';
    readonly waitMs: number | undefined;
  },
): Op<ClaimTick, StateError> {
  return op<{ errors: StateError }>('candidate-outage-tick')(async (ctx) => {
    const { claimed, idle, failure } = input;
    const waitMs = Math.min(input.waitMs ?? ports.limits.breaker, ports.limits.breaker);
    const waiting = input.free.filter((each) => !claimed.some((made) => made.slot === each.slot));
    await ctx.use(setPickTime(ports, waiting, ports.clock.now() + waitMs));
    return { claimed, idle, resumed: [], boardFailure: failure, fatal: undefined };
  });
}

function serveSlots(
  ports: CandidatePorts,
  shared: Shared,
  free: readonly SlotRecord[],
): Op<ClaimTick, StateError> {
  return op<{ errors: StateError }>('candidate-serve-slots')(async (ctx) => {
    const limit = claimParallelOf(ports.limitsText, ports.state.get().caps.maxItems);
    const pooled = await ctx.use(
      servePool(shared, {
        free,
        width: Math.min(limit, free.length),
        hasRoom: () => room(ports.state.get()),
        serve: (slot) => serveSlot(ports, shared, slot),
      }),
    );
    const { claimed, idle, terminal } = pooled;
    if (terminal?.kind === 'outage') {
      const { failure, waitMs } = terminal;
      return ctx.use(outageTick(ports, { free, claimed, idle, failure, waitMs }));
    }
    const fatal = terminal?.kind === 'fatal' ? terminal.fatal : undefined;
    return { claimed, idle, resumed: [], boardFailure: undefined, fatal };
  });
}

function rebuildAfter(
  ports: CandidatePorts,
  shared: Shared,
  tick: ClaimTick,
): Op<void, StateError> {
  return op<{ errors: StateError }>('candidate-rebuild-after')(async (ctx) => {
    if (tick.fatal !== undefined || tick.boardFailure !== undefined) return;
    ports.memory.rebuild.at = shared.now;
    watchRuns(ports, shared.now);
    noteStall(ports, shared);
    noteOwnerWaits(ports, shared);
    await ctx.use(notePrLines(ports, shared));
    await ctx.use(
      tick.claimed.length === 0
        ? rebuildStageViews(ports, shared.board, STAGE_REBUILD_LIMIT_MS, rebuildCapOf(ports))
        : rebuildStageViews(ports, shared.board, STAGE_BUSY_LIMIT_MS, STAGE_BUSY_CAP),
    );
  });
}

function walkFree(ports: CandidatePorts, input: TickInput): Op<ClaimTick, StateError> {
  return op<{ errors: StateError }>('candidate-walk-free')(async (ctx) => {
    await ctx.use(clampTick(ports, input.now));
    if (ports.state.get().hold !== null) return EMPTY;
    const free = await ctx.use(stepped(input, 'claim:slots', freeSlots(ports, input)));
    if (free.length === 0) {
      await ctx.use(stepped(input, 'claim:rebuild', timedRebuild(ports, input.now)));
      return EMPTY;
    }
    const outcome = await ctx.use(stepped(input, 'claim:board', readBoard(ports, free, input)));
    if (outcome.kind === 'failed') return outcome.tick;
    const { board: found } = outcome.read;
    const board =
      input.first === undefined
        ? await ctx.use(stepped(input, 'claim:stages', restoreMissingStages(ports, found)))
        : found;
    if (input.first === undefined) noteDecideGap(ports, board, input.now);
    const { details } = outcome.read;
    const flow = await ctx.use(
      readFlowState({ board, details, config: ports.flow, width: ports.warmWidth }),
    );
    const shared: Shared = {
      now: input.now,
      board,
      flow,
      details,
      wip: wipOf(ports.limitsText),
      reserved: new Set(),
      reads: tickReads(),
      turns: claimTurns(ports.writeWidth ?? 0),
      ...(input.keepGoing === undefined ? {} : { keepGoing: input.keepGoing }),
      ...(input.onClaimed === undefined ? {} : { onClaimed: input.onClaimed }),
    };
    const tick = await ctx.use(stepped(input, 'claim:serve', serveSlots(ports, shared, free)));
    if (input.first === undefined) {
      await ctx.use(stepped(input, 'claim:rebuild', rebuildAfter(ports, shared, tick)));
    }
    return tick;
  });
}

export function claimForFreeSlots(
  ports: CandidatePorts,
  input: TickInput,
): Op<ClaimTick, StateError> {
  return op<{ errors: StateError }>('candidate-claim-for-free-slots')(async (ctx) => {
    const resumed: string[] = [];
    await ctx.use(stepped(input, 'claim:notes', sendOwedNotes(ports, ports.memory.owedNotes)));
    const pending = input.first === undefined ? ports.state.get().slots : [];
    for (const slot of pending) {
      if (slot.role === 'worker' && slot.run !== null && slot.run.claimCommentId === null) {
        const action = await ctx.use(stepped(input, 'claim:pending', resolvePending(ports, slot)));
        if (action.kind === 'continue') resumed.push(slot.slot);
      }
    }
    watchRuns(ports, input.now);
    const tick = input.resumeOnly === true ? EMPTY : await ctx.use(walkFree(ports, input));
    return resumed.length === 0 ? tick : { ...tick, resumed };
  });
}
