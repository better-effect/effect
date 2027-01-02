import { BLOCKER_ROWS } from './gh-project.ts';
import { labelTimesOf } from './label-time.ts';
import { subIssueReads } from './github-sub-issues.ts';
import { err, op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import { recordOfJSON } from '@better-effect/tools-io';
import { botsOf } from '@better-effect/tools-pick';
import { attempt, TrackerError } from '@better-effect/zf-model';
import type { CreatedIssue } from '@better-effect/zf-model';
import type { IssueTrackerPort } from '@better-effect/zf-ports';
import { toIssueStanding } from './author-decode.ts';
import {
  BODY_FILE,
  COMMENT_PAGE,
  ghTools,
  numberAtEnd,
  recovering,
  restIDOf,
  trimmed,
} from './gh-tools.ts';
import type { GhContext } from './gh-tools.ts';
import { toComment } from './author-decode.ts';
import { labelledIssuesOf } from './github-labelled-issues.ts';
import { newestQuestionOf } from './newest-question.ts';
import { searchArgsOf } from './search-args.ts';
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
  const { repository } = context;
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
  const readLogin = (): Op<string, TrackerError> =>
    text('login', ['api', 'user', '--jq', '.login']);
  let ownLogin: string | undefined;
  const assignByRest = (n: number): Op<void, TrackerError> =>
    op<{ errors: TrackerError }>('assign-by-rest')(async (ctx) => {
      const who = context.actor?.() ?? ownLogin ?? (await ctx.use(readLogin()));
      ownLogin = who;
      const field = `assignees[]=${who}`;
      await ctx.use(call(['api', `${api}/issues/${String(n)}/assignees`, '-f', field]));
    });
  const issueEdit = (n: number, flags: readonly string[]): Op<void, TrackerError> =>
    done(call(['issue', 'edit', String(n), '-R', repository, ...flags]));
  const idOf = (n: number): Op<number, TrackerError> =>
    op<{ errors: TrackerError }>('rest-id-of')(async (ctx) => {
      const id = restIDOf(
        await ctx.use(read(['api', `${api}/issues/${String(n)}`, '--jq', '.id'])),
      );
      return id ?? ctx.fail(unreadable(`id of issue ${String(n)}`, true));
    });
  const newestQuestion = newestQuestionOf(context, { api, read, rows });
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
      const row = recordOfJSON(output);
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
          input.linkFollows === true ? 1 : 0,
        ),
      );
      const number = numberAtEnd(output);
      if (number !== undefined) return { number };
      return ctx.fail(
        new TrackerError({
          message: 'unreadable gh output: issue url',
          class: 'ambiguous-write',
          status: undefined,
          write: true,
        }),
      );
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
  const hasSubIssue = (parent: number, childRestID: number): Op<boolean, TrackerError> =>
    op<{ errors: TrackerError }>('has-sub-issue')(async (ctx) => {
      const listed = await ctx.use(
        pagedRows(
          'sub-issues',
          `${api}/issues/${String(parent)}/sub_issues?per_page=100`,
          (lines) =>
            decodeAll(lines, (row) => (isRecord(row) ? numberField(row, 'id') : undefined)),
          '.[] | {id}',
        ),
      );
      return listed.includes(childRestID);
    });
  const addSubIssue: IssueTrackerPort['addSubIssue'] = (parent, childRestID) =>
    op<{ errors: TrackerError }>('add-sub-issue')(async (ctx) => {
      const sent = await ctx.use(
        attempt(
          call([
            'api',
            `${api}/issues/${String(parent)}/sub_issues`,
            '-F',
            `sub_issue_id=${String(childRestID)}`,
          ]),
        ),
      );
      if (sent.kind === 'ok') return;
      if (sent.error.class !== 'invalid-transition') return ctx.fail(sent.error);
      const there = await ctx.use(attempt(hasSubIssue(parent, childRestID)));
      if (there.kind !== 'ok' || !there.value) return ctx.fail(sent.error);
    });
  const createdBy: IssueTrackerPort['issuesCreatedBy'] = (creator, since) =>
    pagedRows(
      'created issues',
      `${api}/issues?creator=${encodeURIComponent(creator)}&since=${encodeURIComponent(since)}&state=all&per_page=100`,
      (lines) =>
        decodeAll(lines, toCreatedIssue)?.filter(
          (issue) => Date.parse(issue.createdAt) >= Date.parse(since),
        ),
      CREATED_FILTER,
    );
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
    login: readLogin,
    canWrite: () =>
      op<{ errors: TrackerError }>('can-write')(
        async (ctx) =>
          trimmed(await ctx.use(read(['api', api, '--jq', '.permissions.push']))) === 'true',
      ),
    issueStanding: (n) =>
      decoded('issue standing', ['api', `${api}/issues/${String(n)}`], (row) =>
        toIssueStanding(row, context.trust),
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
    parentIssue: (n) =>
      decoded<number | null>(
        'issue parent',
        [
          'api',
          'graphql',
          '-f',
          'query=query($o:String!,$r:String!,$n:Int!){repository(owner:$o,name:$r){issue(number:$n){number parent{number}}}}',
          '-f',
          `o=${owner}`,
          '-f',
          `r=${name}`,
          '-F',
          `n=${String(n)}`,
          '--jq',
          '.data.repository.issue',
        ],
        (row) => {
          if (!isRecord(row) || row['number'] !== n) return undefined;
          const parent = row['parent'];
          if (parent === null) return null;
          return isRecord(parent) ? numberField(parent, 'number') : undefined;
        },
      ),
    dependents: (n) =>
      pagedRows(
        'dependents',
        `${api}/issues/${String(n)}/dependencies/blocking?per_page=${String(COMMENT_PAGE)}`,
        (lines) => decodeAll(lines, toBlocker),
        '.[] | {number, state, labels: [.labels[].name]}',
        COMMENT_PAGE,
      ),
    dependencies: (n) =>
      pagedRows(
        'dependencies',
        `${api}/issues/${String(n)}/dependencies/blocked_by?per_page=${String(COMMENT_PAGE)}`,
        (lines) => decodeAll(lines, toBlocker),
        BLOCKER_ROWS,
        COMMENT_PAGE,
      ),
    issuesWithLabel: labelledIssuesOf(context),
    labelTimes: labelTimesOf(ghTools(context)),
    changedComments: (since) =>
      pagedRows(
        'changed-comments',
        `${api}/issues/comments?sort=updated&direction=desc&since=${encodeURIComponent(since)}&per_page=${String(COMMENT_PAGE)}`,
        (lines) => decodeAll(lines, (row) => toComment(row, context.trust)),
      ),
    issuesCreatedBy: (login, since) =>
      op<{ errors: TrackerError }>('issues-created-by')(async (ctx) => {
        const found: CreatedIssue[] = [];
        for (const creator of [login, ...botsOf(login, context.trust)]) {
          found.push(...(await ctx.use(createdBy(creator, since))));
        }
        return found;
      }),
    search: (query) =>
      rows('search', searchArgsOf(repository, query), (lines) => decodeAll(lines, toIssueRef)),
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
    assign: (n) =>
      context.restAssign === true
        ? assignByRest(n)
        : issueEdit(n, ['--add-assignee', context.actor?.() ?? '@me']),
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
    addSubIssue,
    ...subIssueReads(context),
    closeIssue: (n, reason) =>
      done(call(['issue', 'close', String(n), '-R', repository, '--reason', reason])),
  };
}
