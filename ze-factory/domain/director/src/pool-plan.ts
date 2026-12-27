import { DEFAULT_FINISH_POOL, DEFAULT_ROOM_POOL, poolSizeOf } from '@better-effect/zf-model';
import type { Answer, JobName, RoomPoolConfig, SeatLine, StartPlan } from '@better-effect/zf-model';
import { withSpareSlots } from '@better-effect/zf-sessions';

export interface PoolPlan {
  readonly answer: Answer;
  readonly seats: readonly SeatLine[] | undefined;
}

export function jobsOfPlan(plan: Pick<StartPlan, 'flags' | 'jobs'>): readonly JobName[] {
  return plan.jobs ?? plan.flags.jobs;
}

export function roomPoolOf(plan: Pick<StartPlan, 'answer' | 'config'>): RoomPoolConfig {
  const setting = plan.config.roomPool ?? DEFAULT_ROOM_POOL;
  return { ...setting, size: poolSizeOf(setting.size, plan.answer) };
}

export function poolPlanOf(plan: Pick<StartPlan, 'answer' | 'config' | 'flags'>): PoolPlan {
  const { holdSlot, poolSize: size } = plan.config.finish ?? DEFAULT_FINISH_POOL;
  const poolSize = poolSizeOf(size, plan.answer);
  const counted = plan.flags.once || plan.flags.maxItemsPerSlot !== undefined;
  if (holdSlot || counted || poolSize === 0) return { answer: plan.answer, seats: undefined };
  const { answer, lines } = withSpareSlots(plan.answer, poolSize);
  return { answer, seats: lines };
}
