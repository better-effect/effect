import { orElse } from '@better-effect/core';
import { err, ok, op } from '@better-effect/kernel';
import type { Op, OpResult } from '@better-effect/kernel';
import { isArray, isNumber, isRecord } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import { isTrustedAuthor } from './author-trust.ts';
import type { AuthorTrust } from './acting-login.ts';
import { accessOf } from './gh-access.ts';
import type { GhAccess } from './gh-access.ts';
import type { Cache } from './cache.ts';
import { ghCallWithRetry } from './gh-retry.ts';
import { PickError } from './gh-support.ts';
import type { GhFailure } from './gh-support.ts';
import type { Blocker, Comment, Issue, PullRequest } from './model.ts';

export const DEFAULT_REPOSITORY = 'better-effect/effect';
export const PAGE_ROWS = 100;
export const PAGE = `per_page=${String(PAGE_ROWS)}`;
const ISSUE_SHAPE =
  'number, title, created_at, body: (.body // ""), labels: [.labels[].name], blocked_by: (.issue_dependencies_summary.blocked_by // 0), blocking: (.issue_dependencies_summary.blocking // 0), comments, updated_at';
export const ISSUE_FIELDS = `.[] | select(.pull_request == null) | {${ISSUE_SHAPE}}`;
export const ISSUE_CHANGE_FIELDS = `.[] | select(.pull_request == null) | {state, ${ISSUE_SHAPE}}`;
export const PULL_FIELDS =
  '.[] | {number, draft, branch: .head.ref, sha: .head.sha, body: (.body // ""), labels: [.labels[].name], updated_at, login: .user.login, author_association, head_repo: .head.repo.full_name, base: .base.ref}';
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

export type Row = Readonly<Record<string, unknown>>;

export function rows(output: string): OpResult<readonly Row[], PickError> {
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

export function text(row: Row, key: string): string {
  const value = row[key];
  return typeof value === 'string' ? value : '';
}

export function number(row: Row, key: string): number {
  const value = row[key];
  return typeof value === 'number' ? value : 0;
}

export function labels(row: Row): readonly string[] {
  const value = row['labels'];
  return isArray(value) ? value.filter((name) => typeof name === 'string') : [];
}

export function rowsOf(source: Op<string, GhFailure>): Op<readonly Row[], GhFailure> {
  return op<{ errors: GhFailure }>('rows-of')(async (ctx) => {
    const parsed = rows(await ctx.use(source));
    return parsed.kind === 'ok' ? parsed.value : ctx.fail(parsed.error);
  });
}

export interface HeldPart {
  readonly item: number;
  readonly part: 'comments' | 'blockers';
}

export function heldOr(
  access: GhAccess,
  { item, part }: HeldPart,
  load: () => Op<string, GhFailure>,
): Op<string, GhFailure> {
  const { held } = accessOf(access);
  if (held === undefined) return load();
  return op<{ errors: GhFailure }>('held-or-read')(
    async (ctx) => (await ctx.use(held(item, part))) ?? ctx.use(load()),
  );
}

export function read(
  cache: Cache,
  key: string,
  maxAge: number | undefined,
  path: string,
  filter: string,
  access: GhAccess,
  fresh = false,
  held?: HeldPart,
): Op<string, GhFailure> {
  const load = (): Op<string, GhFailure> =>
    ghCallWithRetry(['api', '--paginate', path, '--jq', filter], {
      ...accessOf(access),
      pageRows: PAGE_ROWS,
    });
  return cache.remember(
    key,
    maxAge,
    held === undefined ? load : () => heldOr(access, held, load),
    fresh,
  );
}

export function toIssue(row: Row): Issue {
  return {
    number: number(row, 'number'),
    title: text(row, 'title'),
    labels: labels(row),
    createdAt: text(row, 'created_at'),
    body: text(row, 'body'),
    blockedBy: number(row, 'blocked_by'),
    blocking: number(row, 'blocking'),
    ...(isNumber(row['comments']) ? { comments: row['comments'] } : {}),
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
    ...(text(row, 'base') === '' ? {} : { baseBranch: text(row, 'base') }),
  };
}

export function toComment(row: Row, trust: AuthorTrust): Comment {
  const updatedAt = text(row, 'updated_at');
  return {
    createdAt: text(row, 'created_at'),
    body: text(row, 'body'),
    trusted: row['trusted'] === true || trustedOf(row, trust),
    ...(updatedAt === '' ? {} : { updatedAt }),
  };
}

export function toBlocker(row: Row): Blocker {
  return {
    number: number(row, 'number'),
    open: text(row, 'state') === OPEN_STATE,
    labels: labels(row),
  };
}

export function orValue<A>(source: Op<A, GhFailure>, value: A): Op<A> {
  return orElse(source, () => op('fallback')(async () => Promise.resolve(value)));
}
