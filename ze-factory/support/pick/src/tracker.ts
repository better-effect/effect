import { vendorRulesFromFile } from './models-file.ts';
import { memo } from '@better-effect/cache';
import { map, orElse } from '@better-effect/core';
import { err, ok, op } from '@better-effect/kernel';
import type { Op, OpResult, Result } from '@better-effect/kernel';
import { isArray, isRecord } from '@better-effect/kernel/guards';
import { retry } from '@better-effect/schedule';
import { parseJson } from '@better-effect/tools-io';
import { env } from 'node:process';
import { ghCall, readAuthToken, tokenOf } from './airlocks/gh.ts';
import type { GhOptions } from './airlocks/gh.ts';
import { cacheFolder, fileStore } from './file-store.ts';
import { PickError } from './gh-support.ts';
import type { GhFailure } from './gh-support.ts';
import { BOARD_MAX_AGE, openCache, statsLine } from './cache.ts';
import type { Cache } from './cache.ts';
import { isTrustedAuthor, NO_TRUSTED_LOGINS } from './author-trust.ts';
import type { AuthorTrust } from './author-trust.ts';
import { isConflicted } from './model.ts';
import type { Blocker, Board, Comment, Details, Issue, PullRequest } from './model.ts';
import type { Sources } from './pick.ts';

export const DEFAULT_REPOSITORY = 'better-effect/effect';
export const PAGE = 'per_page=100';
export const ISSUE_FIELDS =
  '.[] | select(.pull_request == null) | {number, title, created_at, body: (.body // ""), labels: [.labels[].name], blocked_by: (.issue_dependencies_summary.blocked_by // 0), blocking: (.issue_dependencies_summary.blocking // 0), updated_at}';
export const PULL_FIELDS =
  '.[] | {number, draft, branch: .head.ref, sha: .head.sha, body: (.body // ""), labels: [.labels[].name], updated_at, login: .user.login, author_association, head_repo: .head.repo.full_name}';
export const COMMENT_FIELDS =
  '.[] | {created_at, updated_at, body: (.body // ""), login: .user.login, author_association}';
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

type Row = Readonly<Record<string, unknown>>;

export function ghCallWithRetry(
  args: readonly string[],
  options?: GhOptions,
): Op<string, GhFailure> {
  return op<{ errors: GhFailure }>('gh-call-with-retry')(async (ctx) =>
    ctx.use(
      retry(ghCall(args, options), {
        times: GH_RATE_LIMIT_RETRIES,
        policy: (info) => GH_RATE_LIMIT_DELAY * 2 ** (info.attempt - 1),
        retryOnError: 'GhRateLimitError',
      }),
    ),
  );
}

