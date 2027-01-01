import type { CloneCareConfig } from './clone-care-config.ts';
import type { IntakeConfig } from './intake-config.ts';
import type { JobsConfig } from './jobs-config.ts';
import type { StartChecksConfig } from './start-checks-config.ts';
import type { StartConfig } from './start-config.ts';
import type { GhBudgetConfig } from './gh-budget-config.ts';
import type { FlowConfig } from './flow-config.ts';
import type { ChangeFeedConfig } from './change-feed-config.ts';
import type { GaugesConfig, OtelConfig } from './otel-config.ts';
import type { StallConfig } from './stall-config.ts';
import type { PrLinesConfig } from './pr-lines-config.ts';
import type { GithubConfig } from './github-config.ts';
import { TEAM_STOP_READ_EVERY_MS, WORK_STATE_NAMES } from './constants.ts';
import { HOUR_MS, MINUTE_MS } from './time-units.ts';
import type { HoldCause, HoldPolicy, HoldScope } from './hold-record.ts';
import type { GateReuseConfig } from './gate-reuse-config.ts';
import type { CommitAllowEntry } from './commit-allow-config.ts';
import type { GeneratorConfig } from './generators.ts';
import type { LocalGatesConfig } from './local-gates.ts';
import type { Command, HarnessID, JobName, JSONValue, WorkState } from './model.ts';
import type { OrderSpeedConfig } from './order-speed-config.ts';
import type { ProfilesConfig } from './profiles-config.ts';
import type { SessionChecksConfig } from './session-check.ts';
import type { WarmStartConfig } from './warm-start-config.ts';
import type { DetachedJobsConfig } from './detached-jobs-config.ts';
import type { StageViewsConfig } from './stage-views-config.ts';
import type { ClaimWalkConfig } from './claim-walk-config.ts';
import type { CpuTargetConfig } from './cpu-target-config.ts';
import type { ClaimsConfig } from './claims-config.ts';
import type { FinishPoolConfig } from './finish-pool-config.ts';
import type { FaultsConfig } from './faults-config.ts';
import type { CleanupConfig } from './cleanup-config.ts';
import type { FinishTailConfig } from './finish-tail-config.ts';
import type { GateExecutorConfig } from './gate-executor-config.ts';
import type { EarlyGatesConfig } from './early-gates-config.ts';
import type { RequestExecutorConfig } from './request-executor-config.ts';
import type { CodeReviewConfig } from './code-review-config.ts';
import type { GateJudgeConfig } from './gate-judge-config.ts';
import type { GateLanesConfig } from './gate-lanes-config.ts';
import type { LintPartsConfig } from './lint-parts-config.ts';
import type { PrepareAheadConfig } from './prepare-ahead-config.ts';
import type { RoomPoolSetting } from './room-pool-config.ts';
import type { StateFileConfig } from './state-file-config.ts';
import type { ToolStartsConfig } from './tool-starts-config.ts';
import type { ReadyBufferConfig } from './ready-buffer-config.ts';

