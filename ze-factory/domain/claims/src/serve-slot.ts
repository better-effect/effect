import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { chooseWhole } from '@better-effect/tools-pick';
import type { Pick } from '@better-effect/tools-pick';
import { isoOf, runIDOf } from '@better-effect/zf-model';
import type { SlotRecord, StateError } from '@better-effect/zf-model';
import { PICK_LIMIT, missingFirst, orderLines } from './candidate-order.ts';
import type { CandidatePorts } from './candidate-ports.ts';
import { noteOnce, skippedStop } from './candidate-skip.ts';
import { walkLines } from './candidate-walk.ts';
import type { Shared, SlotWalk } from './candidate-walk.ts';
import { workerOf } from './candidate-worker.ts';
import { latestFirst } from './flow-cap.ts';
import { flowPage } from './flow-page.ts';
import type { StoppedLine } from './flow-page.ts';
import { pickRefusals } from './pick-refusals.ts';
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

function keyOf(line: Pick): string {
  return `${String(line.number)}:${line.state}`;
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
  readonly lines: number;
  readonly reasons: ReadonlyMap<string, number>;
}

function noteStops(
  ports: CandidatePorts,
  shared: Shared,
  slot: SlotRecord,
  stopped: readonly StoppedLine[],
): void {
  for (const each of stopped) skippedStop(ports, shared.flow.told, { slot, ...each });
}

function walkPages(
  ports: CandidatePorts,
  shared: Shared,
  slot: SlotRecord,
): Op<PagedWalk, StateError> {
  return op<{ errors: StateError }>('candidate-walk-pages')(async (ctx) => {
    const worker = workerOf(slot, ports.policy, ports.noDecision, ports.slotStates?.(slot.slot));
    const runID = runIDOf(slot.agentId, shared.now);
    const wanted = (pick: Pick): boolean => ports.states?.includes(pick.state) ?? true;
    const seen = new Set<string>();
    let limit = ports.first.length === 0 ? PICK_LIMIT : Number.MAX_SAFE_INTEGER;
    for (;;) {
      const page = flowPage(shared.board, worker, shared.flow, limit);
      const { counts, trace } = pickRefusals();
      const chosen = await ctx.use(
        chooseWhole(page.board, worker, shared.details, page.limit, trace),
      );
      if (shared.keepGoing?.() === false) {
        return { walked: { kind: 'cut' }, picks: [], lines: 0, reasons: counts };
      }
      const picks = chosen.filter((pick) => wanted(pick));
      const lines = orderLines(latestFirst(picks, shared.flow), ports.first).filter(
        (pick) => !seen.has(keyOf(pick)),
      );
      noteMissing(ports, slot.slot, picks);
      const walked = await ctx.use(walkLines(ports, shared, { slot, lines, runID }));
      if (walked.kind !== 'none' || chosen.length < page.limit) {
        const stopped = page.stopped.filter(({ line }) => wanted(line) && !seen.has(keyOf(line)));
        noteStops(ports, shared, slot, walked.kind === 'none' ? stopped : []);
        return { walked, picks, lines: picks.length + stopped.length, reasons: counts };
      }
      for (const line of lines) seen.add(keyOf(line));
      limit *= PAGE_GROWTH;
    }
  });
}

function noteStarved(ports: CandidatePorts, slot: string, paged: PagedWalk): void {
  const skips = Object.fromEntries(ports.memory.passes.get(slot)?.skips ?? []);
  const { lines, reasons } = paged;
  ports.log.event({
    slot,
    event: 'pick-empty',
    detail: {
      lines,
      skips,
      ...(reasons.size === 0 ? {} : { reasons: Object.fromEntries(reasons) }),
    },
  });
}

export function serveSlot(
  ports: CandidatePorts,
  shared: Shared,
  slot: SlotRecord,
): Op<SlotWalk, StateError> {
  return op<{ errors: StateError }>('candidate-serve-slot')(async (ctx) => {
    beginPass(ports.memory, slot.slot);
    const paged = await ctx.use(walkPages(ports, shared, slot));
    const { walked, picks } = paged;
    if (walked.kind === 'none' && paged.lines === 0) {
      countSkip(ports.memory, slot.slot, 'empty-list');
    }
    endPass(ports.memory, slot.slot, { walked: walked.kind, now: shared.now });
    if (walked.kind === 'stop') {
      await ctx.use(setPickTime(ports, [slot], shared.now + ports.limits.pickWait));
    }
    if (walked.kind === 'none') {
      noteStarved(ports, slot.slot, paged);
      ports.memory.idleSeen.add(slot.slot);
      const retry = earliestDeferral(ports, picks, shared.now);
      const wait = Math.min(shared.now + ports.limits.pickWait, retry);
      await ctx.use(setPickTime(ports, [slot], wait));
    }
    return walked;
  });
}
