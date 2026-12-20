import type { Op } from '@better-effect/kernel';
import type { Blocker } from '@better-effect/tools-pick';
import type {
  IssueRef,
  IssueSnapshot,
  PullSnapshot,
  QueueState,
  TrackerComment,
} from '@better-effect/zf-model/internal/documents.ts';
import type { TrackerError } from '@better-effect/zf-model/internal/errors.ts';

export interface NewIssue {
  readonly title: string;
  readonly body: string;
  readonly labels: readonly string[];
}
export interface TrackerPort {
  login: () => Op<string, TrackerError>;
  canWrite: () => Op<boolean, TrackerError>;
  issue: (n: number) => Op<IssueSnapshot, TrackerError>;
  comments: (n: number, since?: string) => Op<readonly TrackerComment[], TrackerError>;
  pull: (n: number) => Op<PullSnapshot, TrackerError>;
  pullComments: (pr: number) => Op<readonly TrackerComment[], TrackerError>;
  openPullOf: (branch: string) => Op<number | undefined, TrackerError>;
  queueState: (pr: number) => Op<QueueState, TrackerError>;
  unresolvedThreads: (pr: number) => Op<number, TrackerError>;
  reviewDecision: (pr: number) => Op<string, TrackerError>;
  newestQuestion: (queue: number) => Op<number, TrackerError>;
  dependencies: (n: number) => Op<readonly Blocker[], TrackerError>;
  claimRefs: () => Op<readonly string[], TrackerError>;
  createRef: (ref: string, sha: string) => Op<'created' | 'exists', TrackerError>;
  deleteRef: (ref: string) => Op<'deleted' | 'gone', TrackerError>;
  postComment: (
    n: number,
    body: string,
  ) => Op<{ readonly id: number; readonly url: string }, TrackerError>;
  editComment: (id: number, body: string) => Op<void, TrackerError>;
  deleteComment: (id: number) => Op<void, TrackerError>;
  assign: (n: number) => Op<void, TrackerError>;
  swapLabel: (n: number, from: string, to: string) => Op<void, TrackerError>;
  addLabel: (n: number, label: string) => Op<void, TrackerError>;
  removeLabel: (n: number, label: string) => Op<void, TrackerError>;
  editIssueBody: (n: number, body: string) => Op<void, TrackerError>;
  openPull: (input: {
    readonly branch: string;
    readonly title: string;
    readonly body: string;
    readonly draft: boolean;
  }) => Op<number, TrackerError>;
  markReady: (pr: number) => Op<void, TrackerError>;
  editPullBody: (pr: number, body: string) => Op<void, TrackerError>;
  postReview: (pr: number, reviewJson: string) => Op<void, TrackerError>;
  setVerdictStatus: (
    sha: string,
    state: 'success' | 'pending' | 'failure',
    description: string,
  ) => Op<void, TrackerError>;
  fileIssue: (
    input: NewIssue,
  ) => Op<{ readonly number: number; readonly restId: number }, TrackerError>;
  addSubIssue: (parent: number, childRestId: number) => Op<void, TrackerError>;
  addDependency: (n: number, blocker: number) => Op<'added' | 'exists' | 'cycle', TrackerError>;
  removeDependency: (n: number, blocker: number) => Op<void, TrackerError>;
  closeIssue: (
    n: number,
    reason: 'completed' | 'not planned',
    comment: string,
  ) => Op<void, TrackerError>;
  queuePull: (pr: number) => Op<void, TrackerError>;
  enqueuePull: (pr: number) => Op<void, TrackerError>;
  updateBranch: (pr: number) => Op<void, TrackerError>;
  rerunVerdict: (pr: number) => Op<void, TrackerError>;
  rerunFailedJobs: (runId: number) => Op<void, TrackerError>;
  dismissReview: (pr: number, review: number, message: string) => Op<void, TrackerError>;
  sweepLog: () => Op<{ readonly number: number } | undefined, TrackerError>;
  search: (query: string) => Op<readonly IssueRef[], TrackerError>;
  failedLog: (runId: number) => Op<string, TrackerError>;
}
