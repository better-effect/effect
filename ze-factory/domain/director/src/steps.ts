import type { CodeCheck } from './self-update-check.ts';
import type { RulesRead } from './reload-types.ts';
import type { Op } from '@better-effect/kernel';
import type { BaseStand, HealOutcome, StopSignal as AbortFlag } from '@better-effect/zf-worktrees';
import type {
  BeatEnd,
  BeatHandle,
  Claimed,
  ClaimTick,
  RecoverAction,
} from '@better-effect/zf-claims';
import type {
  FollowUp,
  ResultRequest,
  CheckFailed,
  GitError,
  CoreError,
  StateError,
  TrackerError,
  DirectorState,
  EndReason,
  Hold,
  HoldBy,
  HoldRecord,
  Outcome,
  StopKind,
} from '@better-effect/zf-model';
import type { FinishRequest, FinishResult } from './finish-types.ts';
import type { Answered, Prepared } from '@better-effect/zf-work-order';
import type {
  DialogOutcome,
  FollowSend,
  SendInput,
  SendOutcome,
  EndInput,
  EndOutcome,
  EnsureInput,
  EnsureReport,
  SlotReport,
  StartResult,
} from '@better-effect/zf-sessions';
import type { Signals, TelemetryCell } from '@better-effect/zf-ports';
import type {
  EndLineInput,
  EndLineResult,
  FollowResult,
  StartBeatResult,
} from '@better-effect/zf-jobs';
import type { HousekeepingReport } from './housekeeping.ts';
import type { AheadReport } from './ahead-state.ts';
import type { PoolReport } from './pool-state.ts';
import type { ReadyReport } from './ready-state.ts';
import type { WatchMemory } from './watch.ts';
import type { WatchOutcome } from './watch-slot.ts';

export interface StopSignal {
  readonly cap?: NonNullable<EndLineInput['cap']>;
  readonly kind: StopKind;
  readonly by: HoldBy | undefined;
  readonly reason: EndReason | undefined;
  readonly why: string;
}
export interface StopKindInput {
  readonly signals: Signals;
  readonly stopFile: string | undefined;
  readonly teamStop: string | undefined;
  readonly onceDone: boolean;
  readonly previous: StopSignal;
}
export type ProbeResult =
  | { readonly kind: 'passed' }
  | { readonly kind: 'failed'; readonly evidence: string }
  | { readonly kind: 'later'; readonly notBefore: number };
export interface Abortable {
  readonly abort: (reason?: unknown) => void;
}
export interface RunControls {
  readonly abortOf: (slot: string) => Abortable | undefined;
  readonly beatOf: (slot: string) => BeatHandle | undefined;
}
export interface RunSummary {
  readonly slot: string;
  readonly issue: number;
  readonly state: string;
  readonly outcome: string;
  readonly minutes: number;
  readonly tokens: number | undefined;
}
export interface LiveClaim {
  readonly issue: number;
  readonly ref: string;
  readonly leaseUntil: string;
}
export interface StopNowReport {
  readonly exit: 130 | undefined;
  readonly live: readonly LiveClaim[];
}
export interface EndAllInput {
  readonly reason: EndReason;
  readonly ledger: readonly RunSummary[];
  readonly live: readonly LiveClaim[];
  readonly runs: RunControls;
  readonly usageUnknown: number;
  readonly counts?: ReadonlyMap<string, number>;
  readonly hurry?: boolean;
  readonly cap?: NonNullable<EndLineInput['cap']>;
}

export interface EndReport {
  readonly exit: 0 | 4 | 75 | 130;
  readonly endPosted: boolean;
  readonly lines: readonly string[];
}
export type OrderOutcome = Prepared;
export type FinishCause =
  | { readonly kind: 'turn-ended' | 'ownership-lost' | 'resume' }
  | { readonly kind: 'failed'; readonly cause: string; readonly outcome?: Outcome };
