import { op, settle } from '@better-effect/kernel';
import { messageOf } from '@better-effect/zf-model';
import { HOUSEKEEPING_EVERY_MS } from './housekeeping.ts';
import type { LoopContext, LoopMemory } from './loop-context.ts';
import { noteStartTiming } from './start-timing.ts';

export function launchHousekeeping(context: LoopContext, memory: LoopMemory): void {
  if (memory.housekeepingTask !== undefined || memory.signal.kind !== 'none') return;
  const now = context.deps.clock.now();
  memory.housekeepingAt ??= now - HOUSEKEEPING_EVERY_MS;
  if (now - memory.housekeepingAt < HOUSEKEEPING_EVERY_MS) return;
  memory.housekeepingAt = now;
  memory.housekeepingTask = memory.spawn(
    op('loop-housekeeping')(async (task) => {
      const done = await task.use(settle(context.steps.housekeeping({ now })));
      if (done.kind !== 'ok' && !memory.housekeepingFailedSaid) {
        memory.housekeepingFailedSaid = true;
        context.deps.log.event({
          event: 'housekeeping-failed',
          detail: { problem: messageOf(done).slice(0, 300) },
        });
      }
      noteStartTiming(context, memory, 'first-cleanup', { ok: done.kind === 'ok' });
      memory.housekeepingTask = undefined;
    }),
  );
}
