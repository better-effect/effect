import { MINUTE_MS } from '@better-effect/zf-model';
import type { HoldScope } from '@better-effect/zf-model';
import type { LoopContext, LoopMemory } from './loop-context.ts';
import { erroredSlots, providerWaiting } from './vendor-faults.ts';

export function vendorFaulty(
  context: LoopContext,
  memory: LoopMemory,
  scope: HoldScope,
  now: number,
): boolean {
  const facts = { state: context.cell.get(), watch: memory.watch, scope };
  const { vendorAgentErrorSlots } = context.plan.config.breakers;
  return (
    providerWaiting(facts) ||
    erroredNow(context, memory, scope, now).length >= vendorAgentErrorSlots
  );
}

export function erroredNow(
  context: LoopContext,
  memory: LoopMemory,
  scope: HoldScope,
  now: number,
): readonly string[] {
  return erroredSlots(
    { state: context.cell.get(), watch: memory.watch, scope },
    {
      now,
      windowMs: context.plan.config.breakers.vendorAgentErrorWindowMinutes * MINUTE_MS,
      goodAt: memory.vendorGoodAt.get(scope),
    },
  );
}
