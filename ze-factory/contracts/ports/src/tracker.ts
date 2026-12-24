import type { ClaimRefsPort } from './claim-refs-port.ts';
import type { TrackerBudget } from './gh-budget.ts';
import type { IssueTrackerPort } from './issue-tracker-port.ts';
import type { MergeQueuePort } from './merge-queue-port.ts';
import type { PullRequestPort } from './pull-request-port.ts';

export type TrackerMethods = IssueTrackerPort & ClaimRefsPort & PullRequestPort & MergeQueuePort;

export interface TrackerPacing {
  readonly budget?: () => TrackerBudget | undefined;
}

export type TrackerPort = TrackerMethods & TrackerPacing;
