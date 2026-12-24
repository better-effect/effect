import type { JSONValue } from '@better-effect/zf-model';
import type { LoopContext, LoopMemory } from './loop-context.ts';

export function noteStartTiming(
  context: LoopContext,
  memory: LoopMemory,
  step: string,
  detail: Readonly<Record<string, JSONValue>> = {},
): void {
  if (memory.startedAt === undefined || memory.timed.has(step)) return;
  memory.timed.add(step);
  context.deps.log.event({
    event: 'start-timing',
    detail: { step, ms: context.deps.clock.now() - memory.startedAt, ...detail },
  });
}
