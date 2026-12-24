import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { StateError } from '@better-effect/zf-model';
import type { LoopContext, LoopMemory } from './loop-context.ts';
import type { StopSignal } from './steps.ts';
import { holdsWork } from './stop-policy.ts';

const MINUTE_MS = 60_000;

const BOUNDED = Object.freeze({
  cap: Object.freeze({ name: 'the drain after the cap', event: 'cap-drain-timeout' }),
  'self-update': Object.freeze({
    name: 'the drain for the newer runner',
    event: 'self-update-drain-timeout',
  }),
});

type BoundedReason = keyof typeof BOUNDED;

function boundedOf(signal: StopSignal): BoundedReason | undefined {
  if (signal.kind !== 'drain') return undefined;
  return signal.reason === 'cap' || signal.reason === 'self-update' ? signal.reason : undefined;
}

function raisedOf(signal: StopSignal, reason: BoundedReason, minutes: number): StopSignal {
  return {
    kind: 'now',
    by: signal.by,
    ...(signal.cap ? { cap: signal.cap } : {}),
    reason,
    why: `${BOUNDED[reason].name} took longer than ${String(minutes)} minutes`,
  };
}

export function capDrainBound(
  context: LoopContext,
  memory: LoopMemory,
  now: number,
): Op<void, StateError> {
  return op<{ errors: StateError }>('loop-cap-drain')(async (task) => {
    const { signal } = memory;
    const reason = boundedOf(signal);
    if (reason === undefined) return;
    const since = memory.capDrainSince ?? now;
    memory.capDrainSince = since;
    const limit = context.knowledge.limits.capDrain;
    const runs = context.cell.get().slots.filter(holdsWork).length;
    if (runs === 0 || now - since < limit) return;
    const minutes = Math.round(limit / MINUTE_MS);
    const raised = raisedOf(signal, reason, minutes);
    memory.signal = raised;
    context.deps.log.line(
      'contribute',
      `${raised.why}. The runner stops the runs now. Live runs: ${String(runs)}.`,
    );
    context.deps.log.event({ event: BOUNDED[reason].event, detail: { minutes, runs } });
    await task.use(context.steps.applyStop({ signal: raised }));
  });
}
