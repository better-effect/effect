import type { Op } from '@better-effect/kernel';
import type { ReviewThread, TrackerError } from '@better-effect/zf-model';

export interface ReviewThreadPort {
  reviewThreads: (pr: number) => Op<readonly ReviewThread[], TrackerError>;
  replyThread: (thread: string, body: string) => Op<void, TrackerError>;
  resolveThread: (thread: string) => Op<void, TrackerError>;
  unresolveThread: (thread: string) => Op<void, TrackerError>;
}
