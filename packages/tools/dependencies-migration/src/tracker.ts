import { notImplemented } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { GhFailure } from '@better-effect/tools-pick';
import type { Link, OpenIssue } from './migration.ts';

export const PAGE = 'per_page=100';
export const OPEN_ISSUE_FIELDS =
  '.[] | select(.pull_request == null) | {number, body: (.body // "")}';
export const NUMBER_FIELDS = '.[].number';
export const RATE_LIMIT_TEXT = 'rate limit';
export const RATE_LIMIT_WAIT = 60_000;
export const POST_WAIT = 1_000;
export const POST_TRIES = 3;

export const openIssues: (repository: string) => Op<readonly OpenIssue[], GhFailure> =
  notImplemented;

export const existingBlockers: (repository: string, issue: number) => Op<ReadonlySet<number>> =
  notImplemented;

export const issueId: (repository: string, issue: number) => Op<string, GhFailure> = notImplemented;

const postLink: (repository: string, link: Link, id: string) => Op<string, GhFailure> =
  notImplemented;

export interface Tracker {
  readonly openIssues: (repository: string) => Op<readonly OpenIssue[], GhFailure>;
  readonly existingBlockers: (repository: string, issue: number) => Op<ReadonlySet<number>>;
  readonly issueId: (repository: string, issue: number) => Op<string, GhFailure>;
  readonly post: (repository: string, link: Link, id: string) => Op<string, GhFailure>;
}

export const TRACKER: Tracker = Object.freeze({
  openIssues,
  existingBlockers,
  issueId,
  post: postLink,
});

export const addLink: (
  tracker: Tracker,
  repository: string,
  link: Link,
  id: string,
) => Op<string, GhFailure> = notImplemented;
