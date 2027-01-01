import {
  sameVendorReviewersFromFile,
  topModelsFromFile,
  vendorRulesFromFile,
} from './models-file.ts';
import { heldLimitsFromFile } from './limits-file.ts';
import { memo } from '@better-effect/cache';
import { all, map, orElse } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op, Result } from '@better-effect/kernel';
import { env } from 'node:process';
import { readAuthToken, tokenOf } from './airlocks/gh.ts';
import { accessOf } from './gh-access.ts';
import type { GhAccess } from './gh-access.ts';
import { cacheFolder, fileStore } from './file-store.ts';
import { BOARD_MAX_AGE, openCache, statsLine } from './cache.ts';
import type { Cache } from './cache.ts';
import { trustFromFile } from './trust-file.ts';
import type { AuthorTrust } from './acting-login.ts';
import { checkRunsDone } from './check-runs.ts';
import { ghCallWithRetry } from './gh-retry.ts';
import type { GhFailure } from './gh-support.ts';
import { issueBoardRead } from './issue-board.ts';
import { isConflicted } from './model.ts';
import type { Blocker, Board, Comment, Details, PullRequest, Sources } from './model.ts';
import { headArgs, withSignals } from './pull-signals.ts';
import {
  BLOCKER_FIELDS,
  CLAIM_FIELDS,
  CLAIM_PREFIX,
  COMMENT_FIELDS,
  MERGE_STATE_FIELD,
  number,
  orValue,
  PAGE,
  PULL_FIELDS,
  read,
  REF_PREFIX,
  rows,
  rowsOf,
  toBlocker,
  toComment,
  toIssue,
  toPull,
} from './tracker-rows.ts';

export { COMMENT_FIELDS, ISSUE_FIELDS, PULL_FIELDS, toPull } from './tracker-rows.ts';

function withHeads(
  repository: string,
  pulls: readonly PullRequest[],
  cache: Cache,
  access: GhAccess,
  fresh: boolean,
): Op<readonly PullRequest[]> {
  return op('pick-head-signals')(async (ctx) => {
    if (pulls.length === 0) return pulls;
    const query = cache.remember(
      `${repository}/board-heads`,
      BOARD_MAX_AGE,
      () => ghCallWithRetry(headArgs(repository), accessOf(access)),
      fresh,
    );
    const heads = await ctx.use(orValue(rowsOf(query), []));
    const byNumber = new Map(heads.map((h) => [number(h, 'number'), h]));
    return pulls.map((p) => withSignals(p, byNumber.get(p.number)));
  });
}

function boardPulls(
  repository: string,
  cache: Cache,
  access: GhAccess,
  trust: AuthorTrust,
  fresh: boolean,
): Op<readonly PullRequest[], GhFailure> {
  return op<{ errors: GhFailure }>('board-pulls')(async (ctx) => {
    const found = await ctx.use(
      rowsOf(
        read(
          cache,
          `${repository}/board-pulls-v3`,
          BOARD_MAX_AGE,
          `repos/${repository}/pulls?state=open&${PAGE}`,
          PULL_FIELDS,
          access,
          fresh,
        ),
      ),
    );
    const pulls = found.map((row) => toPull(row, trust, repository));
    return await ctx.use(withHeads(repository, pulls, cache, access, fresh));
  });
}

export function boardClaimsKey(repository: string): string {
  return `${repository}/board-claims`;
}

