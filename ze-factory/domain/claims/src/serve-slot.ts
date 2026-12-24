import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { chooseWhole } from '@better-effect/tools-pick';
import type { Pick } from '@better-effect/tools-pick';
import { DEFAULT_CLAIM_WALK, isoOf, runIDOf } from '@better-effect/zf-model';
import type { SlotRecord, StateError } from '@better-effect/zf-model';
import { PICK_LIMIT, heldLimitsOf, missingFirst, orderLines } from './candidate-order.ts';
import type { CandidatePorts } from './candidate-ports.ts';
import { noteOnce } from './candidate-skip.ts';
import { walkLines } from './candidate-walk.ts';
import type { Shared, SlotWalk } from './candidate-walk.ts';
import { workerOf } from './candidate-worker.ts';
import { readBudget } from './tick-reads.ts';
import { beginPass, countSkip, endPass } from './slot-pass.ts';

export const PAGE_GROWTH = 2;

export function setPickTime(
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

function earliestDeferral(ports: CandidatePorts, picks: readonly Pick[], now: number): number {
  const times = picks.flatMap((pick) => {
    const found = ports.memory.deferrals.get(pick.number);
    return found !== undefined && found.until > now ? [found.until] : [];
  });
  return Math.min(Number.POSITIVE_INFINITY, ...times);
}

function noteMissing(ports: CandidatePorts, slot: string, picks: readonly Pick[]): void {
  for (const number of missingFirst(picks, ports.first)) {
    noteOnce(ports, `first-${slot}-${String(number)}`, () => {
      ports.log.say(`${slot}: #${String(number)} is not pickable for ${slot}`);
    });
  }
}

interface PagedWalk {
  readonly walked: SlotWalk;
  readonly picks: readonly Pick[];
}

function capOf(ports: CandidatePorts): number {
  return ports.freshReads ?? DEFAULT_CLAIM_WALK.freshReads;
}

function walkPages(
  ports: CandidatePorts,
  shared: Shared,
  slot: SlotRecord,
): Op<PagedWalk, StateError> {
  return op<{ errors: StateError }>('candidate-walk-pages')(async (ctx) => {
    const worker = workerOf(slot, ports.policy, ports.noDecision, ports.slotStates?.(slot.slot));
    const runID = runIDOf(slot.agentId, shared.now);
    const held = heldLimitsOf(shared.wip);
    const budget = readBudget(ports, shared.reads, capOf(ports));
    const seen = new Set<string>();
    let limit = ports.first.length === 0 ? PICK_LIMIT : Number.MAX_SAFE_INTEGER;
    for (;;) {
      const chosen = await ctx.use(
        chooseWhole(shared.board, worker, shared.details, limit, undefined, undefined, held),
      );
      if (shared.keepGoing?.() === false) return { walked: { kind: 'cut' }, picks: [] };
      const picks = chosen.filter((pick) => ports.states?.includes(pick.state) ?? true);
      const lines = orderLines(picks, ports.first).filter(
        (pick) => !seen.has(`${String(pick.number)}:${pick.state}`),
      );
      noteMissing(ports, slot.slot, picks);
      const walked = await ctx.use(walkLines(ports, shared, { slot, lines, runID, budget }));
      if (walked.kind !== 'none' || walked.capped || chosen.length < limit)
        return { walked, picks };
      for (const line of lines) seen.add(`${String(line.number)}:${line.state}`);
      limit *= PAGE_GROWTH;
    }
  });
}

function noteStarved(ports: CandidatePorts, slot: string, lines: number, capped: boolean): void {
  const skips = Object.fromEntries(ports.memory.passes.get(slot)?.skips ?? []);
  ports.log.event({
    slot,
    event: 'pick-empty',
    detail: { lines, skips, ...(capped ? { readCap: capOf(ports) } : {}) },
  });
}

export function serveSlot(
  ports: CandidatePorts,
  shared: Shared,
  slot: SlotRecord,
): Op<SlotWalk, StateError> {
  return op<{ errors: StateError }>('candidate-serve-slot')(async (ctx) => {
    beginPass(ports.memory, slot.slot);
    const { walked, picks } = await ctx.use(walkPages(ports, shared, slot));
    if (walked.kind === 'none' && picks.length === 0) {
      countSkip(ports.memory, slot.slot, 'empty-list');
    }
    endPass(ports.memory, slot.slot, { walked: walked.kind, now: shared.now });
    if (walked.kind === 'stop') {
      await ctx.use(setPickTime(ports, [slot], shared.now + ports.limits.pickWait));
    }
    if (walked.kind === 'none') {
      noteStarved(ports, slot.slot, picks.length, walked.capped === true);
      ports.memory.idleSeen.add(slot.slot);
      const retry = earliestDeferral(ports, picks, shared.now);
      const wait = Math.min(shared.now + ports.limits.pickWait, retry);
      await ctx.use(setPickTime(ports, [slot], wait));
    }
    return walked;
  });
}
