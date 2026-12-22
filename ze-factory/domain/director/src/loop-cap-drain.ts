import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { StateError } from '@better-effect/zf-model';
import type { LoopContext, LoopMemory } from './loop-context.ts';
import type { StopSignal } from './steps.ts';
import { holdsWork } from './stop-policy.ts';

const MINUTE_MS = 60_000;

function raisedOf(signal: StopSignal, minutes: number): StopSignal {
  return {
    kind: 'now',
    by: signal.by,
    ...(signal.cap ? { cap: signal.cap } : {}),
    reason: 'cap',
    why: `the drain after the cap took longer than ${String(minutes)} minutes`,
  };
}

export function capDrainBound(
  context: LoopContext,
  memory: LoopMemory,
  now: number,
): Op<void, StateError> {
  return op<{ errors: StateError }>('loop-cap-drain')(async (task) => {
    const { signal } = memory;
    if (signal.kind !== 'drain' || signal.reason !== 'cap') return;
    const since = memory.capDrainSince ?? now;
    memory.capDrainSince = since;
    const limit = context.knowledge.limits.capDrain;
    const runs = context.cell.get().slots.filter(holdsWork).length;
    if (runs === 0 || now - since < limit) return;
    const minutes = Math.round(limit / MINUTE_MS);
    const raised = raisedOf(signal, minutes);
    memory.signal = raised;
    context.deps.log.line(
      'contribute',
      `${raised.why}. The runner stops the runs now. Live runs: ${String(runs)}.`,
    );
    context.deps.log.event({ event: 'cap-drain-timeout', detail: { minutes, runs } });
    await task.use(context.steps.applyStop({ signal: raised }));
  });
}
