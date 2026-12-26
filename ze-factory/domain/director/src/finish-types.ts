import type { Op } from '@better-effect/kernel';
import type {
  BreakerConfig,
  FaultsConfig,
  FollowUp,
  GateTimes,
  OffPath,
  OrderInput,
  RoundGate,
  ResultEffect,
  ResultFile,
  ResultRequest,
  Usage,
  WorkOrder,
  StateError,
  TrackerError,
  DeniedVariables,
  Command,
  FailureClass,
  OpMeter,
  RUNNER_FAULT_CLASS,
  Outcome,
  ReleaseReason,
  SerialLock,
  RunRecord,
  HarnessID,
  GateLanesConfig,
  LintPartsConfig,
  GateReuseConfig,
  CommitAllowEntry,
  GeneratorConfig,
  LocalGatesConfig,
  StopKind,
} from '@better-effect/zf-model';
import type { EffectDeps } from '@better-effect/zf-effects';
import type { EarlyPasses, EarlyRun, GateCommands, GatePassStore } from '@better-effect/zf-gates';
import type { HeavyQueue } from '@better-effect/zf-heavy-queue';
import type { Exec, GateExecutor, HeavyJobs } from '@better-effect/zf-ports';
import type { SessionHost } from '@better-effect/zf-session-host-contract';
import type { EndOutcome } from '@better-effect/zf-sessions';
import type { BeatHandle, Claimed, ContinueResult } from '@better-effect/zf-claims';
import type { PlanTree, ProofVerdict, QuestionNumbers } from '@better-effect/zf-work-order';
import type { GeneratorMemory } from './generate-memory.ts';
import type { RunSummary } from './steps.ts';
import type { HostWatch } from './steady-git.ts';

export interface UsageInput {
  readonly agentId: string;
  readonly harness: HarnessID;
  readonly model: string;
  readonly run: RunRecord;
  readonly endedAt: number;
}
export type Stopping = StopKind;
export interface MadeResult {
  readonly outcome: 'completed' | 'handed-off' | 'blocked';
  readonly releaseReason: ReleaseReason;
  readonly effects: readonly ResultEffect[];
  readonly routeLine: string;
  readonly read: readonly string[];
}
export interface FinishRequest {
  readonly slot: string;
  readonly from: 'result' | 'made' | 'release';
  readonly outcome?: 'failed' | 'ownership-lost' | 'stopped';
  readonly cause?: string;
  readonly reason?: string;
  readonly made?: MadeResult;
  readonly keepWorktree?: boolean;
  readonly stopping: Stopping;
  readonly traceExtra?: readonly string[];
}
export type FinishResult =
  | {
      readonly kind: 'finished';
      readonly summary: RunSummary;
      readonly runDir: string;
      readonly fatal: FailureClass | typeof RUNNER_FAULT_CLASS | undefined;
    }
  | { readonly kind: 'follow-up'; readonly followUp: FollowUp }
  | {
      readonly kind: 'needs-input';
      readonly requests: readonly ResultRequest[];
      readonly pickPosted: boolean;
    }
  | { readonly kind: 'continued'; readonly claimed: Claimed; readonly summary: RunSummary }
  | { readonly kind: 'wait'; readonly why: string; readonly until?: number }
  | { readonly kind: 'busy' }
  | { readonly kind: 'no-run' };
export interface EarlyTreeAsk {
  readonly slot: string;
  readonly runId: string;
  readonly issue: number;
  readonly sha: string;
  readonly from: string;
  readonly runDir: string;
}
export interface EarlyTrees {
  readonly skip: readonly string[];
  readonly make: (ask: EarlyTreeAsk) => Op<string | undefined>;
  readonly drop: (ask: Pick<EarlyTreeAsk, 'slot' | 'sha'>) => Op<void>;
}
export interface EarlyGates {
  readonly start: (run: EarlyRun, drop: Op<void>) => void;
  readonly passes: () => EarlyPasses | undefined;
}
export interface GateRuntime {
  readonly queue: HeavyQueue;
  readonly passes: GatePassStore;
  readonly reuse?: GateReuseConfig;
  readonly lanes?: GateLanesConfig;
  readonly lintParts?: LintPartsConfig;
  readonly generated?: GeneratorMemory;
  readonly runner: () => Op<string | undefined>;
  readonly jobs?: HeavyJobs;
  readonly remoteWaitsMs?: readonly number[];
  readonly executor?: GateExecutor;
  readonly earlyTrees?: EarlyTrees;
}
export type SessionEnd =
  | { readonly kind: 'free' }
  | { readonly kind: 'held'; readonly why: string };
