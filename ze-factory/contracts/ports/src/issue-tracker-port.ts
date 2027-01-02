import type { Op } from '@better-effect/kernel';
import type {
  Blocker,
  DatedBlocker,
  BodyHistory,
  CreatedIssue,
  IssueRef,
  IssueSnapshot,
  TrackerComment,
  TrackerError,
} from '@better-effect/zf-model';

export interface NewIssue {
  readonly title: string;
  readonly body: string;
  readonly labels: readonly string[];
  readonly linkFollows?: boolean;
}
export interface LabelledIssue {
  readonly number: number;
  readonly title: string;
  readonly body: string;
  readonly labels: readonly string[];
  readonly open: boolean;
  readonly closedAt?: string;
  readonly trusted: boolean;
}

export interface IssueStanding {
  readonly open: boolean;
  readonly reopened: boolean;
  readonly author: string;
  readonly trusted: boolean;
}

export interface LabelTimes {
  readonly on: string | undefined;
  readonly off: string | undefined;
}
export interface ParentIssue extends NewIssue {
  readonly number: number;
  readonly subIssues: number;
}
export interface SubIssue {
  readonly number: number;
  readonly open: boolean;
  readonly reason: 'completed' | 'not planned' | 'duplicate' | undefined;
  readonly closedAt?: string;
  readonly openBelow?: number;
  readonly repository?: string;
}

export interface IssueTrackerPort {
  finishedParents: () => Op<readonly ParentIssue[], TrackerError>;
  subIssues: (n: number) => Op<readonly SubIssue[], TrackerError>;
  labelTimes: (n: number, label: string) => Op<LabelTimes, TrackerError>;
  issueStanding: (n: number) => Op<IssueStanding, TrackerError>;
  login: () => Op<string, TrackerError>;
  canWrite: () => Op<boolean, TrackerError>;
  issue: (n: number) => Op<IssueSnapshot, TrackerError>;
  changedComments: (since: string) => Op<readonly TrackerComment[], TrackerError>;
  comments: (n: number, since?: string) => Op<readonly TrackerComment[], TrackerError>;
  newestQuestion: (queue: number) => Op<number, TrackerError>;
  parentIssue: (n: number) => Op<number | null, TrackerError>;
  dependents: (n: number) => Op<readonly Blocker[], TrackerError>;
  dependencies: (n: number) => Op<readonly DatedBlocker[], TrackerError>;
  bodyHistory: (n: number) => Op<BodyHistory, TrackerError>;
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
  fileIssue: (input: NewIssue) => Op<{ readonly number: number }, TrackerError>;
  addSubIssue: (parent: number, childRestId: number) => Op<void, TrackerError>;
  addDependency: (n: number, blocker: number) => Op<'added' | 'exists' | 'cycle', TrackerError>;
  removeDependency: (n: number, blocker: number) => Op<void, TrackerError>;
  closeIssue: (n: number, reason: 'completed' | 'not planned') => Op<void, TrackerError>;
  sweepLog: () => Op<{ readonly number: number } | undefined, TrackerError>;
  search: (query: string) => Op<readonly IssueRef[], TrackerError>;
  issuesWithLabel: (
    label: string,
    closedSince: string,
  ) => Op<readonly LabelledIssue[], TrackerError>;
  issuesCreatedBy: (login: string, since: string) => Op<readonly CreatedIssue[], TrackerError>;
}