export interface ShortByCoresConfig {
  readonly loadPerCore: number;
  readonly minFreeMemoryPercent: number;
  readonly ownJobLanes?: number;
  readonly widthEverySeconds?: number;
}
export type UpkeepLane = 'short' | 'prepare';
export interface HeavyQueueConfig {
  readonly width: number;
  readonly shortWidth: number;
  readonly longGates: readonly string[];
  readonly slowWaitMinutes: number;
  readonly loadLimit: number;
  readonly staggerSeconds: number;
  readonly followWindowSeconds?: number;
  readonly prepareWidth?: number;
  readonly shortByCores?: ShortByCoresConfig;
  readonly machineLoadPerCore?: number;
  readonly cpuTarget?: CpuTargetConfig;
  readonly backgroundAgeSeconds?: number;
  readonly sharedLook?: boolean;
  readonly upkeepLane?: UpkeepLane;
  readonly prepareStepsApart?: boolean;
  readonly keepPlacesMinutes?: number;
}
export const DEFAULT_HEAVY_QUEUE: HeavyQueueConfig = Object.freeze({
  width: 1,
  shortWidth: 1,
  longGates: Object.freeze(['preflight']),
  slowWaitMinutes: 10,
  loadLimit: 0,
  staggerSeconds: 0,
});
export const DEFAULT_HEAL_MAIN_CLONE = false;
export const DEFAULT_SANDBOX_WORK_ORDERS = false;
export interface PermissionPromptsConfig {
  readonly graceSeconds: number;
}
export const DEFAULT_PERMISSION_PROMPTS: PermissionPromptsConfig = Object.freeze({
  graceSeconds: 0,
});
export const DECIDE_MODEL_PATTERN: Readonly<RegExp> = Object.freeze(/^[A-Za-z0-9._:-]{1,100}$/u);
export const DEFAULT_QUESTIONS_TO_QUORUM = false;
export const DEFAULT_UNSTAFFED_MINUTES = 0;
export const DECIDE_QUORUM_NAMES = Object.freeze(['vendors', 'top-models'] as const);
export type DecideQuorumName = (typeof DECIDE_QUORUM_NAMES)[number];
export const DEFAULT_DECIDE_QUORUM: DecideQuorumName = 'vendors';
export interface DecideConfig {
  readonly excludedModels: readonly string[];
  readonly questionsToQuorum: boolean;
  readonly unstaffedMinutes?: number;
  readonly quorum?: DecideQuorumName;
  readonly checkAsker?: boolean;
  readonly checkQuestions?: boolean;
  readonly numberQuestions?: boolean;
}
export const DEFAULT_DECIDE: DecideConfig = Object.freeze({
  excludedModels: Object.freeze([]),
  questionsToQuorum: DEFAULT_QUESTIONS_TO_QUORUM,
});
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
export const DEFAULT_ROOM_PREPARE_STAGES: readonly WorkState[] = WORK_STATE_NAMES;
export const DEFAULT_FROZEN_PATHS: readonly string[] = Object.freeze([
  '(^|/)(fixtures|fixture|__snapshots__)/',
  '(^|/)test/',
  '\\.spec\\.ts$',
  '\\.feature\\.md$',
]);
export interface BreakerConfig {
  readonly environmentFailures: {
    readonly count: number;
    readonly windowMinutes: number;
    readonly scaleWithWorkers?: boolean;
  };
  readonly gateFaultsInRow: number;
  readonly coreDownSeconds: number;
  readonly holdBaseSeconds: number;
  readonly holdMaxMinutes: number;
  readonly vendorBaseMinutes: number;
  readonly vendorMaxMinutes: number;
  readonly vendorAgentErrorSlots: number;
  readonly vendorAgentErrorWindowMinutes: number;
  readonly slotParkBaseMinutes: number;
  readonly slotParkMaxHours: number;
  readonly jobParkBaseMinutes: number;
  readonly holdEscalateHours: number;
  readonly probeQuietMinutes: number;
}
export interface RetentionConfig {
  readonly runFolderDays: number;
  readonly failedRunFolderDays: number;
  readonly scratchKeepDays: number;
  readonly eventsRotateMb: number;
  readonly eventsKeep: number;
}
export interface DiskConfig {
  readonly minFreeGb: number;
}
export interface GitTimes {
  readonly callSeconds: number;
  readonly fetchSeconds: number;
  readonly pushMinutes: number;
  readonly direct?: boolean;
}
export interface GitExtras {
  readonly times?: GitTimes;
  readonly defaultBranch?: string;
}
export interface GateTimes {
  readonly limitMinutes: number;
  readonly hangMinutes: number;
}
export interface SessionTimes {
  readonly notReadySeconds: number;
  readonly startSeconds: number;
  readonly startTries: number;
  readonly endRounds: number;
  readonly submitTries: number;
  readonly submitWaitSeconds: number;
}
export interface TrackerTimes {
  readonly callSeconds: number;
  readonly rereadLeftBlockers?: boolean;
}
export type SelfUpdateStop = 'resume' | 'drain';
export interface BaseFollowConfig {
  readonly follow: boolean;
  readonly maxLagHours: number;
  readonly installOnMove: boolean;
  readonly selfUpdateStop: SelfUpdateStop;
  readonly selfUpdateWaitMinutes: number;
  readonly selfUpdateDrainMinutes?: number;
  readonly selfUpdateQuietMinutes?: number;
  readonly selfUpdateMaxWaitMinutes?: number;
  readonly hotReloadConfig?: boolean;
  readonly hotReload?: boolean;
  readonly hotReloadTeam?: boolean;
  readonly hotReloadWaitMinutes?: number;
}
export const DEFAULT_HOT_RELOAD_WAIT_MINUTES = 10;
export const DEFAULT_MAX_WAIT_MINUTES = 60;
export interface RunnerTuning {
  readonly breakers: BreakerConfig;
  readonly retention: RetentionConfig;
  readonly disk: DiskConfig;
  readonly git: GitTimes;
  readonly gates: Readonly<Record<string, GateTimes>>;
  readonly sessions: SessionTimes;
  readonly tracker: TrackerTimes;
  readonly measureMinutes: number;
  readonly base: BaseFollowConfig;
}
export interface RedCaseJudgeConfig {
  readonly sharedIds: readonly string[];
}