export function loadBoard(
  repository: string,
  now: number,
  cache: Cache,
  access: GhAccess,
  trust: AuthorTrust,
  fresh = false,
): Op<Board, GhFailure> {
  return op<{ errors: GhFailure }>('load-board')(async (ctx) => {
    const issuesKey = `${repository}/board-issues`;
    const loaded = await ctx.use(
      all({
        issues: rowsOf(
          cache.remember(
            issuesKey,
            BOARD_MAX_AGE,
            () => issueBoardRead(repository, cache, access, issuesKey),
            fresh,
          ),
        ),
        pulls: boardPulls(repository, cache, access, trust, fresh),
        refs: read(
          cache,
          boardClaimsKey(repository),
          BOARD_MAX_AGE,
          `repos/${repository}/git/matching-refs/heads/claim`,
          CLAIM_FIELDS,
          access,
          fresh,
        ),
      }),
    );
    const claimRefs = new Set(
      loaded.refs
        .split('\n')
        .filter((line) => line.startsWith(CLAIM_PREFIX))
        .map((line) => line.slice(REF_PREFIX.length)),
    );
    return { issues: loaded.issues.map(toIssue), pulls: loaded.pulls, claimRefs, now };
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

export interface DetailsOptions {
  readonly rereadLeftBlockers?: boolean;
  readonly confirmBlockers?: boolean;
}

export const PICK_DETAILS: Readonly<DetailsOptions> = Object.freeze({ confirmBlockers: true });

export function trackerDetails(
  repository: string,
  cache: Cache,
  access: GhAccess,
  board: Board,
  trust: AuthorTrust,
  options: DetailsOptions = {},
): Details {
  const shape = accessOf(access).held === undefined ? '' : 'held-';
  const updated = updatedTimes(board);
  const blockedBy = new Map(board.issues.map((issue) => [issue.number, issue.blockedBy]));
  const stamp = (item: number): string => updated.get(item) ?? '';
  const commentsOf = memo(
    (item: number, fresh: boolean): Op<readonly Comment[], GhFailure> =>
      map(
        rowsOf(
          read(
            cache,
            `${repository}/comments-v2-${shape}${String(item)}-${stamp(item)}`,
            undefined,
            `repos/${repository}/issues/${String(item)}/comments?${PAGE}`,
            COMMENT_FIELDS,
            access,
            fresh,
            { item, part: 'comments' },
          ),
        ),
        (found) => found.map((row) => toComment(row, trust)),
      ),
    {
      key: (item, fresh) => `${String(item)}:${stamp(item)}:${String(fresh)}`,
      ttl: keptWhenRead,
    },
  );
  const blockersKey = (issue: number): string =>
    `${repository}/blockers-${String(issue)}-${stamp(issue)}-${String(blockedBy.get(issue) ?? 0)}`;
  const blockerRows = (
    issue: number,
    maxAge: number | undefined,
    key = blockersKey(issue),
  ): Op<readonly Blocker[], GhFailure> =>
    map(
      rowsOf(
        read(
          cache,
          key,
          maxAge,
          `repos/${repository}/issues/${String(issue)}/dependencies/blocked_by?${PAGE}`,
          BLOCKER_FIELDS,
          access,
          false,
          { item: issue, part: 'blockers' },
        ),
      ),
      (found) => found.map(toBlocker),
    );
  const onBoard = new Map(board.issues.map((issue) => [issue.number, issue]));
  const leftBoard = (blocker: Blocker): boolean => blocker.open && !onBoard.has(blocker.number);
  const blockersOf = memo(
    (issue: number): Op<readonly Blocker[], GhFailure> =>
      op<{ errors: GhFailure }>('pick-blockers')(async (ctx) => {
        const kept = await ctx.use(blockerRows(issue, undefined));
        if (options.rereadLeftBlockers !== true || !kept.some(leftBoard)) return kept;
        return await ctx.use(orValue(blockerRows(issue, BOARD_MAX_AGE), kept));
      }),
    {
      key: (issue) => `${String(issue)}:${stamp(issue)}:${String(blockedBy.get(issue) ?? 0)}`,
      ttl: keptWhenRead,
    },
  );
  const confirmBlockers = (issue: number): Op<readonly Blocker[] | undefined> =>
    orValue<readonly Blocker[] | undefined>(
      blockerRows(issue, BOARD_MAX_AGE, `${repository}/blockers-now-${String(issue)}`),
      undefined,
    );
  const mergeStateOf = memo(
    (pull: number, headSha: string): Op<boolean, GhFailure> =>
      map(
        cache.remember(`${repository}/merge-state-${String(pull)}-${headSha}`, BOARD_MAX_AGE, () =>
          ghCallWithRetry(
            ['api', `repos/${repository}/pulls/${String(pull)}`, '--jq', MERGE_STATE_FIELD],
            accessOf(access),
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
          checkRunsDone(repository, sha, cache, access),
        ),
        () => true,
      ),
    { key: (sha) => sha, ttl: keptWhenRead },
  );
  const current = (blocker: Blocker): Blocker => {
    const live = onBoard.get(blocker.number);
    return live === undefined
      ? blocker
      : { number: blocker.number, open: true, labels: live.labels };
  };
  const knownBlockers = (issue: number): readonly Blocker[] | undefined => {
    const text = cache.peek?.(blockersKey(issue));
    const parsed = text === undefined ? undefined : rows(text);
    return parsed?.kind === 'ok' ? parsed.value.map((row) => current(toBlocker(row))) : undefined;
  };
  const noComments = op('no-comments')(async () => Promise.resolve<readonly Comment[]>([]));
  const availableComments = (item: number, fresh: boolean) =>
    orElse(
      map(commentsOf(item, fresh), (found) => found as readonly Comment[] | undefined),
      () => op('unavailable-comments')(async () => Promise.resolve(undefined)),
    );
  return {
    knownBlockers,
    ...(options.confirmBlockers === true ? { confirmBlockers } : {}),
    blockers: (issue) => map(orValue(blockersOf(issue), []), (found) => found.map(current)),
    comments: (issue, pull, fresh = false) =>
      map(
        all([
          availableComments(issue, fresh),
          pull === undefined ? noComments : availableComments(pull, fresh),
        ]),
        ([own, linked]) => {
          const joined: Comment[] & { incomplete?: true } = [...(own ?? []), ...(linked ?? [])];
          if (own === undefined || linked === undefined) joined.incomplete = true;
          return joined;
        },
      ),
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

export function trackerSources(options: DetailsOptions = {}): Sources {
  let cache: Cache | undefined;
  let token: string | undefined;
  let board: Board | undefined;
  const trust = trustFromFile();
  return {
    board: (repository, fresh = false) =>
      op<{ errors: GhFailure }>('board')(async (ctx) => {
        token ??= await ctx.use(tokenOf(env, readAuthToken));
        cache ??= openCache(fileStore(cacheFolder()), fresh);
        const loaded = await ctx.use(loadBoard(repository, ctx.now(), cache, token, trust, fresh));
        board = loaded;
        return loaded;
      }),
    details: (repository) =>
      trackerDetails(
        repository,
        cache ?? uncached(),
        token ?? '',
        board ?? { issues: [], pulls: [], claimRefs: new Set(), now: 0 },
        trust,
        options,
      ),
    summary: () => statsLine(cache?.stats() ?? { hits: 0, calls: 0 }),
    heldLimits: (file) => (file === undefined ? {} : heldLimitsFromFile(file)),
    vendorRules: (file) => (file === undefined ? [] : vendorRulesFromFile(file)),
    sameVendorReviewers: (file) => (file === undefined ? [] : sameVendorReviewersFromFile(file)),
    topModels: (file) => (file === undefined ? [] : topModelsFromFile(file)),
  };
}
