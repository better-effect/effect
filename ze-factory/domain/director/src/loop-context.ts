import { panic } from '@better-effect/kernel';
import type { TrackerShare } from './tracker-share.ts';
import type { Clock, Op, Task } from '@better-effect/kernel';
import { createCandidateMemory } from '@better-effect/zf-claims';
import type { BoardSource, CandidateMemory, BeatEnd, BeatHandle } from '@better-effect/zf-claims';
import type { SlotState, StartLineFields } from '@better-effect/zf-process-rules';
import { WiringFault } from '@better-effect/zf-model';
import type {
  StateError,
  TrackerError,
  GitError,
  GitExtras,
  Command,
  DirectorState,
  Environment,
  ExitCode,
  EndReason,
  HarnessID,
  HoldScope,
  HostInfo,
  JobName,
  Knowledge,
  Limits,
  StartPlan,
  SerialLock,
  GhBudgetConfig,
  FollowUp,
  OpMeter,
} from '@better-effect/zf-model';
import type {
  AttemptLedger,
  CallTimes,
  DirectorFiles,
  Exec,
  GitPort,
  HeavyJobs,
  HeavyLanes,
  LaneGroup,
  Log,
  LoopProbe,
  SignalPort,
  TrackerPort,
  Tracing,
  TelemetryCache,
  TelemetryLayout,
  TelemetryReader,
  GhTally,
  WatchFile,
} from '@better-effect/zf-ports';
import type { HeavyQueue } from '@better-effect/zf-heavy-queue';
import type { BaseStand } from '@better-effect/zf-worktrees';
import type { Result } from '@better-effect/kernel';
import type { RunSummary, StopSignal, Steps } from './steps.ts';
import type { SessionHost } from '@better-effect/zf-session-host-contract';
import type { HarnessPlugin } from '@better-effect/zf-harness-contract';
import type { JobPlugin } from '@better-effect/zf-job-contract';
import type { StateCell } from '@better-effect/zf-state';
import type { WatchMemory } from './watch.ts';
import { newAheadMemory } from './ahead-state.ts';
import { newReadyMemory } from './ready-state.ts';
import type { ReadyMemory } from './ready-state.ts';
import { newWake } from './wake.ts';
import type { Wake } from './wake.ts';
import type { ResultWatch } from './loop-results.ts';
import { newGhNote } from './gh-note.ts';
import type { GhNoteMemory } from './gh-note.ts';
import { newReloadMemory } from './reload-types.ts';
import type { ReloadedRules, ReloadMemory, ReloadPort } from './reload-types.ts';
import type { AheadMemory } from './ahead-state.ts';
import type { OldTelemetry, UnreadTelemetry } from './daily-telemetry.ts';
import { newPoolMemory } from './pool-state.ts';
import type { PoolMemory } from './pool-state.ts';
import { newQuestionRows } from '@better-effect/zf-work-order';
import type { QuestionRows } from '@better-effect/zf-work-order';

export interface ToolEntries {
  readonly otel: string;
  readonly worker: string;
}

export interface TelemetryScope {
  readonly mainClone: string;
  readonly layout: TelemetryLayout;
  readonly limits: Limits;
}

export interface AttemptScope {
  readonly folder: string;
  readonly pid: number;
}

export type TelemetryReaderOf = (scope: TelemetryScope) => TelemetryReader;
export type AttemptLedgerOf = (scope: AttemptScope) => AttemptLedger;

export interface WiringContext {
  readonly plan: StartPlan;
  readonly deps: Omit<LoopDeps, 'steps'>;
  readonly core: SessionHost;
  readonly tracker: TrackerPort;
  readonly urgent?: TrackerPort;
  readonly git: GitPort;
  readonly cell: StateCell;
  readonly knowledge: Knowledge;
  readonly lock: SerialLock;
  readonly heavy: HeavyQueue;
  readonly memory: LoopMemory;
  readonly commonDir: string;
}

export interface LoopDeps {
  readonly clock: Clock;
  readonly exec: Exec;
  readonly files: DirectorFiles;
  readonly signals: SignalPort;
  readonly watchFile?: WatchFile;
  readonly log: Log;
  readonly host: HostInfo;
  readonly env: Environment;
  readonly harnesses: readonly HarnessPlugin[];
  readonly jobPlugins?: readonly JobPlugin[];
  readonly steps: (context: WiringContext) => Steps;
  readonly core: (command: Command) => SessionHost;
  readonly tracker: (
    repository: string,
    trustedLogins: readonly string[],
    budget?: GhBudgetConfig,
  ) => TrackerPort;
  readonly git: (mainClone: string, repository: string, extras?: GitExtras) => GitPort;
  readonly tools: ToolEntries;
  readonly cell?: StateCell;
  readonly board: (
    repository: string,
    trustedLogins: readonly string[],
    tracker?: Pick<TrackerPort, 'ghRead' | 'heldItems'>,
  ) => BoardSource;
  readonly attempts: AttemptLedgerOf;
  readonly lanes: (width: number, group: LaneGroup) => HeavyLanes;
  readonly jobs?: HeavyJobs;
  readonly telemetry: TelemetryReaderOf;
  readonly token: () => Op<string, TrackerError>;
  readonly programFound?: (program: string) => Op<boolean>;
  readonly ghCalls?: () => number;
  readonly ghTally?: () => GhTally;
  readonly dailyChecks?: () => Op<DailyReport>;
  readonly reload?: ReloadPort;
  readonly probe?: LoopProbe;
  readonly calls?: CallTimes;
  readonly children?: () => number;
  readonly tracing?: Tracing;
}

