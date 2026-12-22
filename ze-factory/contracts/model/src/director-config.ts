import type { Command, HarnessID, JobName } from './model.ts';

export interface HeavyQueueConfig {
  readonly width: number;
  readonly shortWidth: number;
  readonly longGates: readonly string[];
  readonly slowWaitMinutes: number;
}
export const DEFAULT_HEAVY_QUEUE: HeavyQueueConfig = Object.freeze({
  width: 1,
  shortWidth: 1,
  longGates: Object.freeze(['preflight']),
  slowWaitMinutes: 10,
});
export const HEAVY_WIDTH_MAX = 8;
export const DEFAULT_HEAL_MAIN_CLONE = false;
export const DEFAULT_SANDBOX_WORK_ORDERS = false;
export const DEFAULT_TRUSTED_LOGINS: readonly string[] = Object.freeze([]);
export const DEFAULT_PREFLIGHT: Command = Object.freeze(['pnpm', 'preflight']);
export const DEFAULT_PLAN_BASE: Command = Object.freeze([
  'node',
  '--conditions=@better-effect/source',
  '{mainClone}/packages/tools/plan-base-check/src/main.ts',
  '--guide',
  '{mainClone}/ai-sdlc/common-knowledge/planning/plan-sections.md',
  '--cwd',
  '{mainClone}',
  '--file',
]);
export const DEFAULT_FROZEN_PATHS: readonly string[] = Object.freeze([
  '(^|/)(fixtures|fixture|__snapshots__)/',
  '(^|/)test/',
  '\\.spec\\.ts$',
  '\\.feature\\.md$',
]);
export interface DirectorConfig {
  readonly modelsFile: string;
  readonly repositoryFile: string;
  readonly workOrderTask: string;
  readonly telemetryCheck: Command;
  readonly telemetrySetup: Command;
  readonly telemetryDoc: string;
  readonly processFolder: string;
  readonly processEntry: string;
  readonly worktreesFolder: string;
  readonly scratchFolder: string;
  readonly nxCacheFolder: string;
  readonly builtFiles: readonly string[];
  readonly limitsFile: string;
  readonly markersFile: string;
  readonly transitionFiles: readonly string[];
  readonly routeFiles: readonly string[];
  readonly inputsBeforeExecutionFile: string;
  readonly roundNumberFile: string;
  readonly otelReport: Command;
  readonly workerReport: Command;
  readonly redScope: Command;
  readonly cleanRoom: Command;
  readonly attemptsFolder: string;
  readonly questionQueue: number;
  readonly jobTasks: Readonly<Record<JobName, string>>;
  readonly selfPaths: readonly string[];
  readonly harnesses?: readonly HarnessID[];
  readonly heavyQueue: HeavyQueueConfig;
  readonly healMainClone: boolean;
  readonly sandboxWorkOrders: boolean;
  readonly trustedLogins: readonly string[];
  readonly preflight: Command;
  readonly planBase: Command;
  readonly frozenPaths: readonly string[];
}
