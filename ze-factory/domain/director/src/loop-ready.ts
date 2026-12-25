import { op, settle } from '@better-effect/kernel';
import { DEFAULT_READY_BUFFER, messageOf } from '@better-effect/zf-model';
import type { LoopContext, LoopMemory } from './loop-context.ts';
import { backgroundBarred } from './loop-ahead.ts';
import { abortReady } from './ready-state.ts';

const MS_PER_SECOND = 1000;
const REASON_LIMIT = 300;

function notDue(context: LoopContext, memory: LoopMemory, now: number): boolean {
  const { readyBuffer = DEFAULT_READY_BUFFER } = context.plan.config;
  const { task, lastPassAt } = memory.ready;
  if (task !== undefined || readyBuffer.size <= 0) return true;
  if (backgroundBarred(context, memory)) return true;
  return lastPassAt !== undefined && now - lastPassAt < readyBuffer.everySeconds * MS_PER_SECOND;
}

export function launchReady(context: LoopContext, memory: LoopMemory): void {
  const { ready } = memory;
  if (memory.signal.kind !== 'none') {
    abortReady(ready);
    return;
  }
  const step = context.steps.readyBuffer;
  const now = context.deps.clock.now();
  if (step === undefined || notDue(context, memory, now)) return;
  ready.lastPassAt = now;
  ready.task = memory.spawn(
    op('loop-ready')(async (task) => {
      const done = await task.use(settle(step({ now })));
      if (done.kind !== 'ok') {
        const problem = messageOf(done).slice(0, REASON_LIMIT);
        context.deps.log.event({ event: 'ready-pass-failed', detail: { problem } });
      }
      ready.task = undefined;
    }),
  );
}
