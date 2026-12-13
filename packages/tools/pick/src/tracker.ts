import { err, ok } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import { isArray, isRecord } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import { gh, PickError } from './airlocks/gh.ts';
import type { Blocker, Board, Comment, Details, Issue, PullRequest } from './model.ts';

export const DEFAULT_REPOSITORY = 'better-effect/effect';
export const PAGE = 'per_page=100';
export const ISSUE_FIELDS =
  '.[] | select(.pull_request == null) | {number, title, created_at, body: (.body // ""), labels: [.labels[].name], blocked_by: (.issue_dependencies_summary.blocked_by // 0), blocking: (.issue_dependencies_summary.blocking // 0)}';
export const PULL_FIELDS =
  '.[] | {number, draft, branch: .head.ref, sha: .head.sha, body: (.body // "")}';
export const COMMENT_FIELDS = '.[] | {created_at, body: (.body // "")}';
export const BLOCKER_FIELDS = '.[] | {number, state, labels: [.labels[].name]}';
export const OPEN_STATE = 'open';
export const CLAIM_FIELDS = '.[].ref';
export const CHECK_FIELDS = '.check_runs[] | .status';
export const REF_PREFIX = 'refs/heads/';
export const CLAIM_PREFIX = 'refs/heads/claim/';
export const DONE_STATUS = 'completed';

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

function list(path: string, filter: string): Step<readonly Row[]> {
  const out = gh(['api', '--paginate', path, '--jq', filter]);
  return out.kind === 'ok' ? rows(out.value) : out;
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
  };
}

function toPull(row: Row): PullRequest {
  return {
    number: number(row, 'number'),
    draft: row['draft'] === true,
    branch: text(row, 'branch'),
    headSha: text(row, 'sha'),
    body: text(row, 'body'),
  };
}

function toComment(row: Row): Comment {
  return { createdAt: text(row, 'created_at'), body: text(row, 'body') };
}

export function loadBoard(repository: string, now: number): Step<Board> {
  const issues = list(`repos/${repository}/issues?state=open&${PAGE}`, ISSUE_FIELDS);
  if (issues.kind !== 'ok') return issues;
  const pulls = list(`repos/${repository}/pulls?state=open&${PAGE}`, PULL_FIELDS);
  if (pulls.kind !== 'ok') return pulls;
  const refs = gh([
    'api',
    '--paginate',
    `repos/${repository}/git/matching-refs/heads/claim`,
    '--jq',
    CLAIM_FIELDS,
  ]);
  if (refs.kind !== 'ok') return refs;
  const claimRefs = new Set(
    refs.value
      .split('\n')
      .filter((line) => line.startsWith(CLAIM_PREFIX))
      .map((line) => line.slice(REF_PREFIX.length)),
  );
  return ok({ issues: issues.value.map(toIssue), pulls: pulls.value.map(toPull), claimRefs, now });
}

function commentsOf(repository: string, issue: number): readonly Comment[] {
  const found = list(
    `repos/${repository}/issues/${String(issue)}/comments?${PAGE}`,
    COMMENT_FIELDS,
  );
  return found.kind === 'ok' ? found.value.map(toComment) : [];
}

function toBlocker(row: Row): Blocker {
  return {
    number: number(row, 'number'),
    open: text(row, 'state') === OPEN_STATE,
    labels: labels(row),
  };
}

function blockersOf(repository: string, issue: number): readonly Blocker[] {
  const found = list(
    `repos/${repository}/issues/${String(issue)}/dependencies/blocked_by?${PAGE}`,
    BLOCKER_FIELDS,
  );
  return found.kind === 'ok' ? found.value.map(toBlocker) : [];
}

export function trackerDetails(repository: string): Details {
  return {
    blockers: (issue) => blockersOf(repository, issue),
    comments: (issue, pull) => [
      ...commentsOf(repository, issue),
      ...(pull === undefined ? [] : commentsOf(repository, pull)),
    ],
    checksDone: (sha) => {
      const out = gh([
        'api',
        '--paginate',
        `repos/${repository}/commits/${sha}/check-runs?${PAGE}`,
        '--jq',
        CHECK_FIELDS,
      ]);
      if (out.kind !== 'ok') return false;
      return out.value
        .split('\n')
        .filter((line) => line.trim() !== '')
        .every((line) => line.trim() === DONE_STATUS);
    },
  };
}
