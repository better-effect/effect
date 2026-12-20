import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { parseJson } from '@better-effect/tools-io';
import type { TrackerError } from '@better-effect/zf-model/internal/errors.ts';
import type { Command } from '@better-effect/zf-model/internal/model.ts';
import type { TrackerComment } from '@better-effect/zf-model/internal/documents.ts';
import type { Exec } from '@better-effect/zf-ports/internal/exec.ts';
import type { TrackerPort } from '@better-effect/zf-ports/internal/tracker.ts';
import {
  decodeAll,
  linesOf,
  toBlocker,
  toChecks,
  toStatuses,
  toComment,
  toCommit,
  toIssue,
  toIssueRef,
  toPull,
  toQueueState,
  toReview,
  toThreadID,
  unreadable,
} from './tracker-decode.ts';
import { modelOfMessage } from '@better-effect/zf-model/internal/commit-model.ts';
import { runnerOf } from './tracker-run.ts';
import { trackerWrites } from './tracker-writes.ts';

export const TRACKER_LIMIT_MS = 60_000;
export const FAILED_LOG_LINES = 400;
export const QUESTION_WINDOW_MS = 3 * 24 * 60 * 60 * 1000;
const questionNumber = (): RegExp => /\bQ(\d+)/gu;
const QUESTION_COMMENTS =
  '.[] | select(.body | startswith("QUESTION") or startswith("## Q")) | .body';
const QUEUE_QUERY =
  'query($o:String!,$r:String!,$n:Int!){repository(owner:$o,name:$r){pullRequest(number:$n){state headRefOid mergeQueueEntry{state} timelineItems(last:50,itemTypes:[ADDED_TO_MERGE_QUEUE_EVENT,REMOVED_FROM_MERGE_QUEUE_EVENT]){nodes{__typename ... on AddedToMergeQueueEvent{createdAt} ... on RemovedFromMergeQueueEvent{createdAt reason beforeCommit{oid}}}}}}}';

const THREADS_FILTER =
  '.data.repository.pullRequest.reviewThreads.nodes[]|select(.isResolved==false)|{id}';

function threadsQuery(owner: string, name: string, pr: number): string {
  return `query($endCursor:String){repository(owner:"${owner}",name:"${name}"){pullRequest(number:${String(pr)}){reviewThreads(first:100,after:$endCursor){nodes{id isResolved} pageInfo{hasNextPage endCursor}}}}}`;
}

export interface TrackerInput {
  readonly repository: string;
  readonly command: Command;
  readonly git: Command;
  readonly mainClone: string;
  readonly bodyFolder: string;
  readonly exec: Exec;
  readonly timeout?: number;
}

function paged(path: string, filter: string): readonly string[] {
  return ['api', '--paginate', path, '--jq', filter];
}

function trimmed(output: string): string {
  return output.trim();
}

function claimsOf(output: string): readonly string[] {
  return output
    .split('\n')
    .map((line) => line.split('\t')[1]?.trim() ?? '')
    .filter((ref) => ref !== '');
}

