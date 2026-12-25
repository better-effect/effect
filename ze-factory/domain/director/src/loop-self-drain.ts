import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { DirectorConfig, StateError } from '@better-effect/zf-model';
import type { LoopContext, LoopMemory } from './loop-context.ts';
import type { StopSignal } from './steps.ts';
import { holdsWork } from './stop-policy.ts';

const MINUTE_MS = 60_000;

export function selfDrainLimitMs(config: DirectorConfig): number | undefined {
  const minutes = config.base.selfUpdateDrainMinutes;
  return minutes === undefined || minutes <= 0 ? undefined : minutes * MINUTE_MS;
}

function raisedOf(signal: StopSignal, minutes: number): StopSignal {
  return {
    kind: 'now',
    by: signal.by,
    reason: 'self-update',
    why: `the drain for the self update took longer than ${String(minutes)} minutes`,
  };
}

export function selfDrainBound(
  context: LoopContext,
  memory: LoopMemory,
  now: number,
): Op<void, StateError> {
  return op<{ errors: StateError }>('loop-self-drain')(async (task) => {
    const { signal } = memory;
    if (signal.kind !== 'drain' || signal.reason !== 'self-update') return;
    const limit = selfDrainLimitMs(context.plan.config);
    if (limit === undefined) return;
    const since = memory.selfDrainSince ?? now;
    memory.selfDrainSince = since;
    const runs = context.cell.get().slots.filter(holdsWork).length;
    if (runs === 0 || now - since < limit) return;
    const minutes = Math.round(limit / MINUTE_MS);
    const raised = raisedOf(signal, minutes);
    memory.signal = raised;
    context.deps.log.line(
      'contribute',
      `${raised.why}. The runner stops the runs now and starts again. Live runs: ${String(runs)}.`,
    );
    context.deps.log.event({ event: 'self-update-drain-timeout', detail: { minutes, runs } });
    await task.use(context.steps.applyStop({ signal: raised }));
  });
}
