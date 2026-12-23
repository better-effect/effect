import { op, settle } from '@better-effect/kernel';
import { HOUSEKEEPING_EVERY_MS } from './housekeeping.ts';
import type { LoopContext, LoopMemory } from './loop-context.ts';

export function launchHousekeeping(context: LoopContext, memory: LoopMemory): void {
  if (memory.housekeepingTask !== undefined || memory.signal.kind !== 'none') return;
  const now = context.deps.clock.now();
  memory.housekeepingAt ??= now;
  if (now - memory.housekeepingAt < HOUSEKEEPING_EVERY_MS) return;
  memory.housekeepingAt = now;
  memory.housekeepingTask = memory.spawn(
    op('loop-housekeeping')(async (task) => {
      await task.use(settle(context.steps.housekeeping({ now })));
      memory.housekeepingTask = undefined;
    }),
  );
}