export const DEFAULT_GATE_TIMES: GateTimes = Object.freeze({ limitMinutes: 120, hangMinutes: 5 });
export const DEFAULT_TUNING: RunnerTuning = Object.freeze({
  breakers: Object.freeze({
    environmentFailures: Object.freeze({ count: 6, windowMinutes: 30, scaleWithWorkers: false }),
    gateFaultsInRow: 2,
    coreDownSeconds: 120,
    holdBaseSeconds: 60,
    holdMaxMinutes: 30,
    vendorBaseMinutes: 15,
    vendorMaxMinutes: 120,
    vendorAgentErrorSlots: 3,
    vendorAgentErrorWindowMinutes: 10,
    slotParkBaseMinutes: 15,
    slotParkMaxHours: 4,
    jobParkBaseMinutes: 60,
    holdEscalateHours: 4,
    probeQuietMinutes: 30,
  }),
  retention: Object.freeze({
    runFolderDays: 14,
    failedRunFolderDays: 30,
    scratchKeepDays: 7,
    eventsRotateMb: 50,
    eventsKeep: 5,
  }),
  disk: Object.freeze({ minFreeGb: 20 }),
  git: Object.freeze({ callSeconds: 60, fetchSeconds: 120, pushMinutes: 30 }),
  gates: Object.freeze({}),
  sessions: Object.freeze({
    notReadySeconds: 300,
    startSeconds: 120,
    startTries: 2,
    endRounds: 2,
    submitTries: 2,
    submitWaitSeconds: 10,
  }),
  tracker: Object.freeze({ callSeconds: 60 }),
  measureMinutes: 10,
  base: Object.freeze({
    follow: true,
    maxLagHours: 12,
    installOnMove: true,
    selfUpdateStop: 'resume',
    selfUpdateWaitMinutes: 10,
  }),
});

export function gateTimesOf(tuning: RunnerTuning, gate: string): GateTimes {
  return Object.hasOwn(tuning.gates, gate)
    ? (tuning.gates[gate] ?? DEFAULT_GATE_TIMES)
    : DEFAULT_GATE_TIMES;
}

export function holdPolicyOf(
  breakers: BreakerConfig,
  scope: HoldScope,
  cause: HoldCause,
): HoldPolicy {
  if (scope === 'runner' && cause === 'team-stop') {
    return { baseMs: TEAM_STOP_READ_EVERY_MS, maxMs: TEAM_STOP_READ_EVERY_MS };
  }
  if (scope === 'runner') {
    return { baseMs: breakers.holdBaseSeconds * 1000, maxMs: breakers.holdMaxMinutes * MINUTE_MS };
  }
  if (scope.startsWith('vendor:')) {
    return {
      baseMs: breakers.vendorBaseMinutes * MINUTE_MS,
      maxMs: breakers.vendorMaxMinutes * MINUTE_MS,
    };
  }
  const base = cause === 'job-passes' ? breakers.jobParkBaseMinutes : breakers.slotParkBaseMinutes;
  return { baseMs: base * MINUTE_MS, maxMs: breakers.slotParkMaxHours * HOUR_MS };
}

