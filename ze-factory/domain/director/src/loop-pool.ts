import { op, settle } from '@better-effect/kernel';
import { messageOf } from '@better-effect/zf-model';
import type { LoopContext, LoopMemory } from './loop-context.ts';
import { backgroundBarred } from './loop-ahead.ts';
import { roomPoolOf } from './pool-plan.ts';
import { abortPool } from './pool-state.ts';

const MS_PER_SECOND = 1000;
const REASON_LIMIT = 300;

function notDue(context: LoopContext, memory: LoopMemory, now: number): boolean {
  const roomPool = roomPoolOf(context.plan);
  const { pool } = memory;
  if (pool.task !== undefined) return true;
  if (roomPool.size <= 0 && pool.scanned && pool.entries.size === 0) return true;
  if (backgroundBarred(context, memory)) return true;
  return (
    pool.lastPassAt !== undefined && now - pool.lastPassAt < roomPool.everySeconds * MS_PER_SECOND
  );
}

export function launchPool(context: LoopContext, memory: LoopMemory): void {
  const { pool } = memory;
  if (memory.signal.kind !== 'none') {
    abortPool(pool);
    return;
  }
  const step = context.steps.roomPool;
  const now = context.deps.clock.now();
  if (step === undefined || notDue(context, memory, now)) return;
  pool.lastPassAt = now;
  pool.task = memory.spawn(
    op('loop-pool')(async (task) => {
      const done = await task.use(settle(step({ now })));
      if (done.kind !== 'ok') {
        const problem = messageOf(done).slice(0, REASON_LIMIT);
        context.deps.log.event({ event: 'pool-pass-failed', detail: { problem } });
      }
      pool.task = undefined;
    }),
  );
}
