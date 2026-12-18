import type { Clock, Op, Task } from '@better-effect/kernel';
import type { StateError } from './errors.ts';
import type { BeatEnd, BeatHandle, RunSummary, StopSignal, Steps } from './steps.ts';
import type {
  Command,
  DirectorState,
  Environment,
  ExitCode,
  EndReason,
  HarnessKind,
  HostInfo,
  Knowledge,
  StartPlan,
} from './model.ts';
import type {
  DirectorFiles,
  Exec,
  GitPort,
  HarnessPort,
  HerdrPort,
  Log,
  SignalPort,
  TrackerPort,
} from './ports.ts';
import type { StateCell } from './state-cell.ts';

export interface LoopDeps {
  readonly clock: Clock;
  readonly exec: Exec;
  readonly files: DirectorFiles;
  readonly signals: SignalPort;
  readonly log: Log;
  readonly host: HostInfo;
  readonly env: Environment;
  readonly harnesses: readonly HarnessPort[];
  readonly steps: Steps;
  readonly herdr: (command: Command) => HerdrPort;
  readonly tracker: (repository: string) => TrackerPort;
  readonly git: (mainClone: string) => GitPort;
  readonly cell?: StateCell;
}

export interface DirectorEnd {
  readonly exit: ExitCode;
  readonly reason: EndReason;
  readonly lines: readonly string[];
}

export interface PendingChange {
  readonly harness: HarnessKind;
  readonly model: string;
  readonly vendor: string;
}

export interface LoopMemory {
  tasks: Map<string, Task<void, never>>;
  start: (key: string, step: Op<void, StateError>) => void;
  beats: Map<string, BeatHandle>;
  ended: Map<string, BeatEnd>;
  ledger: RunSummary[];
  tick: number;
  signal: StopSignal;
  fatal: string | undefined;
  fault: string | undefined;
  lastTry: Map<string, number>;
  shown: Map<string, string>;
  pending: ReadonlyMap<string, PendingChange>;
  retiring: readonly string[];
  serverID: string | undefined;
  signalsAtStart: number;
}

export interface LoopContext {
  readonly deps: LoopDeps;
  readonly plan: StartPlan;
  readonly herdr: HerdrPort;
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
    beats: new Map(),
    ended: new Map(),
    ledger: [],
    tick: 0,
    signal: NO_STOP,
    fatal: undefined,
    fault: undefined,
    lastTry: new Map(),
    shown: new Map(),
    pending: new Map(),
    retiring: [],
    serverID: undefined,
    signalsAtStart: 0,
  };
}

export function stateOf(context: LoopContext): DirectorState {
  return context.cell.get();
}