export interface DirectorConfig extends RunnerTuning {
  readonly modelsFile: string;
  readonly labelsFile?: string;
  readonly repositoryFile: string;
  readonly workOrderTask: string;
  readonly telemetryCheck: Command;
  readonly telemetrySetup: Command;
  readonly telemetryDoc: string;
  readonly processFolder: string;
  readonly processEntry: string;
  readonly jobsFolder?: string;
  readonly worktreesFolder: string;
  readonly scratchFolder: string;
  readonly earlierScratchFolders: readonly string[];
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
  readonly jobRights?: Readonly<Record<JobName, readonly string[]>>;
  readonly jobOptions?: Readonly<Record<JobName, JSONValue>>;
  readonly selfPaths: readonly string[];
  readonly harnesses?: readonly HarnessID[];
  readonly heavyQueue: HeavyQueueConfig;
  readonly healMainClone: boolean;
  readonly sandboxWorkOrders: boolean;
  readonly permissionPrompts: PermissionPromptsConfig;
  readonly warmStart: WarmStartConfig;
  readonly profiles?: ProfilesConfig;
  readonly decide: DecideConfig;
  readonly claimWalk?: ClaimWalkConfig;
  readonly stageViews?: StageViewsConfig;
  readonly claims?: ClaimsConfig;
  readonly finishTail?: FinishTailConfig;
  readonly wipPush?: boolean;
  readonly finish?: FinishPoolConfig;
  readonly faults?: FaultsConfig;
  readonly cleanup?: CleanupConfig;
  readonly detachedJobs?: DetachedJobsConfig;
  readonly intake?: IntakeConfig;
  readonly jobs?: JobsConfig;
  readonly cloneCare?: CloneCareConfig;
  readonly startChecks?: StartChecksConfig;
  readonly start?: StartConfig;
  readonly ghBudget?: GhBudgetConfig;
  readonly github?: GithubConfig;
  readonly prepareAhead?: PrepareAheadConfig;
  readonly roomPool?: RoomPoolSetting;
  readonly leanPnpm?: boolean;
  readonly dropEmptyHooks?: boolean;
  readonly skipMatchedInstall?: boolean;
  readonly readyBuffer?: ReadyBufferConfig;
  readonly orderSpeed?: OrderSpeedConfig;
  readonly flow?: FlowConfig;
  readonly changeFeed?: ChangeFeedConfig;
  readonly otel?: OtelConfig;
  readonly gauges?: GaugesConfig;
  readonly stateFile?: StateFileConfig;
  readonly stall?: StallConfig;
  readonly prLines?: PrLinesConfig;
  readonly sessionChecks?: SessionChecksConfig;
  readonly trustedLogins: readonly string[];
  readonly preflight: Command;
  readonly planBase: Command;
  readonly closedFolders?: string;
  readonly publicEntries?: string;
  readonly roomPrepareStages: readonly WorkState[];
  readonly frozenPaths: readonly string[];
  readonly localGates?: LocalGatesConfig;
  readonly gateExecutor?: GateExecutorConfig;
  readonly toolStarts?: ToolStartsConfig;
  readonly requestExecutor?: RequestExecutorConfig;
  readonly generators?: readonly GeneratorConfig[];
  readonly gateReuse?: GateReuseConfig;
  readonly gateJudge?: GateJudgeConfig;
  readonly codeReview?: CodeReviewConfig;
  readonly redCaseJudge?: RedCaseJudgeConfig;
  readonly gateLanes?: GateLanesConfig;
  readonly earlyGates?: EarlyGatesConfig;
  readonly lintParts?: LintPartsConfig;
  readonly commitAllow?: readonly CommitAllowEntry[];
}

export function gitExtrasOf(
  config: { readonly git: GitTimes },
  defaultBranch: string | undefined,
): GitExtras {
  return {
    times: config.git,
    ...(defaultBranch === undefined || defaultBranch === '' ? {} : { defaultBranch }),
  };
}
