import { err, op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import { TrackerError } from '@better-effect/zf-model';
import type { IssueTrackerPort } from '@better-effect/zf-ports';
import { toComment } from './author-decode.ts';
import { BODY_FILE, ghTools, numberAtEnd, recovering, restIDOf, trimmed } from './gh-tools.ts';
import type { GhContext } from './gh-tools.ts';
import {
  decodeAll,
  numberField,
  textField,
  toBlocker,
  toBodyHistory,
  toCreatedIssue,
  toIssue,
  toIssueRef,
  unreadable,
} from './tracker-decode.ts';

export const QUESTION_WINDOW_MS = 3 * 24 * 60 * 60 * 1000;
const questionNumber = (): RegExp => /\bQ(\d+)/gu;
const QUESTION_COMMENTS =
  '.[] | select(.body | startswith("QUESTION") or startswith("ANSWER") or startswith("## Q"))';
const HISTORY_QUERY =
  'query($o:String!,$r:String!,$n:Int!){repository(owner:$o,name:$r){issue(number:$n){newest:userContentEdits(first:30){totalCount nodes{id editedAt diff}} oldest:userContentEdits(last:1){nodes{id editedAt diff}}}}}';
const HISTORY_FILTER =
  '.data.repository.issue | {totalCount: (.newest.totalCount // 0), edits: (((.newest.nodes // []) + (.oldest.nodes // [])) | unique_by(.id) | sort_by(.editedAt) | map({editedAt, text: (.diff // "")}))}';
const CREATED_FILTER =
  '.[] | select(.pull_request == null) | {number, title, state, body, created_at}';
const ALREADY_TAKEN = 'already been taken';
const CYCLE_TEXT: Readonly<RegExp> = Object.freeze(/circular|cycle/iu);

function refused(message: string): Op<string, TrackerError> {
  const failure = new TrackerError({
    message,
    class: 'invalid-transition',
    status: undefined,
    write: true,
  });
  return async () => Promise.resolve(err(failure));
}

function nullable(listed: string): boolean {
  return listed === '' || listed === 'null';
}

export function githubIssues(context: GhContext): IssueTrackerPort {
  const { repository, trust } = context;
  const {
    api,
    owner,
    name,
    read,
    call,
    withBody,
    done,
    text,
    decoded,
    rows,
    pagedRows,
    commentsOf,
  } = ghTools(context);
  const issueEdit = (n: number, flags: readonly string[]): Op<void, TrackerError> =>
    done(call(['issue', 'edit', String(n), '-R', repository, ...flags]));
  const idOf = (n: number): Op<number, TrackerError> =>
    op<{ errors: TrackerError }>('rest-id-of')(async (ctx) => {
      const id = restIDOf(
        await ctx.use(read(['api', `${api}/issues/${String(n)}`, '--jq', '.id'])),
      );
      return id ?? ctx.fail(unreadable(`id of issue ${String(n)}`, true));
    });
  const newestQuestion: IssueTrackerPort['newestQuestion'] = (queue) =>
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
        pagedRows(
          'question comments',
          `${api}/issues/comments?since=${since}&per_page=100`,
          (lines) => decodeAll(lines, (row) => toComment(row, trust)),
          QUESTION_COMMENTS,
        ),
      );
      const trusted = comments.filter((comment) => comment.trusted).map((comment) => comment.body);
      const numbers = [queueText, titles, ...trusted].flatMap((output) =>
        Array.from(output.matchAll(questionNumber()), (match) => Number(match[1])),
      );
      return Math.max(0, ...numbers);
    });
  const sweepLog: IssueTrackerPort['sweepLog'] = () =>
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
      if (nullable(listed)) return undefined;
      const number = Number(listed);
      return Number.isInteger(number) ? { number } : ctx.fail(unreadable('sweep log', false));
    });
  const postComment: IssueTrackerPort['postComment'] = (n, body) =>
    op<{ errors: TrackerError }>('post-comment')(async (ctx) => {
      const output = await ctx.use(
        withBody(
          [
            'api',
            `${api}/issues/${String(n)}/comments`,
            '-F',
            `body=@${BODY_FILE}`,
            '--jq',
            '{id, url: .html_url}',
          ],
          body,
        ),
      );
      const parsed = parseJson(output);
      const row = parsed.kind === 'ok' && isRecord(parsed.value) ? parsed.value : undefined;
      const id = row === undefined ? undefined : numberField(row, 'id');
      const url = row === undefined ? undefined : textField(row, 'url');
      return id === undefined || url === undefined
        ? ctx.fail(unreadable('comment', true))
        : { id, url };
    });
  const fileIssue: IssueTrackerPort['fileIssue'] = (input) =>
    op<{ errors: TrackerError }>('file-issue')(async (ctx) => {
      const output = await ctx.use(
        withBody(
          [
            'issue',
            'create',
            '-R',
            repository,
            '--title',
            input.title,
            '--body-file',
            BODY_FILE,
            '--label',
            input.labels.join(','),
          ],
          input.body,
        ),
      );
      const number = numberAtEnd(output) ?? ctx.fail(unreadable('issue url', true));
      return { number, restId: await ctx.use(idOf(number)) };
    });
  const addDependency: IssueTrackerPort['addDependency'] = (n, blocker) =>
    op<{ errors: TrackerError }>('add-dependency')(async (ctx) => {
      const id = await ctx.use(idOf(blocker));
      return ctx.use(
        recovering<'added', 'exists' | 'cycle'>(
          call([
            'api',
            '-X',
            'POST',
            `${api}/issues/${String(n)}/dependencies/blocked_by`,
            '-F',
            `issue_id=${String(id)}`,
          ]),
          'added',
          (error) => {
            if (error.message.includes(ALREADY_TAKEN)) return { value: 'exists' };
            return CYCLE_TEXT.test(error.message) ? { value: 'cycle' } : undefined;
          },
        ),
      );
    });
  const removeDependency: IssueTrackerPort['removeDependency'] = (n, blocker) =>
    op<{ errors: TrackerError }>('remove-dependency')(async (ctx) => {
      const id = await ctx.use(idOf(blocker));
      await ctx.use(
        call([
          'api',
          '-X',
          'DELETE',
          `${api}/issues/${String(n)}/dependencies/blocked_by/${String(id)}`,
        ]),
      );
    });

  return {
    postComment,
    fileIssue,
    addDependency,
    removeDependency,
    newestQuestion,
    sweepLog,
    login: () => text('login', ['api', 'user', '--jq', '.login']),
    canWrite: () =>
      op<{ errors: TrackerError }>('can-write')(
        async (ctx) =>
          trimmed(await ctx.use(read(['api', api, '--jq', '.permissions.push']))) === 'true',
      ),
    issue: (n) => decoded('issue', ['api', `${api}/issues/${String(n)}`], toIssue),
    comments: commentsOf,
    bodyHistory: (n) =>
      decoded(
        'body history',
        [
          'api',
          'graphql',
          '-f',
          `query=${HISTORY_QUERY}`,
          '-f',
          `o=${owner}`,
          '-f',
          `r=${name}`,
          '-F',
          `n=${String(n)}`,
          '--jq',
          HISTORY_FILTER,
        ],
        toBodyHistory,
      ),
    dependencies: (n) =>
      pagedRows(
        'dependencies',
        `${api}/issues/${String(n)}/dependencies/blocked_by`,
        (lines) => decodeAll(lines, toBlocker),
        '.[] | {number, state, labels: [.labels[].name]}',
      ),
    issuesCreatedBy: (login, since) =>
      pagedRows(
        'created issues',
        `${api}/issues?creator=${encodeURIComponent(login)}&since=${encodeURIComponent(since)}&state=all&per_page=100`,
        (lines) =>
          decodeAll(lines, toCreatedIssue)?.filter(
            (issue) => Date.parse(issue.createdAt) >= Date.parse(since),
          ),
        CREATED_FILTER,
      ),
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
    editComment: (id, body) =>
      done(
        withBody(
          [
            'api',
            '-X',
            'PATCH',
            `${api}/issues/comments/${String(id)}`,
            '-F',
            `body=@${BODY_FILE}`,
          ],
          body,
        ),
      ),
    deleteComment: (id) =>
      done(call(['api', '-X', 'DELETE', `${api}/issues/comments/${String(id)}`])),
    assign: (n) => issueEdit(n, ['--add-assignee', '@me']),
    swapLabel: (n, from, to) =>
      from === to
        ? done(refused('swap-state-label: the old and the new label are the same'))
        : issueEdit(n, ['--remove-label', from, '--add-label', to]),
    addLabel: (n, label) => issueEdit(n, ['--add-label', label]),
    removeLabel: (n, label) => issueEdit(n, ['--remove-label', label]),
    editIssueBody: (n, body) =>
      done(
        withBody(['issue', 'edit', String(n), '-R', repository, '--body-file', BODY_FILE], body),
      ),
    addSubIssue: (parent, childRestID) =>
      done(
        call([
          'api',
          `${api}/issues/${String(parent)}/sub_issues`,
          '-F',
          `sub_issue_id=${String(childRestID)}`,
        ]),
      ),
    closeIssue: (n, reason, comment) =>
      done(
        call([
          'issue',
          'close',
          String(n),
          '-R',
          repository,
          '--reason',
          reason,
          '--comment',
          comment,
        ]),
      ),
  };
}
