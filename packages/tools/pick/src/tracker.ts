import { err, ok } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import { isArray, isRecord } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import { env } from 'node:process';
import { gh, PickError, readAuthToken, tokenOf } from './airlocks/gh.ts';
import { cacheFolder, fileStore } from './airlocks/store.ts';
import { BOARD_MAX_AGE, openCache, statsLine } from './cache.ts';
import type { Cache } from './cache.ts';
import { isConflicted } from './model.ts';
import type { Blocker, Board, Comment, Details, Issue, PullRequest } from './model.ts';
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

type Step<A> = SyncResult<A, PickError>;
type Row = Readonly<Record<string, unknown>>;

function rows(output: string): Step<readonly Row[]> {
  const out: Row[] = [];
  for (const line of output.split('\n')) {
    if (line.trim() === '') continue;
    const parsed = parseJson(line);
    if (parsed.kind !== 'ok')
      return err(new PickError({ message: `unreadable gh output: ${line}` }));
    if (isRecord(parsed.value)) out.push(parsed.value);
  }
  return ok(out);
}

function text(row: Row, key: string): string {
  const value = row[key];
  return typeof value === 'string' ? value : '';
}

function number(row: Row, key: string): number {
  const value = row[key];
  return typeof value === 'number' ? value : 0;
}

function labels(row: Row): readonly string[] {
  const value = row['labels'];
  return isArray(value) ? value.filter((name) => typeof name === 'string') : [];
}

function rowsOf(out: Step<string>): Step<readonly Row[]> {
  return out.kind === 'ok' ? rows(out.value) : out;
}

function read(
  cache: Cache,
  key: string,
  maxAge: number | undefined,
  path: string,
  filter: string,
  token: string,
  fresh = false,
): Step<string> {
  return cache.remember(
    key,
    maxAge,
    () => gh(['api', '--paginate', path, '--jq', filter], token),
    fresh,
  );
}

function toIssue(row: Row): Issue {
  return {
    number: number(row, 'number'),
    title: text(row, 'title'),
    labels: labels(row),
    createdAt: text(row, 'created_at'),
    body: text(row, 'body'),
    blockedBy: number(row, 'blocked_by'),
    blocking: number(row, 'blocking'),
    updatedAt: text(row, 'updated_at'),
  };
}

function toPull(row: Row): PullRequest {
  return {
    number: number(row, 'number'),
    draft: row['draft'] === true,
    branch: text(row, 'branch'),
    headSha: text(row, 'sha'),
    body: text(row, 'body'),
    updatedAt: text(row, 'updated_at'),
  };
}

function toComment(row: Row): Comment {
  return { createdAt: text(row, 'created_at'), body: text(row, 'body') };
}

function toBlocker(row: Row): Blocker {
  return {
    number: number(row, 'number'),
    open: text(row, 'state') === OPEN_STATE,
    labels: labels(row),
  };
}

export function loadBoard(
  repository: string,
  now: number,
  cache: Cache,
  token: string,
): Step<Board> {
  const issues = rowsOf(
    read(
      cache,
      `${repository}/board-issues`,
      BOARD_MAX_AGE,
      `repos/${repository}/issues?state=open&${PAGE}`,
      ISSUE_FIELDS,
      token,
    ),
  );
  if (issues.kind !== 'ok') return issues;
  const pulls = rowsOf(
    read(
      cache,
      `${repository}/board-pulls`,
      BOARD_MAX_AGE,
      `repos/${repository}/pulls?state=open&${PAGE}`,
      PULL_FIELDS,
      token,
    ),
  );
  if (pulls.kind !== 'ok') return pulls;
  const refs = read(
    cache,
    `${repository}/board-claims`,
    BOARD_MAX_AGE,
    `repos/${repository}/git/matching-refs/heads/claim`,
    CLAIM_FIELDS,
    token,
  );
  if (refs.kind !== 'ok') return refs;
  const claimRefs = new Set(
    refs.value
      .split('\n')
      .filter((line) => line.startsWith(CLAIM_PREFIX))
      .map((line) => line.slice(REF_PREFIX.length)),
  );
  return ok({ issues: issues.value.map(toIssue), pulls: pulls.value.map(toPull), claimRefs, now });
}

