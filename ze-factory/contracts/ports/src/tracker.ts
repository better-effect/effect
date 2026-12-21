import type { ClaimRefsPort } from './claim-refs-port.ts';
import type { IssueTrackerPort } from './issue-tracker-port.ts';
import type { MergeQueuePort } from './merge-queue-port.ts';
import type { PullRequestPort } from './pull-request-port.ts';

export type TrackerPort = IssueTrackerPort & ClaimRefsPort & PullRequestPort & MergeQueuePort;
