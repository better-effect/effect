import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { RUNNER_FAULT_CLASS, TICK_MS } from '@better-effect/zf-model';
import type { SlotRecord } from '@better-effect/zf-model';
import type { Pick } from '@better-effect/tools-pick';
import type { CandidatePorts } from './candidate-ports.ts';
import { noteOnce } from './candidate-skip.ts';

const GATED_STATES: readonly string[] = Object.freeze(['red', 'green', 'plan']);
const EVENT_KEY = 'gate-start-refused';
export const STALE_FINDING_MS = 900_000;

function episodeStart(ports: CandidatePorts, now: number): number | undefined {
  const last = ports.memory.startLast.at;
  ports.memory.startLast.at = now;
  const first = ports.startFinding.at();
  const stale =
    last !== undefined && now - last > Math.max(STALE_FINDING_MS, 4 * ports.limits.pickWait);
  return stale ? undefined : first;
}

export type StartRefused =
  | { readonly kind: 'fatal'; readonly fatal: typeof RUNNER_FAULT_CLASS }
  | { readonly kind: 'next' };

export function startRefusedOf(
  ports: CandidatePorts,
  input: { readonly slot: SlotRecord; readonly line: Pick; readonly state: string },
): Op<StartRefused | undefined> {
  return op('candidate-gate-start')(async (ctx) => {
    const { slot, line, state } = input;
    if (ports.startRefusal === undefined || !GATED_STATES.includes(state)) return undefined;
    const why = await ctx.use(ports.startRefusal(state));
    if (why === undefined) {
      ports.startFinding.set(undefined);
      ports.memory.startLast.at = undefined;
      return undefined;
    }
    const now = ports.clock.now();
    const first = episodeStart(ports, now);
    if (first === undefined) ports.startFinding.set(now);
    noteOnce(ports, EVENT_KEY, () => {
      ports.log.event({
        slot: slot.slot,
        event: 'gate-start-refused',
        detail: { issue: line.number, state, why },
      });
      ports.log.warn(`contribute: no claim, a gate cannot start in the main clone: ${why}`);
    });
    const stayed = first !== undefined && now - first >= TICK_MS;
    return stayed ? { kind: 'fatal', fatal: RUNNER_FAULT_CLASS } : { kind: 'next' };
  });
}