function updatedTimes(board: Board): ReadonlyMap<number, string> {
  const times = new Map<number, string>();
  for (const item of [...board.issues, ...board.pulls])
    times.set(item.number, item.updatedAt ?? '');
  return times;
}

export function trackerDetails(
  repository: string,
  cache: Cache,
  token: string,
  board: Board,
): Details {
  const updated = updatedTimes(board);
  const blockedBy = new Map(board.issues.map((issue) => [issue.number, issue.blockedBy]));
  const commentsOf = (item: number, fresh: boolean): readonly Comment[] => {
    const found = rowsOf(
      read(
        cache,
        `${repository}/comments-${String(item)}-${updated.get(item) ?? ''}`,
        undefined,
        `repos/${repository}/issues/${String(item)}/comments?${PAGE}`,
        COMMENT_FIELDS,
        token,
        fresh,
      ),
    );
    return found.kind === 'ok' ? found.value.map(toComment) : [];
  };
  return {
    blockers: (issue) => {
      const found = rowsOf(
        read(
          cache,
          `${repository}/blockers-${String(issue)}-${updated.get(issue) ?? ''}-${String(blockedBy.get(issue) ?? 0)}`,
          undefined,
          `repos/${repository}/issues/${String(issue)}/dependencies/blocked_by?${PAGE}`,
          BLOCKER_FIELDS,
          token,
        ),
      );
      return found.kind === 'ok' ? found.value.map(toBlocker) : [];
    },
    comments: (issue, pull, fresh = false) => [
      ...commentsOf(issue, fresh),
      ...(pull === undefined ? [] : commentsOf(pull, fresh)),
    ],
    conflicted: (pull) => {
      const found = cache.remember(
        `${repository}/merge-state-${String(pull.number)}-${pull.headSha}`,
        BOARD_MAX_AGE,
        () =>
          gh(
            ['api', `repos/${repository}/pulls/${String(pull.number)}`, '--jq', MERGE_STATE_FIELD],
            token,
          ),
      );
      return found.kind === 'ok' && isConflicted(found.value);
    },
    checksDone: (sha) =>
      cache.remember(`${repository}/checks-done-${sha}`, undefined, () => {
        const out = gh(
          [
            'api',
            '--paginate',
            `repos/${repository}/commits/${sha}/check-runs?${PAGE}`,
            '--jq',
            CHECK_FIELDS,
          ],
          token,
        );
        if (out.kind !== 'ok') return out;
        const done = out.value
          .split('\n')
          .filter((line) => line.trim() !== '')
          .every((line) => line.trim() === DONE_STATUS);
        return done ? ok(DONE_STATUS) : err(new PickError({ message: RUNNING_CHECKS }));
      }).kind === 'ok',
  };
}

export function trackerSources(clock: () => number = Date.now): Sources {
  let cache: Cache | undefined;
  let token: Step<string> | undefined;
  let board: Board | undefined;
  const cacheFor = (fresh: boolean): Cache => {
    cache ??= openCache(fileStore(cacheFolder()), clock, fresh);
    return cache;
  };
  const tokenNow = (): Step<string> => {
    token ??= tokenOf(env, readAuthToken);
    return token;
  };
  return {
    board: (repository, fresh = false) => {
      const found = tokenNow();
      if (found.kind !== 'ok') return found;
      const loaded = loadBoard(repository, clock(), cacheFor(fresh), found.value);
      if (loaded.kind === 'ok') board = loaded.value;
      return loaded;
    },
    details: (repository, fresh = false) => {
      const found = tokenNow();
      return trackerDetails(
        repository,
        cacheFor(fresh),
        found.kind === 'ok' ? found.value : '',
        board ?? { issues: [], pulls: [], claimRefs: new Set(), now: clock() },
      );
    },
    summary: () => statsLine(cache?.stats() ?? { hits: 0, calls: 0 }),
  };
}
