import type { Op } from '@better-effect/kernel';
import type { Command, TrackerError } from '@better-effect/zf-model';

export interface GateAsk {
  readonly stage: 'red' | 'green';
  readonly issue: number;
  readonly gate: string;
  readonly step: string;
  readonly command: Command;
  readonly worktree: string;
  readonly stopped: () => boolean;
}

export type GateAnswer =
  | {
      readonly kind: 'ran';
      readonly code: 0 | 1;
      readonly log: string;
      readonly runId: number;
      readonly source: 'started' | 'reused';
    }
  | { readonly kind: 'not-asked' }
  | { readonly kind: 'fallback'; readonly why: string; readonly queued?: true };

export interface GateExecutor {
  readonly run: (ask: GateAsk) => Op<GateAnswer>;
  readonly close: (item: Pick<GateAsk, 'stage' | 'issue'>) => Op<void>;
}

export interface CiRun {
  readonly id: number;
  readonly path: string;
  readonly event: string;
  readonly headSha: string;
  readonly headBranch: string;
  readonly headRepository: string;
}

export interface CiStep {
  readonly name: string;
  readonly done: boolean;
  readonly conclusion: string;
}

export interface CiJob {
  readonly id: number;
  readonly headSha: string;
  readonly started: boolean;
  readonly done: boolean;
  readonly steps: readonly CiStep[];
}

export interface CiRunReads {
  readonly runsOf: (sha: string) => Op<readonly CiRun[], TrackerError>;
  readonly jobsOf: (runId: number) => Op<readonly CiJob[], TrackerError>;
  readonly jobLog: (jobId: number) => Op<string, TrackerError>;
}

export interface CiRunsPort extends CiRunReads {
  readonly must?: CiRunReads;
  readonly cancelRun?: (runId: number) => Op<void, TrackerError>;
}
