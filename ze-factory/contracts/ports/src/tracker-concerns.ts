import type { ClaimRefsPort } from './claim-refs-port.ts';
import type { IssueTrackerPort } from './issue-tracker-port.ts';
import type { MergeQueuePort } from './merge-queue-port.ts';
import type { PullRequestPort } from './pull-request-port.ts';
import type { TrackerMethods } from './tracker.ts';

export type TrackerConcern = 'issues' | 'claimRefs' | 'pullRequests' | 'mergeQueue';

export const ISSUE_TRACKER_METHODS: Readonly<Record<keyof IssueTrackerPort, true>> = Object.freeze({
  login: true,
  canWrite: true,
  issue: true,
  labelTimes: true,
  issueStanding: true,
  changedComments: true,
  comments: true,
  newestQuestion: true,
  dependencies: true,
  parentIssue: true,
  dependents: true,
  bodyHistory: true,
  postComment: true,
  editComment: true,
  deleteComment: true,
  assign: true,
  swapLabel: true,
  addLabel: true,
  removeLabel: true,
  editIssueBody: true,
  fileIssue: true,
  addSubIssue: true,
  finishedParents: true,
  subIssues: true,
  addDependency: true,
  removeDependency: true,
  closeIssue: true,
  sweepLog: true,
  search: true,
  issuesCreatedBy: true,
  issuesWithLabel: true,
});

export const CLAIM_REFS_METHODS: Readonly<Record<keyof ClaimRefsPort, true>> = Object.freeze({
  claimRefs: true,
  questionRefs: true,
  createRef: true,
  deleteRef: true,
});

export const PULL_REQUEST_METHODS: Readonly<Record<keyof PullRequestPort, true>> = Object.freeze({
  pull: true,
  pullComments: true,
  openPullOf: true,
  endedPullOf: true,
  unresolvedThreads: true,
  reviewDecision: true,
  failedLog: true,
  openPull: true,
  markReady: true,
  convertToDraft: true,
  reviewThreads: true,
  replyThread: true,
  resolveThread: true,
  unresolveThread: true,
  closePull: true,
  editPullBody: true,
  postReview: true,
  setVerdictStatus: true,
  updateBranch: true,
  rerunVerdict: true,
  rerunFailedJobs: true,
  dismissReview: true,
  pullLabels: true,
  labelPull: true,
});

export const MERGE_QUEUE_METHODS: Readonly<Record<keyof MergeQueuePort, true>> = Object.freeze({
  queueState: true,
  groupRuns: true,
  mergeGroupRuns: true,
  queuePull: true,
  enqueuePull: true,
});

export const TRACKER_CONCERNS: Readonly<Record<TrackerConcern, readonly string[]>> = Object.freeze({
  issues: Object.freeze(Object.keys(ISSUE_TRACKER_METHODS)),
  claimRefs: Object.freeze(Object.keys(CLAIM_REFS_METHODS)),
  pullRequests: Object.freeze(Object.keys(PULL_REQUEST_METHODS)),
  mergeQueue: Object.freeze(Object.keys(MERGE_QUEUE_METHODS)),
});

export const TRACKER_METHODS: Readonly<Record<keyof TrackerMethods, true>> = Object.freeze({
  ...ISSUE_TRACKER_METHODS,
  ...CLAIM_REFS_METHODS,
  ...PULL_REQUEST_METHODS,
  ...MERGE_QUEUE_METHODS,
});
