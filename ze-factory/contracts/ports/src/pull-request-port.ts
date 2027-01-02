import type { Op } from '@better-effect/kernel';
import type {
  EndedPull,
  PullSnapshot,
  TrackerComment,
  TrackerError,
} from '@better-effect/zf-model';
import type { ReviewThreadPort } from './review-thread-port.ts';

export interface PullLabels {
  readonly number: number;
  readonly state: 'open' | 'closed';
  readonly body: string;
  readonly labels: readonly string[];
}

export interface LabelChange {
  readonly add: readonly string[];
  readonly remove: readonly string[];
}

export interface PullRequestPort extends ReviewThreadPort {
  pull: (n: number) => Op<PullSnapshot, TrackerError>;
  pullComments: (pr: number) => Op<readonly TrackerComment[], TrackerError>;
  openPullOf: (branch: string) => Op<number | undefined, TrackerError>;
  endedPullOf: (branch: string) => Op<EndedPull | undefined, TrackerError>;
  unresolvedThreads: (pr: number) => Op<number, TrackerError>;
  reviewDecision: (pr: number) => Op<string, TrackerError>;
  failedLog: (runId: number) => Op<string, TrackerError>;
  openPull: (input: {
    readonly branch: string;
    readonly title: string;
    readonly body: string;
    readonly draft: boolean;
  }) => Op<number, TrackerError>;
  markReady: (pr: number) => Op<void, TrackerError>;
  convertToDraft: (pr: number) => Op<void, TrackerError>;
  closePull: (pr: number) => Op<void, TrackerError>;
  editPullBody: (pr: number, body: string) => Op<void, TrackerError>;
  postReview: (pr: number, reviewJson: string) => Op<void, TrackerError>;
  setVerdictStatus: (
    sha: string,
    state: 'success' | 'pending' | 'failure',
    description: string,
  ) => Op<void, TrackerError>;
  updateBranch: (pr: number) => Op<void, TrackerError>;
  rerunVerdict: (pr: number, head: string) => Op<void, TrackerError>;
  rerunFailedJobs: (runId: number) => Op<void, TrackerError>;
  dismissReview: (pr: number, review: number, message: string) => Op<void, TrackerError>;
  pullLabels: (pr: number) => Op<PullLabels, TrackerError>;
  labelPull: (pr: number, change: LabelChange) => Op<void, TrackerError>;
}
