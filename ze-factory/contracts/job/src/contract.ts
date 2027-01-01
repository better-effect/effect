import type { ComparisonPort } from './comparison.ts';
import type { Clock, Op } from '@better-effect/kernel';
import type {
  BoardFailure,
  DirectorConfig,
  DirectorState,
  Flags,
  GitError,
  JobName,
  JSONValue,
  StateError,
  TrackerError,
} from '@better-effect/zf-model';
import type { BoardSource, GitPort, Log, TrackerPort } from '@better-effect/zf-ports';

export interface JobModelPart {
  readonly phrase: string;
}

export interface JobFile {
  readonly name: string;
  readonly value: object;
}
export type JobInput =
  | (JobFile & { readonly kind: 'file'; readonly about: string })
  | { readonly kind: 'note'; readonly text: string };

export type PassPlan =
  | { readonly kind: 'done'; readonly summary: string; readonly files?: readonly JobFile[] }
  | { readonly kind: 'ask-model'; readonly inputs: readonly JobInput[] };

export type JobFault = StateError | TrackerError | GitError | BoardFailure;

export interface JobPass {
  readonly stillHeld?: () => Op<boolean>;
  readonly runId: string;
  readonly startedAt: number;
  readonly endsAt: string;
  readonly mayGoOn: () => boolean;
}

export type JobGit = Pick<
  GitPort,
  | 'testHistory'
  | 'fetch'
  | 'revParse'
  | 'mergeBase'
  | 'showFile'
  | 'changedFiles'
  | 'diff'
  | 'remoteHead'
  | 'mergeCheck'
  | 'countCommits'
  | 'listCommits'
  | 'log'
  | 'parentsOf'
>;

export interface JobStore {
  readonly read: () => Op<unknown, StateError>;
  readonly write: (value: object) => Op<void, StateError>;
}

export interface JobSetup {
  readonly job: JobName;
  readonly slot: string;
  readonly agentId: string;
  readonly mainClone: string;
  readonly repository: string;
  readonly login: string;
  readonly machine: string;
  readonly everyMinutes: number;
  readonly limitsText: string;
  readonly config: DirectorConfig;
  readonly flags: Flags;
  readonly may: (right: string) => boolean;
  readonly options: JSONValue | undefined;
}

export interface JobSignals {
  readonly stalledAt: () => number | undefined;
}

export interface GateSample {
  readonly gate: string;
  readonly ms: number;
  readonly at: number;
  readonly run: string;
}
export interface GateLog {
  readonly samples: readonly GateSample[];
  readonly unread: boolean;
}
export interface InitialOrder {
  readonly issue: number;
  readonly pull: number | undefined;
  readonly revision: string;
  readonly runId: string;
  readonly started: number;
  readonly stage: string;
  readonly model: string;
  readonly vendor: string;
  readonly fingerprint: string | undefined;
}
export interface JobPassPorts {
  readonly comparison?: ComparisonPort | undefined;
  readonly initialOrders?:
    | ((
        threads: ReadonlySet<number>,
        mayGoOn: () => boolean,
      ) => Op<readonly InitialOrder[], StateError>)
    | undefined;
  readonly gateTimes?: (since: number) => Op<GateLog, StateError>;
  readonly tracker: TrackerPort;
  readonly board: BoardSource['board'];
  readonly git: JobGit;
  readonly clock: Clock;
  readonly log: Log;
  readonly state: () => DirectorState;
  readonly store: JobStore;
  readonly completed: (runId: string) => Op<boolean, StateError>;
  readonly setup: JobSetup;
  readonly signals: JobSignals;
}

export type UnheldPorts = Pick<JobPassPorts, 'clock' | 'log' | 'signals'> & {
  readonly setup: Pick<JobSetup, 'job' | 'config'>;
};

export interface BetweenPasses {
  readonly next: (ports: JobPassPorts) => (() => Op<void, StateError>) | undefined;
  readonly unheld: (ports: UnheldPorts) => void;
}

export interface JobPlugin {
  readonly name: JobName;
  readonly fallbackMinutes: number;
  readonly otherVendorThan?: JobName;
  readonly model?: JobModelPart;
  readonly prepare: (ports: JobPassPorts, pass: JobPass) => Op<PassPlan, JobFault>;
  readonly between?: () => BetweenPasses;
  readonly optionProblems?: (value: JSONValue) => readonly string[];
}