export interface EarlyEnd {
  readonly start: () => void;
  readonly ended: () => Promise<SessionEnd | undefined>;
}
export interface FinishDeps extends Omit<
  EffectDeps,
  'release' | 'beatNow' | 'scratchBases' | 'meter'
> {
  readonly meterOf?: (slot: string) => OpMeter | undefined;
  readonly early?: EarlyEnd;
  readonly earlyGates?: EarlyGates;
  readonly gitLock?: SerialLock;
  readonly exec: Exec;
  readonly denied: DeniedVariables;
  readonly core: Pick<SessionHost, 'label'>;
  readonly beatOf: (slot: string) => BeatHandle | undefined;
  readonly followUp: (input: {
    readonly slot: string;
    readonly kind: 'gate' | 'refused' | 'verified';
    readonly lines: readonly string[];
    readonly files: readonly OrderInput[];
    readonly effectsDone: number;
    readonly gate?: RoundGate;
  }) => Op<FollowUp, StateError>;
  readonly usageOf: (input: UsageInput) => Op<Usage>;
  readonly localGates?: LocalGatesConfig;
  readonly generators?: readonly GeneratorConfig[];
  readonly commitAllow?: readonly CommitAllowEntry[];
  readonly later: (key: string, work: Op<void, StateError>) => void;
  readonly detachTail?: boolean;
  readonly pool?: { readonly entered: () => void };
  readonly lateScratches?: boolean;
  readonly carryFacts?: boolean;
  readonly faults?: FaultsConfig;
  readonly hostWatch?: HostWatch;
  readonly usageUnknown: Set<string>;
  readonly unmarkedEnds: Set<string>;
  readonly stopping: () => boolean;
  readonly pricesChecked: string;
  readonly continuePaused: (slot: string) => Op<ContinueResult, StateError>;
  readonly endSession: (slot: string, transcript: string) => Op<EndOutcome, StateError>;
  readonly readText: (file: string) => Op<string | undefined, StateError>;
  readonly exists: (file: string) => Op<boolean>;
  readonly mergedTree?: (input: {
    readonly slot: string;
    readonly path: string;
    readonly head: string;
  }) => Op<string | undefined, StateError>;
  readonly proofGates: (slot: string) => Op<ProofVerdict, StateError>;
  readonly planTree: (slot: string, sha: string) => Op<PlanTree, StateError>;
  readonly gating: GateRuntime;
  readonly running: Set<string>;
  readonly releaseBy: Map<string, string>;
  readonly mainClone: string;
  readonly questionsToQuorum?: boolean;
  readonly checkQuestions?: boolean;
  readonly questionNumbers?: QuestionNumbers;
  readonly worktreesFolder: string;
  readonly privateDirOf?: (runID: string) => string;
  readonly cooldownMs: number;
  readonly failureWindowMs: number;
  readonly pausedRounds: number;
  readonly rounds: WorkOrder['limits'];
  readonly stopped: (slot: string) => boolean;
  readonly capCut: () => boolean;
  readonly stopCause?: () => string;
  readonly commands: GateCommands;
  readonly selfCheckCommand: Command;
  readonly processFolder: string;
  readonly token: () => Op<string, TrackerError>;
  readonly times: (gate: string) => GateTimes;
  readonly breakers: BreakerConfig;
  readonly windows: {
    readonly runnerWindowMs: number;
    readonly environmentWindowMs: number;
    readonly environmentByCause?: boolean;
  };
}
export interface Ending {
  readonly outcome: Outcome;
  readonly releaseReason: ReleaseReason | undefined;
  readonly cause: string | undefined;
  readonly routeLine: string | undefined;
  readonly made: boolean;
  readonly noWrite: boolean;
  readonly kept: boolean;
  readonly moved: boolean;
  readonly toPlan: boolean;
  readonly modelCause: boolean;
  readonly retry: string | undefined;
  readonly stop: string | undefined;
  readonly reason: string | undefined;
  readonly extra: readonly string[];
  readonly keepWorktree: boolean;
  readonly read: readonly string[];
  readonly offPath: readonly OffPath[];
  readonly summary: string | undefined;
}
export interface Work {
  readonly d: FinishDeps;
  readonly r: FinishRequest;
  readonly order: WorkOrder | undefined;
}
export interface CloseInput {
  readonly d: FinishDeps;
  readonly r: FinishRequest;
  readonly slot: string;
  readonly ending: Ending;
  readonly result?: ResultFile;
}
