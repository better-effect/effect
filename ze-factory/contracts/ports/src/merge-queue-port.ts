import type { Op } from '@better-effect/kernel';
import type { GroupRun, QueueState, TrackerError } from '@better-effect/zf-model';

export interface MergeGroupRun {
  readonly id: number;
  readonly pull: number;
  readonly baseSha: string;
  readonly headSha: string;
  readonly state: 'running' | 'passed' | 'failed' | 'cancelled';
  readonly startedAt: string;
  readonly endedAt?: string;
}

export interface MergeQueuePort {
  queueState: (pr: number) => Op<QueueState, TrackerError>;
  groupRuns: (pr: number, removedAt: string) => Op<readonly GroupRun[], TrackerError>;
  mergeGroupRuns: (since: string) => Op<readonly MergeGroupRun[], TrackerError>;
  queuePull: (pr: number, head?: string) => Op<void, TrackerError>;
  enqueuePull: (pr: number, head?: string) => Op<void, TrackerError>;
}
