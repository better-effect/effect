import { DEFAULT_STALL } from '@better-effect/zf-model';
import type { SlotRecord } from '@better-effect/zf-model';
import { cooldownSkip, windowOf } from './candidate-order.ts';
import type { CandidatePorts } from './candidate-ports.ts';
import type { Shared } from './candidate-walk.ts';
import { atMaxPrs, prCountOf } from './flow-cap.ts';
import { blockerRootsOf, flowChainOf } from './flow-chain.ts';
import type { ChainRoot } from './flow-chain.ts';
import { ownerFieldsOf } from './owner-waits.ts';

export const STALL_ROOTS = 10;
export const STALL_REPEAT_MS = 1_800_000;
const MS_PER_MINUTE = 60_000;

function minutesSince(at: number, now: number): number {
  return Math.floor((now - at) / MS_PER_MINUTE);
}

function holdsRun(slot: SlotRecord): boolean {
  return slot.role === 'worker' && slot.run !== null;
}

function runsOf(ports: CandidatePorts): number {
  return ports.state.get().slots.filter((slot) => holdsRun(slot)).length;
}

function endStall(ports: CandidatePorts, now: number, slots: number): void {
  const { stall } = ports.memory;
  const { idleSince = now, said } = stall;
  if (said === undefined) return;
  stall.idleSince = now;
  stall.said = undefined;
  ports.log.event({
    event: 'flow-moving',
    detail: { minutes: minutesSince(idleSince, now), slots },
  });
}

export function watchRuns(ports: CandidatePorts, now: number): void {
  const { stall } = ports.memory;
  const slots = runsOf(ports);
  if (slots <= (ports.stall ?? DEFAULT_STALL).maxRuns) {
    stall.idleSince ??= now;
    return;
  }
  endStall(ports, now, slots);
  stall.idleSince = undefined;
}

export function firstLinesOf(
  ports: Pick<CandidatePorts, 'first' | 'memory' | 'stall'>,
): readonly number[] {
  const roots = ports.stall?.rootsFirst === true ? ports.memory.stall.said?.roots : undefined;
  return roots === undefined ? ports.first : [...new Set([...ports.first, ...roots])];
}

function stallCounts(ports: CandidatePorts, { flow }: Shared): boolean {
  if (flow.config.maxOpenPrs === 0) return ports.stall?.withoutLimit === true;
  return atMaxPrs(flow.load, flow.started, flow.config);
}

function nothingToFinish(issues: number, { flow }: Shared): boolean {
  return issues === 0 && flow.config.maxOpenPrs === 0;
}

function largestOf(roots: readonly ChainRoot[]) {
  return roots.slice(0, STALL_ROOTS).map(({ issue, code, holds }) => ({ issue, code, holds }));
}

export function noteStall(ports: CandidatePorts, shared: Shared): void {
  const { stall } = ports.memory;
  const { board, details, flow, now } = shared;
  const { afterMinutes, maxRuns } = ports.stall ?? DEFAULT_STALL;
  if (afterMinutes === 0 || stall.idleSince === undefined) return;
  if (!stallCounts(ports, shared)) {
    endStall(ports, now, runsOf(ports));
    return;
  }
  if (now - stall.idleSince < afterMinutes * MS_PER_MINUTE) return;
  const state = ports.state.get();
  const window = windowOf(ports.limits, now);
  const { issues, reasons, roots } = flowChainOf({
    board,
    blockers: (issue) => details.knownBlockers?.(issue),
    cooling: (line) => cooldownSkip(line, state, window) !== undefined,
  });
  if (nothingToFinish(issues, shared)) {
    endStall(ports, now, runsOf(ports));
    return;
  }
  const told = { issues, reasons, rootCount: roots.length, roots: largestOf(roots) };
  const picture = JSON.stringify(told);
  const { said } = stall;
  if (said?.picture === picture && now - said.at < STALL_REPEAT_MS) return;
  stall.said = {
    at: now,
    picture,
    roots: blockerRootsOf(board, roots).map(({ issue }) => issue),
  };
  ports.log.event({
    event: 'flow-stalled',
    detail: {
      minutes: minutesSince(stall.idleSince, now),
      maxRuns,
      openPrs: prCountOf(flow.load, flow.started),
      limit: flow.config.maxOpenPrs,
      ...told,
      ...ownerFieldsOf(ports, { board, roots, now }),
    },
  });
}
