import type { JSONValue } from '@better-effect/zf-model';
import type { LoopContext, LoopMemory } from './loop-context.ts';

export const FIRST_CLAIM = 'first-claim';

export function noteStartTiming(
  context: Pick<LoopContext, 'deps'>,
  memory: LoopMemory,
  step: string,
  detail: Readonly<Record<string, JSONValue>> = {},
  from: number = memory.startedAt ?? 0,
): void {
  if (memory.startedAt === undefined || memory.timed.has(step)) return;
  memory.timed.add(step);
  context.deps.log.event({
    event: 'start-timing',
    detail: { step, ms: context.deps.clock.now() - memory.startedAt, from, ...detail },
  });
  if (step === FIRST_CLAIM) context.deps.tracing?.startEnded();
}
