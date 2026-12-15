import { notImplemented } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { GhFailure, GhOptions } from './airlocks/gh.ts';
import type { Cache } from './cache.ts';
import type { Board, Details } from './model.ts';
import type { Sources } from './pick.ts';

export const DEFAULT_REPOSITORY = 'better-effect/effect';
export const PAGE = 'per_page=100';
export const ISSUE_FIELDS =
  '.[] | select(.pull_request == null) | {number, title, created_at, body: (.body // ""), labels: [.labels[].name], blocked_by: (.issue_dependencies_summary.blocked_by // 0), blocking: (.issue_dependencies_summary.blocking // 0), updated_at}';
export const PULL_FIELDS =
  '.[] | {number, draft, branch: .head.ref, sha: .head.sha, body: (.body // ""), updated_at}';
export const COMMENT_FIELDS = '.[] | {created_at, body: (.body // "")}';
export const BLOCKER_FIELDS = '.[] | {number, state, labels: [.labels[].name]}';
export const OPEN_STATE = 'open';
export const CLAIM_FIELDS = '.[].ref';
export const CHECK_FIELDS = '.check_runs[] | .status';
export const MERGE_STATE_FIELD = '.mergeable_state';
export const REF_PREFIX = 'refs/heads/';
export const CLAIM_PREFIX = 'refs/heads/claim/';
export const DONE_STATUS = 'completed';
export const RUNNING_CHECKS = 'checks are still running';
export const GH_RATE_LIMIT_RETRIES = 3;
export const GH_RATE_LIMIT_DELAY = 1000;

export const ghCallWithRetry: (
  args: readonly string[],
  options?: GhOptions,
) => Op<string, GhFailure> = notImplemented;

export const loadBoard: (
  repository: string,
  now: number,
  cache: Cache,
  token: string,
) => Op<Board, GhFailure> = notImplemented;

export const trackerDetails: (
  repository: string,
  cache: Cache,
  token: string,
  board: Board,
) => Details = notImplemented;

export const trackerSources: () => Sources = notImplemented;