function rows(output: string): OpResult<readonly Row[], PickError> {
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

function rowsOf(source: Op<string, GhFailure>): Op<readonly Row[], GhFailure> {
  return op<{ errors: GhFailure }>('rows-of')(async (ctx) => {
    const parsed = rows(await ctx.use(source));
    return parsed.kind === 'ok' ? parsed.value : ctx.fail(parsed.error);
  });
}

function read(
  cache: Cache,
  key: string,
  maxAge: number | undefined,
  path: string,
  filter: string,
  token: string,
  fresh = false,
): Op<string, GhFailure> {
  return cache.remember(
    key,
    maxAge,
    () => ghCallWithRetry(['api', '--paginate', path, '--jq', filter], { token }),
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

function trustedOf(row: Row, trust: AuthorTrust): boolean {
  return isTrustedAuthor(
    { login: text(row, 'login'), association: text(row, 'author_association') },
    trust,
  );
}

export function toPull(row: Row, trust: AuthorTrust, repository: string): PullRequest {
  return {
    number: number(row, 'number'),
    draft: row['draft'] === true,
    branch: text(row, 'branch'),
    headSha: text(row, 'sha'),
    body: text(row, 'body'),
    labels: labels(row),
    updatedAt: text(row, 'updated_at'),
    trusted: trustedOf(row, trust),
    sameRepository: text(row, 'head_repo').toLowerCase() === repository.toLowerCase(),
  };
}

function toComment(row: Row, trust: AuthorTrust): Comment {
  const updatedAt = text(row, 'updated_at');
  return {
    createdAt: text(row, 'created_at'),
    body: text(row, 'body'),
    trusted: trustedOf(row, trust),
    ...(updatedAt === '' ? {} : { updatedAt }),
  };
}

function toBlocker(row: Row): Blocker {
  return {
    number: number(row, 'number'),
    open: text(row, 'state') === OPEN_STATE,
    labels: labels(row),
  };
}

const HEAD_QUERY = `query($owner:String!,$name:String!,$endCursor:String){
 repository(owner:$owner,name:$name){
 pullRequests(first:25,after:$endCursor,states:OPEN){
 pageInfo{hasNextPage endCursor}
 nodes{number headRefOid mergeable commits(last:1){nodes{commit{statusCheckRollup{
 contexts(first:100){nodes{... on CheckRun{name status conclusion} ... on StatusContext{context state description}}}
 }}}}}}
 }
}`;
const HEAD_FIELDS =
  '.data.repository.pullRequests.nodes[] | {number,sha:.headRefOid,mergeable,checks:(.commits.nodes[0].commit.statusCheckRollup.contexts.nodes // [])}';
function running(check: Row): boolean {
  const state = text(check, 'state');
  if (state !== '') return state === 'PENDING' || state === 'EXPECTED';
  return text(check, 'status') !== 'COMPLETED';
}
function failed(check: Row): boolean {
  if (running(check)) return false;
  const state = text(check, 'state');
  if (state !== '') return state === 'ERROR' || state === 'FAILURE';
  return !['SUCCESS', 'NEUTRAL', 'SKIPPED'].includes(text(check, 'conclusion'));
}
function conflictOf(value: unknown): boolean | undefined {
  if (value === 'CONFLICTING') return true;
  return value === 'MERGEABLE' ? false : undefined;
}
export function withSignals(pull: PullRequest, head: Row | undefined): PullRequest {
  if (
    !head ||
    head['sha'] !== pull.headSha ||
    head['number'] !== pull.number ||
    !isArray(head['checks'])
  )
    return pull;
  const checks = head['checks'].filter(isRecord);
  const ci = checks.filter(
    (check) => check['context'] !== 'review/verdict' && check['name'] !== 'review/verdict',
  );
  const approved = checks.some(
    (check) =>
      check['context'] === 'review/verdict' && text(check, 'description').startsWith('APPROVED'),
  );
  return {
    ...pull,
    signals: {
      approved,
      failed: ci.some(failed),
      running: ci.some(running),
      conflict: conflictOf(head['mergeable']),
    },
  };
}

function withHeads(
  repository: string,
  pulls: readonly PullRequest[],
  cache: Cache,
  token: string,
): Op<readonly PullRequest[]> {
  return op('pick-head-signals')(async (ctx) => {
    if (pulls.length === 0) return pulls;
    const [owner, name] = repository.split('/');
    const args = [
      'api',
      'graphql',
      '--paginate',
      '-f',
      `query=${HEAD_QUERY}`,
      '-f',
      `owner=${owner ?? ''}`,
      '-f',
      `name=${name ?? ''}`,
      '--jq',
      HEAD_FIELDS,
    ];
    const query = cache.remember(`${repository}/board-heads`, BOARD_MAX_AGE, () =>
      ghCallWithRetry(args, { token }),
    );
    const heads = await ctx.use(orValue(rowsOf(query), []));
    const byNumber = new Map(heads.map((h) => [number(h, 'number'), h]));
    return pulls.map((p) => withSignals(p, byNumber.get(p.number)));
  });
}

export function loadBoard(
  repository: string,
  now: number,
  cache: Cache,
  token: string,
  trust: AuthorTrust,
): Op<Board, GhFailure> {
  return op<{ errors: GhFailure }>('load-board')(async (ctx) => {
    const issues = await ctx.use(
      rowsOf(
        read(
          cache,
          `${repository}/board-issues`,
          BOARD_MAX_AGE,
          `repos/${repository}/issues?state=open&${PAGE}`,
          ISSUE_FIELDS,
          token,
        ),
      ),
    );
    const pulls = await ctx.use(
      rowsOf(
        read(
          cache,
          `${repository}/board-pulls-v3`,
          BOARD_MAX_AGE,
          `repos/${repository}/pulls?state=open&${PAGE}`,
          PULL_FIELDS,
          token,
        ),
      ),
    );
    const refs = await ctx.use(
      read(
        cache,
        `${repository}/board-claims`,
        BOARD_MAX_AGE,
        `repos/${repository}/git/matching-refs/heads/claim`,
        CLAIM_FIELDS,
        token,
      ),
    );
    const claimRefs = new Set(
      refs
        .split('\n')
        .filter((line) => line.startsWith(CLAIM_PREFIX))
        .map((line) => line.slice(REF_PREFIX.length)),
    );
    return {
      issues: issues.map(toIssue),
      pulls: await ctx.use(
        withHeads(
          repository,
          pulls.map((row) => toPull(row, trust, repository)),
          cache,
          token,
        ),
      ),
      claimRefs,
      now,
    };
  });
}

function updatedTimes(board: Board): ReadonlyMap<number, string> {
  const times = new Map<number, string>();
  for (const item of [...board.issues, ...board.pulls])
    times.set(item.number, item.updatedAt ?? '');
  return times;
}

function keptWhenRead(result: Result<unknown, unknown>): number {
  return result.kind === 'ok' ? Number.POSITIVE_INFINITY : 0;
}

function orValue<A>(source: Op<A, GhFailure>, value: A): Op<A> {
  return orElse(source, () => op('fallback')(async () => Promise.resolve(value)));
}

export function trackerDetails(
  repository: string,
  cache: Cache,
  token: string,
  board: Board,
  trust: AuthorTrust,
): Details {
  const updated = updatedTimes(board);
  const blockedBy = new Map(board.issues.map((issue) => [issue.number, issue.blockedBy]));
  const stamp = (item: number): string => updated.get(item) ?? '';
  const commentsOf = memo(
    (item: number, fresh: boolean): Op<readonly Comment[], GhFailure> =>
      map(
        rowsOf(
          read(
            cache,
            `${repository}/comments-v2-${String(item)}-${stamp(item)}`,
            undefined,
            `repos/${repository}/issues/${String(item)}/comments?${PAGE}`,
            COMMENT_FIELDS,
            token,
            fresh,
          ),
        ),
        (found) => found.map((row) => toComment(row, trust)),
      ),
    {
      key: (item, fresh) => `${String(item)}:${stamp(item)}:${String(fresh)}`,
      ttl: keptWhenRead,
    },
  );
  const blockersOf = memo(
    (issue: number): Op<readonly Blocker[], GhFailure> =>
      map(
        rowsOf(
          read(
            cache,
            `${repository}/blockers-${String(issue)}-${stamp(issue)}-${String(blockedBy.get(issue) ?? 0)}`,
            undefined,
            `repos/${repository}/issues/${String(issue)}/dependencies/blocked_by?${PAGE}`,
            BLOCKER_FIELDS,
            token,
          ),
        ),
        (found) => found.map(toBlocker),
      ),
    {
      key: (issue) => `${String(issue)}:${stamp(issue)}:${String(blockedBy.get(issue) ?? 0)}`,
      ttl: keptWhenRead,
    },
  );
  const mergeStateOf = memo(
    (pull: number, headSha: string): Op<boolean, GhFailure> =>
      map(
        cache.remember(`${repository}/merge-state-${String(pull)}-${headSha}`, BOARD_MAX_AGE, () =>
          ghCallWithRetry(
            ['api', `repos/${repository}/pulls/${String(pull)}`, '--jq', MERGE_STATE_FIELD],
            { token },
          ),
        ),
        isConflicted,
      ),
    { key: (pull, headSha) => `${String(pull)}:${headSha}`, ttl: keptWhenRead },
  );
  const checksOf = memo(
    (sha: string): Op<boolean, GhFailure> =>
      map(
        cache.remember(`${repository}/checks-done-${sha}`, undefined, () =>
          op<{ errors: GhFailure }>('checks-done')(async (ctx) => {
            const out = await ctx.use(
              ghCallWithRetry(
                [
                  'api',
                  '--paginate',
                  `repos/${repository}/commits/${sha}/check-runs?${PAGE}`,
                  '--jq',
                  CHECK_FIELDS,
                ],
                { token },
              ),
            );
            const done = out
              .split('\n')
              .filter((line) => line.trim() !== '')
              .every((line) => line.trim() === DONE_STATUS);
            return done ? DONE_STATUS : ctx.fail(new PickError({ message: RUNNING_CHECKS }));
          }),
        ),
        () => true,
      ),
    { key: (sha) => sha, ttl: keptWhenRead },
  );
  return {
    blockers: (issue) => orValue(blockersOf(issue), []),
    comments: (issue, pull, fresh = false) =>
      op('comments')(async (ctx) => [
        ...(await ctx.use(orValue(commentsOf(issue, fresh), []))),
        ...(pull === undefined ? [] : await ctx.use(orValue(commentsOf(pull, fresh), []))),
      ]),
    conflicted: (pull) => orValue(mergeStateOf(pull.number, pull.headSha), false),
    checksDone: (sha) => orValue(checksOf(sha), false),
  };
}

function uncached(): Cache {
  return {
    remember: (_key, _maxAge, load) => load(),
    stats: () => ({ hits: 0, calls: 0 }),
  };
}

export function trackerSources(): Sources {
  let cache: Cache | undefined;
  let token: string | undefined;
  let board: Board | undefined;
  return {
    board: (repository, fresh = false) =>
      op<{ errors: GhFailure }>('board')(async (ctx) => {
        token ??= await ctx.use(tokenOf(env, readAuthToken));
        cache ??= openCache(fileStore(cacheFolder()), fresh);
        const loaded = await ctx.use(
          loadBoard(repository, ctx.now(), cache, token, NO_TRUSTED_LOGINS),
        );
        board = loaded;
        return loaded;
      }),
    details: (repository) =>
      trackerDetails(
        repository,
        cache ?? uncached(),
        token ?? '',
        board ?? { issues: [], pulls: [], claimRefs: new Set(), now: 0 },
        NO_TRUSTED_LOGINS,
      ),
    summary: () => statsLine(cache?.stats() ?? { hits: 0, calls: 0 }),
    vendorRules: (file) => (file === undefined ? [] : vendorRulesFromFile(file)),
  };
}
