import type { FAILURE_CLASSES } from './constants.ts';
import type { CpuTimes } from './cpu-target-config.ts';

export type FailureClass = (typeof FAILURE_CLASSES)[number];
export type RetryBudget = Readonly<Record<FailureClass, number>>;

export interface HostInfo {
  readonly pid: number;
  readonly hostName: string;
  readonly userHome: string;
  readonly load?: () => number;
  readonly cores?: number;
  readonly freeMemory?: () => number;
  readonly cpuTimes?: () => CpuTimes;
}
export interface Limits {
  readonly lease: number;
  readonly beat: number;
  readonly silence: number;
  readonly hungTool: number;
  readonly hungModel: number;
  readonly silentRun: number;
  readonly activeRun: number;
  readonly breaker: number;
  readonly sweep?: number;
  readonly watch?: number;
  readonly heal: number;
  readonly polish: number;
  readonly triage: number;
  readonly itemCooldown: number;
  readonly itemFailureWindow: number;
  readonly itemFailureSkip?: boolean;
  readonly capDrain: number;
  readonly pickWait: number;
  readonly providerWait: number;
  readonly wipPlan: number | undefined;
  readonly wipCode: number | undefined;
  readonly retry: RetryBudget;
  readonly failedRuns: {
    readonly slotInRow: number;
    readonly runnerCount: number;
    readonly runnerWindowMs: number;
  };
  readonly failedPasses: number;
  readonly inputRounds: number;
  readonly gateRounds: number;
  readonly prepareStepMs: Readonly<Record<string, number>>;
  readonly prepareAttempts: number;
}
export interface TransitionRow {
  readonly key: string;
  readonly file: string;
  readonly from: readonly string[];
  readonly to: string;
  readonly event: string | undefined;
}
export interface Knowledge {
  readonly limits: Limits;
  readonly limitsText: string;
  readonly transitions: readonly TransitionRow[];
  readonly markerTexts: ReadonlyMap<string, string>;
  readonly missing: readonly string[];
}