export interface FinishInput {
  readonly slot: string;
  readonly cause: FinishCause;
  readonly from: 'result' | 'release';
  readonly keepWorktree: boolean;
  readonly stopping: StopKind;
}
export interface FinishOutcome {
  readonly kind: 'freed' | 'retry-later';
  readonly summary: RunSummary | undefined;
}
export type { Answered, FinishRequest, FinishResult, WatchMemory, WatchOutcome };
export interface PrepareInput {
  readonly claimed: Claimed;
  readonly base: BaseStand;
  readonly signal: AbortFlag;
}
export interface WatchInput {
  readonly slot: string;
  readonly memory: WatchMemory | undefined;
  readonly telemetry: TelemetryCell;
  readonly now: number;
  readonly finishWaits?: boolean;
}
export interface RequestsInput {
  readonly slot: string;
  readonly requests: readonly ResultRequest[];
  readonly pickPosted: boolean;
}
export interface Steps {
  ensureSlots: (input: EnsureInput) => Op<EnsureReport, CheckFailed | CoreError | StateError>;
  retryStart: (input: {
    readonly slot: string;
    readonly coreId: string | undefined;
  }) => Op<StartResult, StateError>;
  endSession: (input: EndInput) => Op<EndOutcome, StateError>;
  postStartLine: (input: {
    readonly reports: readonly SlotReport[];
    readonly previous: DirectorState | undefined;
    readonly liftHold: boolean;
  }) => Op<number, TrackerError | StateError>;
  postEndLine: (input: EndLineInput) => Op<EndLineResult, StateError>;
  beatStartLine: (input: { readonly now: number }) => Op<StartBeatResult>;
  followSweepLog: (input: { readonly now: number }) => Op<FollowResult, StateError>;
  sendOrder: (input: SendInput) => Op<SendOutcome, StateError>;
  sendFollowUp: (
    input: SendInput & FollowSend & { readonly followUp: FollowUp },
  ) => Op<SendOutcome, StateError>;
  answerDialog: (input: { readonly slot: string }) => Op<DialogOutcome, StateError>;
  holdAll: () => Op<ReadonlySet<string>>;
  recoverAll: (input: {
    readonly now: number;
    readonly held?: ReadonlySet<string>;
  }) => Op<readonly RecoverAction[], StateError>;
  claimForFreeSlots: (input: {
    readonly now: number;
    readonly exclude: readonly string[];
    readonly keepGoing?: () => boolean;
    readonly onClaimed?: (claimed: Claimed) => void;
  }) => Op<ClaimTick, StateError>;
  startBeat: (input: {
    readonly claimed: Claimed;
    readonly onEnd: (end: BeatEnd) => void;
  }) => BeatHandle;
  readTeamStop: (input: {
    readonly now: number;
    readonly full?: boolean;
  }) => Op<string | undefined>;
  stopKind: (input: StopKindInput) => StopSignal;
  capsReached: (input: {
    readonly state: DirectorState;
    readonly now: number;
  }) => StopSignal | undefined;
  applyStop: (input: { readonly signal: StopSignal }) => Op<void, StateError>;
  checkBreakers: (input: { readonly now: number }) => Op<readonly string[], StateError>;
  mayLiftHold: (input: {
    readonly hold: Hold | null;
    readonly teamStop: string | undefined;
  }) => boolean;
  drain: (input: { readonly runs: RunControls }) => Op<'running' | 'empty', StateError>;
  stopNow: (input: {
    readonly runs: RunControls;
    readonly signalsAtStart: number;
  }) => Op<StopNowReport, StateError>;
  endAll: (input: EndAllInput) => Op<EndReport>;
  standOnBase: (input: { readonly startSha: string }) => Op<BaseStand, GitError>;
  healMainClone: (input: { readonly now: number }) => Op<HealOutcome>;
  prepareOrder: (input: PrepareInput) => Op<OrderOutcome, StateError>;
  answerRequests: (input: RequestsInput) => Op<Answered, StateError>;
  watchSlot: (input: WatchInput) => Op<WatchOutcome, StateError>;
  readTelemetry: (input: {
    readonly runs: readonly { readonly agentId: string; readonly runId: string }[];
  }) => Op<ReadonlyMap<string, TelemetryCell>>;
  finishRun: (input: FinishRequest) => Op<FinishResult, StateError>;
  tickJobs: (input: { readonly retiring: readonly string[] }) => Op<void, StateError>;
  selfUpdateDue: (input: { readonly now: number }) => Op<StopSignal | undefined>;
  checkNewCode: () => Op<CodeCheck>;
  readRules?: (input: {
    readonly sha: string;
    readonly paths: readonly string[];
  }) => Op<RulesRead, GitError>;
  moveClone?: (input: { readonly sha: string }) => Op<'moved' | 'dirty', GitError>;
  probeHold: (input: { readonly record: HoldRecord; readonly now: number }) => Op<ProbeResult>;
  postHoldEscalation: (input: { readonly record: HoldRecord; readonly now: number }) => Op<boolean>;
  housekeeping: (input: { readonly now: number }) => Op<HousekeepingReport, StateError>;
  prepareAhead?: (input: { readonly now: number }) => Op<AheadReport, StateError>;
  roomPool?: (input: { readonly now: number }) => Op<PoolReport, StateError>;
  readyBuffer?: (input: { readonly now: number }) => Op<ReadyReport, StateError>;
  recoverTails?: () => Op<number, StateError>;
  sessionChecks?: () => void;
  clearIfUsed: (input: {
    readonly slot: string;
    readonly next: EndInput['next'];
    readonly coreId: string | undefined;
  }) => Op<'cleared' | 'kept', StateError>;
  warmStart: (input: {
    readonly slot: string;
    readonly coreId: string | undefined;
  }) => Op<'started' | 'skipped' | 'failed', StateError>;
}
