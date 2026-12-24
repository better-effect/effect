import type { PrepareContext } from '@better-effect/zf-work-order';
import type { WiringContext } from './loop-context.ts';
import { tuningOf } from './wiring-tuning.ts';

export type OrderTimes = Pick<PrepareContext, 'measureMs' | 'limits' | 'prepare' | 'snapshotRetry'>;

export function orderTimesOf(c: WiringContext): OrderTimes {
  const tuning = tuningOf(c);
  return {
    measureMs: tuning.measureMs,
    limits: tuning.rounds,
    prepare: tuning.prepare,
    snapshotRetry: { budgets: c.knowledge.limits.retry, wait: tuning.waitOf },
  };
}
