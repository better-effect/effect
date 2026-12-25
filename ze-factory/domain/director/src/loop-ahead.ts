import { op, settle } from '@better-effect/kernel';
import { messageOf, runnerHeld } from '@better-effect/zf-model';
import { holdsOf } from '@better-effect/zf-state';
import { aheadPlanOf } from './ahead-state.ts';
import type { LoopContext, LoopMemory } from './loop-context.ts';

const MS_PER_SECOND = 1000;
const REASON_LIMIT = 300;

function stopAbort(memory: LoopMemory): void {
  for (const entry of memory.ahead.entries.values()) {
    if (entry.status === 'making') entry.flag.aborted = true;
  }
}

export function backgroundBarred(context: LoopContext, memory: LoopMemory): boolean {
  if (context.plan.flags.dryRun) return true;
  const state = context.cell.get();
  return state.hold !== null || runnerHeld(holdsOf(state)) || memory.candidates.own.untrusted;
}

function quiet(context: LoopContext, memory: LoopMemory, now: number): boolean {
  const { config } = aheadPlanOf(context.plan.config);
  if (config.count <= 0) return true;
  if (memory.ahead.task !== undefined || backgroundBarred(context, memory)) return true;
  const last = memory.ahead.lastPassAt;
  return last !== undefined && now - last < config.everySeconds * MS_PER_SECOND;
}

export function launchAhead(context: LoopContext, memory: LoopMemory): void {
  if (memory.signal.kind !== 'none') {
    stopAbort(memory);
    return;
  }
  const step = context.steps.prepareAhead;
  const now = context.deps.clock.now();
  if (step === undefined || quiet(context, memory, now)) return;
  memory.ahead.lastPassAt = now;
  memory.ahead.task = memory.spawn(
    op('loop-ahead')(async (task) => {
      const done = await task.use(settle(step({ now })));
      if (done.kind !== 'ok') {
        context.deps.log.event({
          event: 'ahead-failed',
          detail: { problem: messageOf(done).slice(0, REASON_LIMIT) },
        });
      }
      memory.ahead.task = undefined;
    }),
  );
}
