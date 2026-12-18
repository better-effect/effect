import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import {
  GhRateLimitError,
  cacheFolder,
  choose,
  fileStore,
  loadBoard,
  openCache,
  readAuthToken,
  tokenOf,
  trackerDetails,
} from '@better-effect/tools-pick';
import type { GhFailure, Pick } from '@better-effect/tools-pick';
import { PICK_LIMIT, isFree, missingFirst, orderLines } from './candidate-order.ts';
import type { BoardRead, BoardSource, CandidatePorts } from './candidate-ports.ts';
import { noteOnce, walkLines, wipOf, workerOf } from './candidate-walk.ts';
import type { Shared } from './candidate-walk.ts';
import type { StateError } from './errors.ts';
import { isoOf, runIDOf } from './model.ts';
import type { DirectorState, SlotRecord } from './model.ts';
import { resolvePending } from './recover.ts';
import type { SlotWalk } from './candidate-walk.ts';
import type { Claimed, ClaimTick } from './steps.ts';

export { readSnapshot } from './candidate-snapshot.ts';
export type { SnapshotRead } from './candidate-snapshot.ts';
export { createCandidateMemory } from './candidate-ports.ts';
export type { BoardRead, BoardSource, CandidateMemory, CandidatePorts } from './candidate-ports.ts';
export { PICK_STATES } from './candidate-walk.ts';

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
