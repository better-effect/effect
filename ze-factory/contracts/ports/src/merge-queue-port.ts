import type { Op } from '@better-effect/kernel';
import type { QueueState, TrackerError } from '@better-effect/zf-model';

export interface MergeQueuePort {
  queueState: (pr: number) => Op<QueueState, TrackerError>;
  queuePull: (pr: number) => Op<void, TrackerError>;
  enqueuePull: (pr: number) => Op<void, TrackerError>;
}