export interface DailyReport {
  readonly priceAgeDays: number | undefined;
  readonly harnessVersions: Readonly<Record<string, string>>;
  readonly telemetry: 'ok' | 'down' | 'unknown';
  readonly telemetryFiles?: OldTelemetry | UnreadTelemetry | undefined;
  readonly login: string | undefined;
}

export interface DirectorEnd {
  readonly exit: ExitCode;
  readonly reason: EndReason;
  readonly lines: readonly string[];
  readonly moveTo?: string;
}

export interface PendingChange {
  readonly harness: HarnessID;
  readonly model: string;
  readonly vendor: string;
}

export type BaseRead = Result<BaseStand, GitError>;

export interface StartBeatMemory {
  fields: StartLineFields | undefined;
  gone: boolean;
  runsAtStart: ReadonlyMap<string, number>;
  lines: ReadonlyMap<string, { readonly state: SlotState; readonly since: string }>;
  task: Task<void, never> | undefined;
}

export interface SelfUpdateMemory {
  dueAt: number | undefined;
  firstAt: number | undefined;
  lookedAt: string | undefined;
  refused: string | undefined;
  moveTo: string | undefined;
}

export interface ClaimFirstMemory {
  on: boolean;
  walked: boolean;
  left: (() => Op<void>) | undefined;
}

export interface TickNote {
  at: number | undefined;
  ms: number;
  lagMs: number;
}

export interface LoopMemory {
  readonly claimFirst: ClaimFirstMemory;
  readonly wake: Wake;
  readonly slotWakes: Set<string>;
  readonly resultWatches: Map<string, ResultWatch>;
  onResult: (slot: string) => void;
  afterTask: (key: string, hadRun: boolean) => void;
  freedInClaim: boolean;
  claimSoon: () => void;
  tasks: Map<string, Task<void, never>>;
  start: (key: string, step: Op<void, StateError>) => void;
  spawn: <A>(work: Op<A>) => Task<A, never>;
  readonly meters: Map<string, OpMeter>;
  beats: Map<string, BeatHandle>;
  ended: Map<string, BeatEnd>;
  watch: Map<string, WatchMemory>;
  readonly vendorGoodAt: Map<HoldScope, number>;
  readonly heldRuns: Set<string>;
  finishing: Set<string>;
  usageUnknown: Set<string>;
  unmarkedEnds: Set<string>;
  endTranscript: Map<string, string>;
  follows: Map<string, FollowUp>;
  begun: Map<string, { readonly followUp: FollowUp; readonly turn: number | undefined }>;
  defects: Map<string, number>;
  defected: Map<string, string>;
  readonly candidates: CandidateMemory;
  readonly ahead: AheadMemory;
  readonly pool: PoolMemory;
  readonly ready: ReadyMemory;
  readonly questionRows: QuestionRows;
  readonly startBeat: StartBeatMemory;
  ledger: RunSummary[];
  tick: number;
  readonly tickNote: TickNote;
  signal: StopSignal;
  capDrainSince: number | undefined;
  selfDrainSince: number | undefined;
  stopAskedAt?: number;
  fatal: string | undefined;
  fault: string | undefined;
  lastTry: Map<string, number>;
  shown: Map<string, string>;
  pending: ReadonlyMap<string, PendingChange>;
  retiring: readonly string[];
  coreID: string | undefined;
  signalsAtStart: number;
  signalsSeen: number;
  readonly gh: GhNoteMemory;
  base: { readonly tick: number; readonly stand: Promise<BaseRead> } | undefined;
  dirtySaid: string;
  cleanAtStart: boolean;
  previousStart: { readonly startId: string; readonly startCommentId: number | null } | undefined;
  healTick: number;
  healFailedFor: string;
  telemetry: TelemetryCache | undefined;
  telemetryTask: Task<void, never> | undefined;
  jobsTask: Task<void, never> | undefined;
  claimTask: Task<void, never> | undefined;
  missedTicks: number;
  coreDownSince: number | undefined;
  releaseSaid: Set<string>;
  releaseBy: Map<string, string>;
  finishRetry: Map<string, { readonly at: number; readonly wait: number }>;
  startCheckFailedAt: number | undefined;
  holdTask: Task<void, never> | undefined;
  housekeepingTask: Task<void, never> | undefined;
  housekeepingAt: number | undefined;
  dailyAt: number | undefined;
  ledgerCounts: Map<string, number>;
  clockAt: { readonly wall: number; readonly mono: number } | undefined;
  selfUpdateSaid: boolean;
  readonly selfUpdate: SelfUpdateMemory;
  readonly reload: ReloadMemory;
  baseCheckAt: number | undefined;
  laggingSince: number | undefined;
  startLinePending: boolean;
  newerSaidAt: number | undefined;
  healFailedAt: number | undefined;
  startedAt: number | undefined;
  walkAt: number | undefined;
  timed: Set<string>;
  housekeepingFailedSaid: boolean;
  tailRecoveryAt: number | undefined;
  recoveredAt: number | undefined;
  resuming: boolean;
  ending: boolean;
}

