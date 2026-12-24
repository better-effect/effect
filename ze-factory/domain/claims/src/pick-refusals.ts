import type { PickTrace } from '@better-effect/tools-pick';
import type { CandidatePorts } from './candidate-ports.ts';
import { noteOnce } from './candidate-skip.ts';

export interface PickRefusals {
  readonly trace: PickTrace;
  readonly counts: ReadonlyMap<string, number>;
}

export function pickRefusals(): PickRefusals {
  const counts = new Map<string, number>();
  return {
    counts,
    trace: {
      skip: (_issue, reason) => {
        counts.set(reason, (counts.get(reason) ?? 0) + 1);
      },
      conflict: () => undefined,
    },
  };
}

export function noteRefusals(ports: CandidatePorts, slot: string, refusals: PickRefusals): void {
  if (refusals.counts.size === 0) return;
  const reasons = [...refusals.counts.keys()].toSorted((left, right) => left.localeCompare(right));
  noteOnce(ports, `pick-refused-${slot}-${reasons.join('|')}`, () => {
    ports.log.event({
      slot,
      event: 'pick-refused',
      detail: { reasons: Object.fromEntries(refusals.counts) },
    });
  });
}
