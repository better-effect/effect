import type { Op } from '@better-effect/kernel';
import type { BaseStand } from './base-stand.ts';
import type { ItemSnapshot, Continuation, ResultEffect, ResultRequest } from './documents.ts';
import type { CheckFailed, GitError, HerdrError, StateError, TrackerError } from './errors.ts';
import type { FinishRequest, FinishResult } from './finish-types.ts';
import type { Answered } from './input-requests.ts';
import type { StopSignal as AbortFlag } from './prepare.ts';
import type { TelemetryCell } from './telemetry.ts';
import type { WatchMemory } from './watch.ts';
import type { WatchOutcome } from './watch-slot.ts';
import type { Prepared } from './work-order.ts';
import type {
  Answer,
  DirectorState,
  EndReason,
  FailureClass,
  HarnessKind,
  Hold,
  HoldBy,
  Independence,
  JobName,
  Outcome,
  ReleaseReason,
  RunOutcome,
  StopKind,
  TransitionRow,
  WorkState,
} from './model.ts';
import type { Signals } from './ports.ts';

export interface SlotReport {
  readonly slot: string;
  readonly harness: HarnessKind;
  readonly model: string;
  readonly start: 'ready' | 'reused' | 'needs-person' | 'not-started';
  readonly why: string | undefined;
}
export interface EnsureInput {
  readonly answer: Answer;
  readonly install: readonly HarnessKind[];
  readonly serverId: string | undefined;
  readonly jobs?: readonly JobName[];
}
export interface EnsureReport {
  readonly reports: readonly SlotReport[];
  readonly warnings: readonly string[];
  readonly pendingChange: ReadonlyMap<
    string,
    { readonly harness: HarnessKind; readonly model: string; readonly vendor: string }
  >;
  readonly retiring: readonly string[];
}
export type StartResult =
  | { readonly start: 'ready' }
  | { readonly start: 'needs-person' | 'not-started'; readonly why: string };
export interface ClearInput {
  readonly slot: string;
  readonly proofText: string | undefined;
  readonly next:
    | { readonly harness: HarnessKind; readonly model: string; readonly vendor: string }
    | undefined;
  readonly deadline: number | undefined;
  readonly serverId: string | undefined;
}
export type ClearOutcome =
  | 'skipped'
  | 'cleared'
  | 'restarted'
  | 'waiting'
  | 'needs-person'
  | 'deferred';
export interface EndLineInput {
  readonly reason: EndReason;
  readonly outcomes: ReadonlyMap<string, number>;
  readonly liveClaims: readonly number[] | 'unknown';
}
export type EndLineResult =
  | { readonly kind: 'posted'; readonly id: number }
  | { readonly kind: 'refused'; readonly line: string };
export type Ownership = 'own' | 'lost' | 'unknown';
export type LaunchCause =
  | 'session-not-ready'
  | 'session-lost'
  | 'prompt-not-accepted'
  | 'prompt-not-delivered'
  | 'blocked-dialog'
  | 'ownership-lost'
  | 'unsafe-line';
export type FollowUp =
  | {
      readonly kind: 'inputs' | 'gate';
      readonly runId: string;
      readonly round: number;
      readonly file: string;
    }
  | {
      readonly kind: 'nudge';
      readonly runId: string;
      readonly nudge: number;
      readonly resultFile: string;
    };
export type DialogOutcome =
  | { readonly kind: 'released' }
  | { readonly kind: 'answered'; readonly dialog: string }
  | { readonly kind: 'still-blocked' }
  | { readonly kind: 'waiting-person'; readonly since: number }
  | { readonly kind: 'failed'; readonly cause: 'blocked-dialog' };
export type SendOutcome =
  | { readonly kind: 'started'; readonly beat: true }
  | { readonly kind: 'waiting'; readonly why: string }
  | { readonly kind: 'blocked'; readonly dialog: DialogOutcome }
  | { readonly kind: 'failed'; readonly cause: LaunchCause };
export interface OrderOverride {
  readonly line: { readonly line: string; readonly proof: string };
  readonly file: string;
}
export interface SendInput {
  readonly slot: string;
  readonly ownership: Ownership;
  readonly serverId: string | undefined;
  readonly order?: OrderOverride;
}
export interface Claimed {
  readonly slot: string;
  readonly runId: string;
  readonly runDir: string;
  readonly issue: number;
  readonly state: WorkState;
  readonly pull: number | undefined;
  readonly claimRef: string;
  readonly claimCommentId: number;
  readonly snapshot: ItemSnapshot;
  readonly independence: Independence | null;
  readonly continues: Continuation | undefined;
}
export interface ClaimTick {
  readonly claimed: readonly Claimed[];
  readonly idle: readonly string[];
  readonly boardFailure: FailureClass | 'pick' | undefined;
  readonly fatal: 'credentials-lost' | 'permission-denied' | undefined;
}
export type BeatResult =
  | { readonly kind: 'beaten'; readonly leaseUntil: string }
  | { readonly kind: 'unknown'; readonly failures: number }
  | { readonly kind: 'lost'; readonly why: string }
  | { readonly kind: 'stopped' };
export interface BeatEnd {
  readonly kind: 'ownership-lost' | 'ownership-unknown';
  readonly why: string;
}
export interface BeatHandle {
  readonly beatNow: () => Op<BeatResult>;
  readonly ownership: () => 'verified' | 'unknown' | 'lost';
  readonly stop: () => void;
}
export type RecoverAction =
  | {
      readonly kind: 'continue';
      readonly slot: string;
      readonly phase: 'claimed' | 'ordered' | 'launched' | 'running';
    }
  | {
      readonly kind: 'finish';
      readonly slot: string;
      readonly outcome: Outcome | undefined;
      readonly cause: string;
    }
  | { readonly kind: 'drop' | 'wait'; readonly slot: string; readonly why: string }
  | { readonly kind: 'clear'; readonly slot: string };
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
export interface NoModelResult {
  readonly outcome: RunOutcome;
  readonly releaseReason: ReleaseReason;
  readonly effects: readonly ResultEffect[];
  readonly routeLine: string;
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
export interface TransitionsRead {
  readonly rows: readonly TransitionRow[];
  readonly problems: readonly string[];
}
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
  ensureSlots: (input: EnsureInput) => Op<EnsureReport, CheckFailed | HerdrError | StateError>;
  retryStart: (input: {
    readonly slot: string;
    readonly serverId: string | undefined;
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
