import { DEFAULT_FINISH_POOL } from '@better-effect/zf-model';
import type { Answer, JobName, SeatLine, StartPlan } from '@better-effect/zf-model';
import { withSpareSlots } from '@better-effect/zf-sessions';

export interface PoolPlan {
  readonly answer: Answer;
  readonly seats: readonly SeatLine[] | undefined;
}

export function jobsOfPlan(plan: Pick<StartPlan, 'flags' | 'jobs'>): readonly JobName[] {
  return plan.jobs ?? plan.flags.jobs;
}

export function poolPlanOf(plan: Pick<StartPlan, 'answer' | 'config' | 'flags'>): PoolPlan {
  const { holdSlot, poolSize } = plan.config.finish ?? DEFAULT_FINISH_POOL;
  const counted = plan.flags.once || plan.flags.maxItemsPerSlot !== undefined;
  if (holdSlot || counted || poolSize === 0) return { answer: plan.answer, seats: undefined };
  const { answer, lines } = withSpareSlots(plan.answer, poolSize);
  return { answer, seats: lines };
}
