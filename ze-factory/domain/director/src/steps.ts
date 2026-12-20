import type { Op } from '@better-effect/kernel';
import type { BaseStand } from '@better-effect/zf-worktrees/internal/base-stand.ts';
import type {
  BeatEnd,
  BeatHandle,
  Claimed,
  ClaimTick,
  RecoverAction,
} from '@better-effect/zf-claims/internal/claim-types.ts';
import type { FollowUp, ResultRequest } from '@better-effect/zf-model/internal/documents.ts';
import type {
  CheckFailed,
  GitError,
  CoreError,
  StateError,
  TrackerError,
} from '@better-effect/zf-model/internal/errors.ts';
import type { FinishRequest, FinishResult } from './finish-types.ts';
import type { Answered } from '@better-effect/zf-work-order/internal/input-requests.ts';
import type {
  DialogOutcome,
  SendInput,
  SendOutcome,
} from '@better-effect/zf-sessions/internal/launch-types.ts';
import type {
  DirectorState,
  EndReason,
  Hold,
  HoldBy,
  Outcome,
  StopKind,
} from '@better-effect/zf-model/internal/model.ts';
import type { Signals } from '@better-effect/zf-ports/internal/signals.ts';
import type { StopSignal as AbortFlag } from '@better-effect/zf-worktrees/internal/prepare.ts';
import type {
  ClearInput,
  ClearOutcome,
  EnsureInput,
  EnsureReport,
  SlotReport,
  StartResult,
} from '@better-effect/zf-sessions/internal/session-types.ts';
import type { EndLineInput, EndLineResult } from '@better-effect/zf-jobs/internal/sweep-lines.ts';
import type { TelemetryCell } from '@better-effect/zf-ports/internal/telemetry-types.ts';
import type { WatchMemory } from './watch.ts';
import type { WatchOutcome } from './watch-slot.ts';
import type { Prepared } from '@better-effect/zf-work-order/internal/work-order.ts';

export interface StopSignal {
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
export interface EndReport {
  readonly exit: 0 | 4;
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
  clearSession: (input: ClearInput) => Op<ClearOutcome, StateError>;
  postStartLine: (input: {
    readonly reports: readonly SlotReport[];
    readonly previous: DirectorState | undefined;
    readonly liftHold: boolean;
  }) => Op<number, TrackerError | StateError>;
  postEndLine: (input: EndLineInput) => Op<EndLineResult, StateError>;
  sendOrder: (input: SendInput) => Op<SendOutcome, StateError>;
  sendFollowUp: (input: SendInput & { readonly followUp: FollowUp }) => Op<SendOutcome, StateError>;
  answerDialog: (input: { readonly slot: string }) => Op<DialogOutcome, StateError>;
  recoverAll: (input: { readonly now: number }) => Op<readonly RecoverAction[], StateError>;
  claimForFreeSlots: (input: {
    readonly now: number;
    readonly exclude: readonly string[];
  }) => Op<ClaimTick, StateError>;
  startBeat: (input: {
    readonly claimed: Claimed;
    readonly onEnd: (end: BeatEnd) => void;
  }) => BeatHandle;
  readTeamStop: (input: { readonly now: number }) => Op<string | undefined>;
  stopKind: (input: StopKindInput) => StopSignal;
  capsReached: (input: {
    readonly state: DirectorState;
    readonly now: number;
    readonly fatal: string | undefined;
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
  endAll: (input: {
    readonly reason: EndReason;
    readonly ledger: readonly RunSummary[];
    readonly live: readonly LiveClaim[];
    readonly runs: RunControls;
  }) => Op<EndReport>;
  standOnBase: (input: { readonly startSha: string }) => Op<BaseStand, GitError>;
  prepareOrder: (input: PrepareInput) => Op<OrderOutcome, StateError>;
  answerRequests: (input: RequestsInput) => Op<Answered, StateError>;
  watchSlot: (input: WatchInput) => Op<WatchOutcome, StateError>;
  readTelemetry: (input: {
    readonly runs: readonly { readonly agentId: string; readonly runId: string }[];
  }) => Op<ReadonlyMap<string, TelemetryCell>>;
  finishRun: (input: FinishRequest) => Op<FinishResult, StateError>;
  tickJobs: (input: { readonly retiring: readonly string[] }) => Op<void, StateError>;
}