export function trackerPort(input: TrackerInput): TrackerPort {
  const { repository } = input;
  const timeout = input.timeout ?? TRACKER_LIMIT_MS;
  const common = { bodyFolder: input.bodyFolder, exec: input.exec, timeout };
  const gh = runnerOf({ command: input.command, ...common });
  const git = runnerOf({ command: input.git, ...common });
  const api = `repos/${repository}`;
  const [owner = '', name = ''] = repository.split('/');
  const read = (args: readonly string[]): Op<string, TrackerError> => gh(args, { write: false });
  const text = (what: string, args: readonly string[]): Op<string, TrackerError> =>
    op<{ errors: TrackerError }>('tracker-text')(async (ctx) => {
      const value = trimmed(await ctx.use(read(args)));
      return value === '' ? ctx.fail(unreadable(what, false)) : value;
    });
  const decoded = <A>(
    what: string,
    args: readonly string[],
    decode: (value: unknown) => A | undefined,
  ): Op<A, TrackerError> =>
    op<{ errors: TrackerError }>('tracker-read')(async (ctx) => {
      const parsed = parseJson(await ctx.use(read(args)));
      const value = parsed.kind === 'ok' ? decode(parsed.value) : undefined;
      return value === undefined ? ctx.fail(unreadable(what, false)) : value;
    });
  const rows = <A>(
    what: string,
    args: readonly string[],
    decode: (lines: readonly unknown[]) => readonly A[] | undefined,
  ): Op<readonly A[], TrackerError> =>
    op<{ errors: TrackerError }>('tracker-rows')(async (ctx) => {
      const lines = linesOf(await ctx.use(read(args)));
      const value = lines === undefined ? undefined : decode(lines);
      return value ?? ctx.fail(unreadable(what, false));
    });
  const pagedRows = <A>(
    what: string,
    path: string,
    decode: (lines: readonly unknown[]) => readonly A[] | undefined,
    filter = '.[]',
  ): Op<readonly A[], TrackerError> => rows(what, paged(path, filter), decode);
  const commentsOf = (
    n: number,
    since: string | undefined,
  ): Op<readonly TrackerComment[], TrackerError> => {
    const from = since === undefined ? '' : `since=${since}&`;
    const path = `${api}/issues/${String(n)}/comments?${from}per_page=100`;
    return pagedRows('comments', path, (lines) => decodeAll(lines, toComment));
  };
  const pull: TrackerPort['pull'] = (n) =>
    op<{ errors: TrackerError }>('pull')(async (ctx) => {
      const base = await ctx.use(decoded('pull', ['api', `${api}/pulls/${String(n)}`], toPull));
      const checks = await ctx.use(
        pagedRows(
          'checks',
          `${api}/commits/${base.headSha}/check-runs?per_page=100`,
          toChecks,
          '.check_runs[]',
        ),
      );
      const statuses = await ctx.use(
        pagedRows(
          'commit statuses',
          `${api}/commits/${base.headSha}/status?per_page=100`,
          toStatuses,
          '.statuses[]',
        ),
      );
      const reviews = await ctx.use(
        pagedRows('reviews', `${api}/pulls/${String(n)}/reviews?per_page=100`, (lines) =>
          decodeAll(lines, toReview),
        ),
      );
      const reviewComments = await ctx.use(
        pagedRows('review comments', `${api}/pulls/${String(n)}/comments?per_page=100`, (lines) =>
          decodeAll(lines, toComment),
        ),
      );
      const commits = await ctx.use(
        settle(
          pagedRows(
            'commits',
            `${api}/pulls/${String(n)}/commits?per_page=100`,
            (lines) => decodeAll(lines, toCommit),
            '.[] | {message: .commit.message, parents: (.parents | length)}',
          ),
        ),
      );
      const newest =
        commits.kind === 'ok' ? commits.value.findLast((commit) => !commit.merge) : undefined;
      const workModel = newest === undefined ? undefined : modelOfMessage(newest.message);
      return {
        ...base,
        checks: [...checks, ...statuses],
        reviews,
        reviewComments,
        ...(workModel === undefined ? {} : { workModel }),
      };
    });
  const openPullOf: TrackerPort['openPullOf'] = (branch) =>
    op<{ errors: TrackerError }>('open-pull-of')(async (ctx) => {
      const listed = trimmed(
        await ctx.use(
          read([
            'pr',
            'list',
            '-R',
            repository,
            '--head',
            branch,
            '--state',
            'open',
            '--json',
            'number',
            '--jq',
            '.[0].number',
          ]),
        ),
      );
      return listed === '' || listed === 'null' ? undefined : Number(listed);
    });
  const unresolvedThreads: TrackerPort['unresolvedThreads'] = (pr) =>
    op<{ errors: TrackerError }>('unresolved-threads')(async (ctx) => {
      const found = await ctx.use(
        rows(
          'review threads',
          [
            'api',
            'graphql',
            '--paginate',
            '-f',
            `query=${threadsQuery(owner, name, pr)}`,
            '--jq',
            THREADS_FILTER,
          ],
          (lines) => decodeAll(lines, toThreadID),
        ),
      );
      return found.length;
    });
  const reviewDecision: TrackerPort['reviewDecision'] = (pr) =>
    op<{ errors: TrackerError }>('review-decision')(async (ctx) => {
      const decision = trimmed(
        await ctx.use(
          read([
            'pr',
            'view',
            String(pr),
            '-R',
            repository,
            '--json',
            'reviewDecision',
            '--jq',
            '.reviewDecision',
          ]),
        ),
      );
      return decision === 'null' ? '' : decision;
    });
  const newestQuestion: TrackerPort['newestQuestion'] = (queue) =>
    op<{ errors: TrackerError }>('newest-question')(async (ctx) => {
      const since = new Date(ctx.now() - QUESTION_WINDOW_MS).toISOString().replace(/\.\d+Z$/u, 'Z');
      const queueText = await ctx.use(
        read(['issue', 'view', String(queue), '-R', repository, '--json', 'body', '-q', '.body']),
      );
      const titles = await ctx.use(
        read([
          'issue',
          'list',
          '-R',
          repository,
          '--state',
          'all',
          '--label',
          'kind:decision',
          '--limit',
          '100',
          '--json',
          'title',
          '-q',
          '.[].title',
        ]),
      );
      const comments = await ctx.use(
        read([
          'api',
          '--paginate',
          `${api}/issues/comments?since=${since}&per_page=100`,
          '--jq',
          QUESTION_COMMENTS,
        ]),
      );
      const numbers = [queueText, titles, comments].flatMap((output) =>
        Array.from(output.matchAll(questionNumber()), (match) => Number(match[1])),
      );
      return Math.max(0, ...numbers);
    });
  const sweepLog: TrackerPort['sweepLog'] = () =>
    op<{ errors: TrackerError }>('sweep-log')(async (ctx) => {
      const listed = trimmed(
        await ctx.use(
          read([
            'issue',
            'list',
            '-R',
            repository,
            '--state',
            'open',
            '--label',
            'kind:sweep-log',
            '--limit',
            '1',
            '--json',
            'number',
            '--jq',
            '.[0].number',
          ]),
        ),
      );
      if (listed === '' || listed === 'null') return undefined;
      const number = Number(listed);
      return Number.isInteger(number) ? { number } : ctx.fail(unreadable('sweep log', false));
    });
  const failedLog: TrackerPort['failedLog'] = (runID) =>
    op<{ errors: TrackerError }>('failed-log')(async (ctx) => {
      const log = await ctx.use(
        read(['run', 'view', String(runID), '-R', repository, '--log-failed']),
      );
      return log.split('\n').slice(-FAILED_LOG_LINES).join('\n');
    });

  return {
    ...trackerWrites(gh, repository),
    login: () => text('login', ['api', 'user', '--jq', '.login']),
    canWrite: () =>
      op<{ errors: TrackerError }>('can-write')(
        async (ctx) =>
          trimmed(await ctx.use(read(['api', api, '--jq', '.permissions.push']))) === 'true',
      ),
    issue: (n) => decoded('issue', ['api', `${api}/issues/${String(n)}`], toIssue),
    comments: commentsOf,
    pullComments: (pr) => commentsOf(pr, undefined),
    pull,
    openPullOf,
    queueState: (pr) =>
      decoded(
        'queue state',
        [
          'api',
          'graphql',
          '-f',
          `query=${QUEUE_QUERY}`,
          '-f',
          `o=${owner}`,
          '-f',
          `r=${name}`,
          '-F',
          `n=${String(pr)}`,
          '--jq',
          '.data.repository.pullRequest',
        ],
        toQueueState,
      ),
    unresolvedThreads,
    reviewDecision,
    newestQuestion,
    dependencies: (n) =>
      pagedRows(
        'dependencies',
        `${api}/issues/${String(n)}/dependencies/blocked_by`,
        (lines) => decodeAll(lines, toBlocker),
        '.[] | {number, state, labels: [.labels[].name]}',
      ),
    claimRefs: () =>
      op<{ errors: TrackerError }>('claim-refs')(async (ctx) =>
        claimsOf(
          await ctx.use(
            git(['-C', input.mainClone, 'ls-remote', 'origin', 'refs/heads/claim/*'], {
              write: false,
            }),
          ),
        ),
      ),
    sweepLog,
    search: (query) =>
      rows(
        'search',
        [
          'issue',
          'list',
          '-R',
          repository,
          '--state',
          'open',
          '--search',
          `${query} in:title,body`,
          '--limit',
          '20',
          '--json',
          'number,title,state,labels',
          '--jq',
          '.[]',
        ],
        (lines) => decodeAll(lines, toIssueRef),
      ),
    failedLog,
  };
}
