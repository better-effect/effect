import type { Op } from '@better-effect/kernel';
import type { GroupRun, QueueState, TrackerError } from '@better-effect/zf-model';

export interface MergeQueuePort {
  queueState: (pr: number) => Op<QueueState, TrackerError>;
  groupRuns: (pr: number, removedAt: string) => Op<readonly GroupRun[], TrackerError>;
  queuePull: (pr: number, head?: string) => Op<void, TrackerError>;
  enqueuePull: (pr: number, head?: string) => Op<void, TrackerError>;
}
