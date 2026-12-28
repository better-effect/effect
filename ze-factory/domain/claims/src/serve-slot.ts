import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { chooseWhole } from '@better-effect/tools-pick';
import type { Pick, Progress } from '@better-effect/tools-pick';
import { DEFAULT_CLAIM_WALK, isoOf, runIDOf } from '@better-effect/zf-model';
import type { SlotRecord, StateError } from '@better-effect/zf-model';
import { PICK_LIMIT, heldLimitsOf, missingFirst, orderLines } from './candidate-order.ts';
import type { CandidatePorts } from './candidate-ports.ts';
import { noteOnce, skippedStop } from './candidate-skip.ts';
import { quickSkip, walkLines } from './candidate-walk.ts';
import type { Shared, SlotWalk } from './candidate-walk.ts';
import { workerOf } from './candidate-worker.ts';
import { latestFirst } from './flow-cap.ts';
import { flowPage } from './flow-page.ts';
import type { StoppedLine } from './flow-page.ts';
import { firstLinesOf } from './flow-stall.ts';
import { pickRefusals } from './pick-refusals.ts';
import { noteNewWork } from './pr-lines.ts';
import { readBudget } from './tick-reads.ts';
import { beginPass, countSkip, endPass } from './slot-pass.ts';
import { runnerOf, splitShare } from './claim-share.ts';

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
  readonly byIssue: ReadonlyMap<number, string>;
  readonly ordered: readonly Pick[];
  readonly progress: ReadonlyMap<number, Progress>;
}

function noteStops(
  ports: CandidatePorts,
  shared: Shared,
  slot: SlotRecord,
  stopped: readonly StoppedLine[],
): void {
  for (const each of stopped) skippedStop(ports, shared.flow.told, { slot, ...each });
}

function capOf(ports: CandidatePorts): number {
  const cap = ports.freshReads ?? DEFAULT_CLAIM_WALK.freshReads;
  return cap === 0 ? Number.POSITIVE_INFINITY : cap;
}

function isCapped(walked: SlotWalk): boolean {
  return walked.kind === 'none' && walked.capped === true;
}

function endsPages(walked: SlotWalk): boolean {
  return walked.kind !== 'none' || isCapped(walked);
}

function sharedOut(
  ports: CandidatePorts,
  shared: Shared,
  slot: SlotRecord,
  lines: readonly Pick[],
): ReturnType<typeof splitShare> {
  if (ports.shareNewWork !== true) return { own: lines, later: [] };
  return splitShare(lines, {
    me: runnerOf(slot.agentId),
    peers: ports.memory.peers,
    now: shared.now,
    wanted: firstLinesOf(ports),
  });
}

function walkShared(
  ports: CandidatePorts,
  shared: Shared,
  input: Parameters<typeof walkLines>[2],
  rest: { readonly later: Pick[]; readonly isLast: boolean },
): Op<SlotWalk, StateError> {
  return op<{ errors: StateError }>('candidate-walk-shared')(async (ctx) => {
    const { own, later } = sharedOut(ports, shared, input.slot, input.lines);
    rest.later.push(...later);
    const walked = await ctx.use(walkLines(ports, shared, { ...input, lines: own }));
    if (!rest.isLast || endsPages(walked) || rest.later.length === 0) return walked;
    return ctx.use(walkLines(ports, shared, { ...input, lines: rest.later }));
  });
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
    const held = heldLimitsOf(shared.wip);
    const budget = readBudget(ports, shared.reads, capOf(ports));
    const seen = new Set<string>();
    const later: Pick[] = [];
    let limit = ports.first.length === 0 ? PICK_LIMIT : Number.MAX_SAFE_INTEGER;
    for (;;) {
      const page = flowPage(shared.board, worker, shared.flow, limit);
      const { counts, byIssue, progress, trace } = pickRefusals();
      const chosen = await ctx.use(
        chooseWhole(
          page.board,
          worker,
          shared.details,
          page.limit,
          trace,
          undefined,
          held,
          ports.warmWidth,
          shared.flow.config.startedFirst,
        ),
      );
      if (shared.keepGoing?.() === false) {
        return {
          walked: { kind: 'cut' },
          picks: [],
          lines: 0,
          reasons: counts,
          byIssue,
          ordered: [],
          progress,
        };
      }
      const picks = chosen.filter((pick) => wanted(pick));
      const lines = orderLines(latestFirst(picks, shared.flow), firstLinesOf(ports)).filter(
        (pick) => !seen.has(keyOf(pick)),
      );
      noteMissing(ports, slot.slot, picks);
      const isLast = chosen.length < page.limit;
      const walked = await ctx.use(
        walkShared(ports, shared, { slot, lines, runID, budget }, { later, isLast }),
      );
      if (isLast || endsPages(walked)) {
        const stopped = page.stopped.filter(({ line }) => wanted(line) && !seen.has(keyOf(line)));
        noteStops(ports, shared, slot, walked.kind === 'none' ? stopped : []);
        return {
          walked,
          picks,
          lines: picks.length + stopped.length,
          reasons: counts,
          byIssue,
          ordered: lines,
          progress,
        };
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
      ...(isCapped(paged.walked) ? { readCap: capOf(ports) } : {}),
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
    if (walked.kind === 'claimed') {
      noteNewWork(ports, shared, {
        slot,
        claimed: walked.claimed,
        lines: paged.ordered,
        byIssue: paged.byIssue,
        progress: paged.progress,
        takes: (line) => quickSkip(ports, shared, slot, line) === undefined,
      });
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