export interface LoopSwap extends Partial<Pick<ReloadedRules, 'config' | 'knowledge'>> {
  readonly answer?: StartPlan['answer'];
  readonly jobs?: readonly JobName[];
}

export interface LoopContext {
  readonly deps: LoopDeps;
  readonly plan: StartPlan;
  readonly core: SessionHost;
  readonly tracker: TrackerPort;
  readonly share?: TrackerShare;
  readonly git: GitPort;
  readonly cell: StateCell;
  readonly knowledge: Knowledge;
  readonly heavy?: HeavyQueue;
  readonly steps: Steps;
  readonly swap?: (next: LoopSwap) => void;
}

export const NO_STOP: StopSignal = Object.freeze({
  kind: 'none',
  by: undefined,
  reason: undefined,
  why: '',
});

export function newMemory(): LoopMemory {
  return {
    claimFirst: { on: false, walked: false, left: undefined },
    wake: newWake(),
    slotWakes: new Set(),
    resultWatches: new Map(),
    onResult: () => undefined,
    afterTask: () => undefined,
    freedInClaim: false,
    claimSoon: () => undefined,
    tasks: new Map(),
    start: () => undefined,
    spawn: () =>
      panic(new WiringFault({ message: 'the loop spawns no task before its first tick' })),
    meters: new Map(),
    beats: new Map(),
    ended: new Map(),
    watch: new Map(),
    vendorGoodAt: new Map(),
    heldRuns: new Set(),
    finishing: new Set(),
    usageUnknown: new Set(),
    unmarkedEnds: new Set(),
    endTranscript: new Map(),
    follows: new Map(),
    begun: new Map(),
    defects: new Map(),
    defected: new Map(),
    candidates: createCandidateMemory(),
    ahead: newAheadMemory(),
    pool: newPoolMemory(),
    ready: newReadyMemory(),
    questionRows: newQuestionRows(),
    startBeat: {
      fields: undefined,
      gone: false,
      runsAtStart: new Map(),
      lines: new Map(),
      task: undefined,
    },
    ledger: [],
    tick: 0,
    tickNote: { at: undefined, ms: 0, lagMs: 0 },
    signal: NO_STOP,
    capDrainSince: undefined,
    selfDrainSince: undefined,
    fatal: undefined,
    fault: undefined,
    lastTry: new Map(),
    shown: new Map(),
    pending: new Map(),
    retiring: [],
    coreID: undefined,
    signalsAtStart: 0,
    signalsSeen: 0,
    gh: newGhNote(),
    base: undefined,
    dirtySaid: '',
    cleanAtStart: false,
    previousStart: undefined,
    healTick: -1,
    healFailedFor: '',
    telemetry: undefined,
    telemetryTask: undefined,
    jobsTask: undefined,
    claimTask: undefined,
    missedTicks: 0,
    coreDownSince: undefined,
    releaseSaid: new Set(),
    releaseBy: new Map(),
    finishRetry: new Map(),
    startCheckFailedAt: undefined,
    holdTask: undefined,
    housekeepingTask: undefined,
    housekeepingAt: undefined,
    dailyAt: undefined,
    ledgerCounts: new Map(),
    clockAt: undefined,
    selfUpdateSaid: false,
    selfUpdate: {
      dueAt: undefined,
      firstAt: undefined,
      lookedAt: undefined,
      refused: undefined,
      moveTo: undefined,
    },
    reload: newReloadMemory(),
    baseCheckAt: undefined,
    laggingSince: undefined,
    startLinePending: false,
    newerSaidAt: undefined,
    healFailedAt: undefined,
    startedAt: undefined,
    walkAt: undefined,
    timed: new Set(),
    housekeepingFailedSaid: false,
    tailRecoveryAt: undefined,
    recoveredAt: undefined,
    resuming: false,
    ending: false,
  };
}

export function stateOf(context: LoopContext): DirectorState {
  return context.cell.get();
}
