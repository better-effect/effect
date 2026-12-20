import { panic } from '@better-effect/kernel';
import type { Clock, Op, Task } from '@better-effect/kernel';
import { createCandidateMemory } from '@better-effect/zf-claims/internal/candidate-ports.ts';
import type {
  BoardSource,
  CandidateMemory,
} from '@better-effect/zf-claims/internal/candidate-ports.ts';
import { WiringFault } from '@better-effect/zf-model/internal/errors.ts';
import type { StateError, TrackerError } from '@better-effect/zf-model/internal/errors.ts';
import type { AttemptLedger } from '@better-effect/zf-ports/internal/attempts-port.ts';
import type { BaseStand } from '@better-effect/zf-worktrees/internal/base-stand.ts';
import type { GitError } from '@better-effect/zf-model/internal/errors.ts';
import type { Result } from '@better-effect/kernel';
import type { BeatEnd, BeatHandle } from '@better-effect/zf-claims/internal/claim-types.ts';
import type { RunSummary, StopSignal, Steps } from './steps.ts';
import type {
  Command,
  DirectorState,
  Environment,
  ExitCode,
  EndReason,
  HarnessID,
  HostInfo,
  Knowledge,
  Limits,
  StartPlan,
} from '@better-effect/zf-model/internal/model.ts';
import type { DirectorFiles } from '@better-effect/zf-ports/internal/files.ts';
import type { Exec } from '@better-effect/zf-ports/internal/exec.ts';
import type { GitPort } from '@better-effect/zf-ports/internal/git.ts';
import type { CorePort } from '@better-effect/zf-session-host-contract/internal/session-host.ts';
import type { Log } from '@better-effect/zf-ports/internal/log.ts';
import type { SignalPort } from '@better-effect/zf-ports/internal/signals.ts';
import type { TrackerPort } from '@better-effect/zf-ports/internal/tracker.ts';
import type { HarnessPlugin } from '@better-effect/zf-harness-contract/internal/contract.ts';
import type { StateCell } from '@better-effect/zf-state/internal/state-cell.ts';
import type {
  TelemetryCache,
  TelemetryLayout,
  TelemetryReader,
} from '@better-effect/zf-ports/internal/telemetry-types.ts';
import type { WatchMemory } from './watch.ts';
import type { SerialLock } from '@better-effect/zf-model/internal/serial-lock.ts';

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
  readonly core: CorePort;
  readonly tracker: TrackerPort;
  readonly git: GitPort;
  readonly cell: StateCell;
  readonly knowledge: Knowledge;
  readonly lock: SerialLock;
  readonly memory: LoopMemory;
  readonly commonDir: string;
}

export interface LoopDeps {
  readonly clock: Clock;
  readonly exec: Exec;
  readonly files: DirectorFiles;
  readonly signals: SignalPort;
  readonly log: Log;
  readonly host: HostInfo;
  readonly env: Environment;
  readonly harnesses: readonly HarnessPlugin[];
  readonly steps: (context: WiringContext) => Steps;
  readonly core: (command: Command) => CorePort;
  readonly tracker: (repository: string) => TrackerPort;
  readonly git: (mainClone: string) => GitPort;
  readonly tools: ToolEntries;
  readonly cell?: StateCell;
  readonly board?: (repository: string) => BoardSource;
  readonly attempts: AttemptLedgerOf;
  readonly telemetry: TelemetryReaderOf;
  readonly token?: () => Op<string, TrackerError>;
  readonly ghCalls?: () => number;
}

export interface DirectorEnd {
  readonly exit: ExitCode;
  readonly reason: EndReason;
  readonly lines: readonly string[];
}

export interface PendingChange {
  readonly harness: HarnessID;
  readonly model: string;
  readonly vendor: string;
}

export type BaseRead = Result<BaseStand, GitError>;

export interface LoopMemory {
  tasks: Map<string, Task<void, never>>;
  start: (key: string, step: Op<void, StateError>) => void;
  spawn: <A>(work: Op<A>) => Task<A, never>;
  beats: Map<string, BeatHandle>;
  ended: Map<string, BeatEnd>;
  watch: Map<string, WatchMemory>;
  finishing: Set<string>;
  clearProof: Map<string, string>;
  clearTranscript: Map<string, string>;
  defects: Map<string, number>;
  defected: Map<string, string>;
  readonly candidates: CandidateMemory;
  ledger: RunSummary[];
  tick: number;
  signal: StopSignal;
  fatal: string | undefined;
  fault: string | undefined;
  lastTry: Map<string, number>;
  shown: Map<string, string>;
  pending: ReadonlyMap<string, PendingChange>;
  retiring: readonly string[];
  coreID: string | undefined;
  signalsAtStart: number;
  ghSeen: number;
  base: { readonly tick: number; readonly stand: Promise<BaseRead> } | undefined;
  dirtySaid: string;
  newerSaid: boolean;
  telemetry: TelemetryCache | undefined;
  telemetryTask: Task<void, never> | undefined;
  jobsTask: Task<void, never> | undefined;
  missedTicks: number;
  coreDownSince: number | undefined;
  silentSaid: boolean;
  releaseSaid: Set<string>;
}

export interface LoopContext {
  readonly deps: LoopDeps;
  readonly plan: StartPlan;
  readonly core: CorePort;
  readonly tracker: TrackerPort;
  readonly git: GitPort;
  readonly cell: StateCell;
  readonly knowledge: Knowledge;
  readonly steps: Steps;
}

export const NO_STOP: StopSignal = Object.freeze({
  kind: 'none',
  by: undefined,
  reason: undefined,
  why: '',
});

export function newMemory(): LoopMemory {
  return {
    tasks: new Map(),
    start: () => undefined,
    spawn: () =>
      panic(new WiringFault({ message: 'the loop spawns no task before its first tick' })),
    beats: new Map(),
    ended: new Map(),
    watch: new Map(),
    finishing: new Set(),
    clearProof: new Map(),
    clearTranscript: new Map(),
    defects: new Map(),
    defected: new Map(),
    candidates: createCandidateMemory(),
    ledger: [],
    tick: 0,
    signal: NO_STOP,
    fatal: undefined,
    fault: undefined,
    lastTry: new Map(),
    shown: new Map(),
    pending: new Map(),
    retiring: [],
    coreID: undefined,
    signalsAtStart: 0,
    ghSeen: 0,
    base: undefined,
    dirtySaid: '',
    newerSaid: false,
    telemetry: undefined,
    telemetryTask: undefined,
    jobsTask: undefined,
    missedTicks: 0,
    coreDownSince: undefined,
    silentSaid: false,
    releaseSaid: new Set(),
  };
}

export function stateOf(context: LoopContext): DirectorState {
  return context.cell.get();
}
