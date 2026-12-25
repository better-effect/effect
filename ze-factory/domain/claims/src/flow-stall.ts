import { DEFAULT_STALL } from '@better-effect/zf-model';
import type { SlotRecord } from '@better-effect/zf-model';
import { cooldownSkip } from './candidate-order.ts';
import type { CandidatePorts } from './candidate-ports.ts';
import type { Shared } from './candidate-walk.ts';
import { atMaxPrs } from './flow-cap.ts';
import { flowChainOf } from './flow-chain.ts';

export const STALL_ROOTS = 10;
export const STALL_REPEAT_MS = 1_800_000;
const MS_PER_MINUTE = 60_000;

function minutesSince(at: number, now: number): number {
  return Math.floor((now - at) / MS_PER_MINUTE);
}

function holdsRun(slot: SlotRecord): boolean {
  return slot.role === 'worker' && slot.run !== null;
}

export function watchRuns(ports: CandidatePorts, now: number): void {
  const { stall } = ports.memory;
  const slots = ports.state.get().slots.filter((slot) => holdsRun(slot)).length;
  if (slots <= (ports.stall ?? DEFAULT_STALL).maxRuns) {
    stall.idleSince ??= now;
    return;
  }
  const { idleSince = now, said } = stall;
  stall.idleSince = undefined;
  stall.said = undefined;
  if (said === undefined) return;
  ports.log.event({
    event: 'flow-moving',
    detail: { minutes: minutesSince(idleSince, now), slots },
  });
}

export function noteStall(ports: CandidatePorts, shared: Shared): void {
  const { stall } = ports.memory;
  const { board, details, flow, now } = shared;
  const { afterMinutes, maxRuns } = ports.stall ?? DEFAULT_STALL;
  if (afterMinutes === 0 || stall.idleSince === undefined) return;
  if (now - stall.idleSince < afterMinutes * MS_PER_MINUTE) return;
  if (!atMaxPrs(flow.load, flow.started, flow.config)) return;
  const state = ports.state.get();
  const window = { now, ms: ports.limits.itemFailureWindow };
  const { issues, reasons, roots } = flowChainOf({
    board,
    blockers: (issue) => details.knownBlockers?.(issue),
    cooling: (line) => cooldownSkip(line, state, window) !== undefined,
  });
  const largest = roots
    .slice(0, STALL_ROOTS)
    .map(({ issue, code, holds }) => ({ issue, code, holds }));
  const told = { issues, reasons, rootCount: roots.length, roots: largest };
  const picture = JSON.stringify(told);
  const { said } = stall;
  if (said?.picture === picture && now - said.at < STALL_REPEAT_MS) return;
  stall.said = { at: now, picture };
  ports.log.event({
    event: 'flow-stalled',
    detail: {
      minutes: minutesSince(stall.idleSince, now),
      maxRuns,
      openPrs: flow.load.openPrs,
      limit: flow.config.maxOpenPrs,
      ...told,
    },
  });
}
