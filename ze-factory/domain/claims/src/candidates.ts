import { restoreMissingStages } from './restore-stage.ts';
import { timeout } from '@better-effect/core';
import { causeOf, op, panic, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { GhRateLimitError, chooseWhole } from '@better-effect/tools-pick';
import type { Pick, Worker } from '@better-effect/tools-pick';
import { PICK_LIMIT, isFree, missingFirst, orderLines, slotReady } from './candidate-order.ts';
import { slotHeld, probeAllowance } from './candidate-holds.ts';
import { markTerminalGone, probeFreeSlot } from './free-slot.ts';
import type { BoardRead, CandidatePorts } from './candidate-ports.ts';
import { noteOnce } from './candidate-skip.ts';
import { walkLines, wipOf, workerOf } from './candidate-walk.ts';
import type { Shared } from './candidate-walk.ts';
import type { StateError, DirectorState, SlotRecord } from '@better-effect/zf-model';
import { clampCooldowns, isoOf, runIDOf } from '@better-effect/zf-model';
import { claimParallelOf } from './claim-parallel.ts';
import { resolvePending } from './recover.ts';
import { servePool } from './serve-pool.ts';
import { tickReads } from './tick-reads.ts';
import { beginPass, countSkip, endPass } from './slot-pass.ts';
import { boardCounts, listTrace, slotIdleEvent } from './pick-counts.ts';
import {
  rebuildStageViews,
  STAGE_BUSY_CAP,
  STAGE_BUSY_LIMIT_MS,
  STAGE_REBUILD_EVERY_MS,
} from './stage-rebuild.ts';
import type { SlotWalk } from './candidate-walk.ts';
import type { Claimed, ClaimTick } from './claim-types.ts';

export { readSnapshot } from './candidate-snapshot.ts';
export type { SnapshotRead } from './candidate-snapshot.ts';
export { createCandidateMemory } from './candidate-ports.ts';
export type { BoardRead, BoardSource, CandidateMemory, CandidatePorts } from './candidate-ports.ts';
export { PICK_STATES } from './pick-states.ts';

function rotated(slots: readonly SlotRecord[], from: string | undefined): readonly SlotRecord[] {
  const at = slots.findIndex((slot) => slot.slot === from);
  return at <= 0 ? slots : [...slots.slice(at), ...slots.slice(0, at)];
}

function nextStart(
  slots: readonly SlotRecord[],
  free: readonly SlotRecord[],
  left: readonly SlotRecord[],
): string | undefined {
  const [waiting] = left;
  if (waiting !== undefined) return waiting.slot;
  const at = slots.findIndex((slot) => slot.slot === free[0]?.slot);
  return slots[(at + 1) % slots.length]?.slot;
}

function freeSlots(
  ports: CandidatePorts,
  input: { readonly now: number; readonly exclude: readonly string[] },
): Op<readonly SlotRecord[], StateError> {
  return op<{ errors: StateError }>('candidate-free-slots')(async (ctx) => {
    const state = ports.state.get();
    const free: SlotRecord[] = [];
    const allowed = probeAllowance(state);
    for (const slot of rotated(state.slots, ports.memory.rotation.from)) {
      if (input.exclude.includes(slot.slot) || !slotReady(slot) || slotHeld(state, slot)) continue;
      const probe = await ctx.use(probeFreeSlot(ports, slot.slot));
      if (probe.kind === 'gone') await ctx.use(markTerminalGone(ports, slot));
      if (probe.kind !== 'seen') continue;
      const open = isFree(slot, probe.agent, state, {
        now: input.now,
        once: ports.once,
        shell: probe.shell,
      });
      if (open && allowed(slot)) free.push(slot);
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

export const BOARD_LIMIT_MS = 300_000;
export const SLOT_WALK_LIMIT_MS = 300_000;
export const CLAIM_PASS_LIMIT_MS = 600_000;

const EMPTY: ClaimTick = Object.freeze({
  claimed: Object.freeze([]),
  idle: Object.freeze([]),
  resumed: Object.freeze([]),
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

function timedRebuild(ports: CandidatePorts, now: number): Op<void, StateError> {
  return op<{ errors: StateError }>('candidate-timed-rebuild')(async (ctx) => {
    const { rebuild } = ports.memory;
    if (rebuild.at === 0) rebuild.at = now;
    if (now - rebuild.at < STAGE_REBUILD_EVERY_MS) return;
    rebuild.at = now;
    const read = await ctx.use(settle(timeout(ports.source.board(now), BOARD_LIMIT_MS)));
    switch (read.kind) {
      case 'ok':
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

type BoardOutcome =
  | { readonly kind: 'read'; readonly read: BoardRead }
  | { readonly kind: 'failed'; readonly tick: ClaimTick };

function pickWorker(ports: CandidatePorts, slot: SlotRecord): Worker {
  return workerOf(slot, ports.policy, ports.noDecision, ports.slotStates?.(slot.slot));
}

function readBoard(
  ports: CandidatePorts,
  free: readonly SlotRecord[],
  now: number,
): Op<BoardOutcome, StateError> {
  return op<{ errors: StateError }>('candidate-read-board')(async (ctx) => {
    const read = await ctx.use(settle(timeout(ports.source.board(now), BOARD_LIMIT_MS)));
    if (read.kind === 'ok') {
      const loads = read.value.loads?.();
      const workers = free.map((slot) => pickWorker(ports, slot));
      ports.log.event({
        event: 'board-read',
        detail: {
          ...(loads === undefined ? {} : { loads: loads.calls, hits: loads.hits }),
          ...boardCounts(read.value.board, workers),
        },
      });
      return { kind: 'read', read: read.value };
    }
    if (read.kind === 'failure') {
      const limited = read.error instanceof GhRateLimitError;
      ports.log.warn(`contribute: ${read.error.message}`);
      const gap = limited ? ports.limits.breaker : ports.limits.pickWait;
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

function slotShared(ports: CandidatePorts, pass: Shared): Shared {
  const startedAt = ports.clock.now();
  return {
    ...pass,
    keepGoing: () =>
      pass.keepGoing?.() !== false && ports.clock.now() < startedAt + SLOT_WALK_LIMIT_MS,
  };
}

function serveSlot(
  ports: CandidatePorts,
  pass: Shared,
  slot: SlotRecord,
): Op<SlotWalk, StateError> {
  return op<{ errors: StateError }>('candidate-serve-slot')(async (ctx) => {
    const shared = slotShared(ports, pass);
    beginPass(ports.memory, slot.slot);
    const worker = pickWorker(ports, slot);
    const listed = listTrace();
    const chosen = await ctx.use(
      chooseWhole(shared.board, worker, shared.details, PICK_LIMIT, listed.trace),
    );
    if (shared.keepGoing?.() === false) return { kind: 'cut' };
    const picks = chosen.filter((pick) => ports.states?.includes(pick.state) ?? true);
    for (const number of missingFirst(picks, ports.first)) {
      noteOnce(ports, `first-${slot.slot}-${String(number)}`, () => {
        ports.log.say(`${slot.slot}: #${String(number)} is not pickable for ${slot.slot}`);
      });
    }
    const runID = runIDOf(slot.agentId, shared.now);
    const lines = orderLines(picks, ports.first);
    if (lines.length === 0) countSkip(ports.memory, slot.slot, 'empty-list');
    const walked = await ctx.use(walkLines(ports, shared, { slot, lines, runID }));
    endPass(ports.memory, slot.slot, { walked: walked.kind, now: shared.now });
    if (walked.kind === 'stop') {
      await ctx.use(setPickTime(ports, [slot], shared.now + ports.limits.pickWait));
    }
    if (walked.kind === 'none') {
      ports.memory.idleSeen.add(slot.slot);
      slotIdleEvent(ports, {
        slot,
        worker,
        board: shared.board,
        skipped: listed.skipped,
        lines: lines.length,
        walk: ports.memory.passes.get(slot.slot)?.skips,
      });
      const retry = earliestDeferral(ports, picks, shared.now);
      const wait = Math.min(shared.now + ports.limits.pickWait, retry);
      await ctx.use(setPickTime(ports, [slot], wait));
    }
    return walked;
  });
}

function outageTick(
  ports: CandidatePorts,
  input: {
    readonly shared: Shared;
    readonly free: readonly SlotRecord[];
    readonly claimed: readonly Claimed[];
    readonly idle: readonly string[];
    readonly failure: 'outage' | 'rate-limited';
  },
): Op<ClaimTick, StateError> {
  return op<{ errors: StateError }>('candidate-outage-tick')(async (ctx) => {
    const { claimed, idle, failure } = input;
    const waiting = input.free.filter((each) => !claimed.some((made) => made.slot === each.slot));
    await ctx.use(setPickTime(ports, waiting, ports.clock.now() + ports.limits.breaker));
    return { claimed, idle, resumed: [], boardFailure: failure, fatal: undefined };
  });
}

function serveSlots(
  ports: CandidatePorts,
  shared: Shared,
  free: readonly SlotRecord[],
): Op<ClaimTick, StateError> {
  return op<{ errors: StateError }>('candidate-serve-slots')(async (ctx) => {
    const width = claimParallelOf(ports.limitsText, ports.state.get().caps.maxItems);
    const passEnd = ports.clock.now() + CLAIM_PASS_LIMIT_MS;
    const pooled = await ctx.use(
      servePool(shared, {
        free,
        width,
        hasRoom: () => room(ports.state.get()) && ports.clock.now() < passEnd,
        serve: (slot) => serveSlot(ports, shared, slot),
      }),
    );
    const { claimed, idle, deferred, left, terminal } = pooled;
    ports.memory.rotation.from = nextStart(ports.state.get().slots, free, left);
    if (terminal?.kind === 'outage') {
      return ctx.use(outageTick(ports, { shared, free, claimed, idle, failure: terminal.failure }));
    }
    if (deferred.length > 0) {
      await ctx.use(setPickTime(ports, deferred, ports.clock.now() + ports.limits.breaker));
    }
    const fatal = terminal?.kind === 'fatal' ? terminal.fatal : undefined;
    const down = deferred.length > 0 && deferred.length + left.length === free.length;
    return { claimed, idle, resumed: [], boardFailure: down ? 'outage' : undefined, fatal };
  });
}

interface TickInput {
  readonly now: number;
  readonly exclude: readonly string[];
  readonly keepGoing?: () => boolean;
  readonly onClaimed?: (claimed: Claimed) => void;
}

function walkFree(ports: CandidatePorts, input: TickInput): Op<ClaimTick, StateError> {
  return op<{ errors: StateError }>('candidate-walk-free')(async (ctx) => {
    await ctx.use(clampTick(ports, input.now));
    if (ports.state.get().hold !== null) return EMPTY;
    const free = await ctx.use(freeSlots(ports, input));
    if (free.length === 0) {
      await ctx.use(timedRebuild(ports, input.now));
      return EMPTY;
    }
    const outcome = await ctx.use(readBoard(ports, free, input.now));
    if (outcome.kind === 'failed') return outcome.tick;
    const shared: Shared = {
      now: input.now,
      board: await ctx.use(restoreMissingStages(ports, outcome.read.board)),
      details: outcome.read.details,
      wip: wipOf(ports.limitsText),
      reserved: new Set(),
      reads: tickReads(),
      ...(input.keepGoing === undefined ? {} : { keepGoing: input.keepGoing }),
      ...(input.onClaimed === undefined ? {} : { onClaimed: input.onClaimed }),
    };
    const tick = await ctx.use(serveSlots(ports, shared, free));
    if (tick.fatal === undefined && tick.boardFailure === undefined) {
      ports.memory.rebuild.at = input.now;
      await ctx.use(
        tick.claimed.length === 0
          ? rebuildStageViews(ports, shared.board)
          : rebuildStageViews(ports, shared.board, STAGE_BUSY_LIMIT_MS, STAGE_BUSY_CAP),
      );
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
    for (const slot of ports.state.get().slots) {
      if (slot.role === 'worker' && slot.run !== null && slot.run.claimCommentId === null) {
        const action = await ctx.use(resolvePending(ports, slot));
        if (action.kind === 'continue') resumed.push(slot.slot);
      }
    }
    const tick = await ctx.use(walkFree(ports, input));
    return resumed.length === 0 ? tick : { ...tick, resumed };
  });
}
