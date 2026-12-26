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
  readonly rounds: { readonly inputRounds: number; readonly gateRounds: number };
  readonly prepare: {
    readonly stepMs: Readonly<Record<string, number>>;
    readonly attempts: number;
    readonly dropEmptyHooks?: boolean;
    readonly skipMatchedInstall?: boolean;
  };
}

const MINUTE_MS = 60_000;

export function reportMissingKeys(c: WiringContext): void {
  for (const key of c.knowledge.missing) {
    c.deps.log.event({ event: 'limit-missing', detail: { key } });
  }
}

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
    rounds: { inputRounds: limits.inputRounds, gateRounds: limits.gateRounds },
    prepare: {
      stepMs: limits.prepareStepMs,
      attempts: limits.prepareAttempts,
      ...(config.dropEmptyHooks === true ? { dropEmptyHooks: true } : {}),
      ...(config.skipMatchedInstall === true ? { skipMatchedInstall: true } : {}),
    },
  };
}
