import { gateTimesOf, holdPolicyOf, trackerWaitMs } from '@better-effect/zf-model';
import type { GateTimes, HoldPolicy, SessionTimes, TrackerError } from '@better-effect/zf-model';
import type { WiringContext } from './loop-context.ts';

export interface Tuning {
  readonly sessions: SessionTimes;
  readonly slotPark: HoldPolicy;
  readonly jobPark: HoldPolicy;
  readonly gate: (gate: string) => GateTimes;
  readonly waitOf: (failure: TrackerError, attempt: number) => number;
  readonly measureMs: number;
  readonly failedPasses: number;
}

const MINUTE_MS = 60_000;

export function tuningOf(c: WiringContext): Tuning {
  const { config } = c.plan;
  const { limits } = c.knowledge;
  return {
    sessions: config.sessions,
    slotPark: holdPolicyOf(config.breakers, 'slot:any', 'start-screen'),
    jobPark: holdPolicyOf(config.breakers, 'slot:any', 'job-passes'),
    gate: (gate) => gateTimesOf(config, gate),
    waitOf: (failure, attempt) => trackerWaitMs(failure, attempt, limits.breaker),
    measureMs: config.measureMinutes * MINUTE_MS,
    failedPasses: limits.failedPasses,
  };
}
