import { asResult, causeOf, err, op, panic } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { parseJson } from '@better-effect/tools-io';
import { isRecord } from '@better-effect/kernel/guards';
import { TrackerError } from '@better-effect/zf-model/internal/errors.ts';
import type { TrackerPort } from '@better-effect/zf-ports/internal/tracker.ts';
import { numberField, textField, unreadable } from './tracker-decode.ts';

export const BODY_FILE = '{body-file}';

export interface GhRunOptions {
  readonly write: boolean;
  readonly body?: string;
}
export type GhRun = (args: readonly string[], options: GhRunOptions) => Op<string, TrackerError>;

export type WriteNames =
  | 'createRef'
  | 'deleteRef'
  | 'postComment'
  | 'editComment'
  | 'deleteComment'
  | 'assign'
  | 'swapLabel'
  | 'addLabel'
  | 'removeLabel'
  | 'editIssueBody'
  | 'openPull'
  | 'markReady'
  | 'editPullBody'
  | 'postReview'
  | 'setVerdictStatus'
  | 'fileIssue'
  | 'addSubIssue'
  | 'addDependency'
  | 'removeDependency'
  | 'closeIssue'
  | 'queuePull'
  | 'enqueuePull'
  | 'updateBranch'
  | 'rerunVerdict'
  | 'rerunFailedJobs'
  | 'dismissReview';

const ALREADY_TAKEN = 'already been taken';
const CYCLE_TEXT: Readonly<RegExp> = Object.freeze(/circular|cycle/iu);
const NUMBER_AT_END: Readonly<RegExp> = Object.freeze(/\/(\d+)\s*$/u);
const ENQUEUE_MUTATION =
  'mutation($id:ID!,$sha:GitObjectID!){enqueuePullRequest(input:{pullRequestId:$id,expectedHeadOid:$sha}){mergeQueueEntry{state}}}';

interface Recovered<A> {
  readonly value: A;
}

function recovering<A, B>(
  made: Op<unknown, TrackerError>,
  value: A,
  recover: (error: TrackerError) => Recovered<B> | undefined,
): Op<A | B, TrackerError> {
  return op<{ errors: TrackerError }>('tracker-recover')(async (ctx) => {
    const result = await ctx.use(asResult(made));
    if (result.kind === 'ok') return value;
    if (result.kind !== 'failure') return panic(causeOf(result));
    const saved = recover(result.error);
    return saved === undefined ? ctx.fail(result.error) : saved.value;
  });
}

function refused(message: string): Op<string, TrackerError> {
  const failure = new TrackerError({
    message,
    class: 'invalid-transition',
    status: undefined,
    write: true,
  });
  return async () => Promise.resolve(err(failure));
}

function refOf(ref: string): string {
  return ref.startsWith('refs/') ? ref : `refs/heads/${ref}`;
}

function numberAtEnd(output: string): number | undefined {
  const found = NUMBER_AT_END.exec(output.trim())?.[1];
  return found === undefined ? undefined : Number(found);
}

function restIDOf(output: string): number | undefined {
  const value = Number(output.trim());
  return Number.isInteger(value) && value > 0 ? value : undefined;
}

export function trackerWrites(run: GhRun, repository: string): Pick<TrackerPort, WriteNames> {
  const api = `repos/${repository}`;
  const call = (args: readonly string[]): Op<string, TrackerError> => run(args, { write: true });
  const read = (args: readonly string[]): Op<string, TrackerError> => run(args, { write: false });
  const withBody = (args: readonly string[], body: string): Op<string, TrackerError> =>
    run(args, { write: true, body });
  const done = (made: Op<string, TrackerError>): Op<void, TrackerError> =>
    op<{ errors: TrackerError }>('tracker-write')(async (ctx) => {
      await ctx.use(made);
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
  const headOf = (pr: number): Op<string, TrackerError> =>
    op<{ errors: TrackerError }>('head-of')(async (ctx) => {
      const sha = (
        await ctx.use(read(['api', `${api}/pulls/${String(pr)}`, '--jq', '.head.sha']))
      ).trim();
      return sha === '' ? ctx.fail(unreadable(`head of pull ${String(pr)}`, true)) : sha;
    });
  const createRef: TrackerPort['createRef'] = (ref, sha) =>
    recovering<'created', 'exists'>(
      call(['api', `${api}/git/refs`, '-f', `ref=${refOf(ref)}`, '-f', `sha=${sha}`]),
      'created',
      (error) => (error.status === 422 ? { value: 'exists' } : undefined),
    );
  const deleteRef: TrackerPort['deleteRef'] = (ref) =>
    recovering<'deleted', 'gone'>(
      call(['api', '-X', 'DELETE', `${api}/git/${refOf(ref)}`]),
      'deleted',
      (error) => (error.status === 422 ? { value: 'gone' } : undefined),
    );
  const postComment: TrackerPort['postComment'] = (n, body) =>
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
  const openPull: TrackerPort['openPull'] = (input) =>
    op<{ errors: TrackerError }>('open-pull')(async (ctx) => {
      const flags = input.draft ? ['--draft'] : [];
      const output = await ctx.use(
        withBody(
          [
            'pr',
            'create',
            '-R',
            repository,
            '--head',
            input.branch,
            '--title',
            input.title,
            '--body-file',
            BODY_FILE,
            ...flags,
          ],
          input.body,
        ),
      );
      return numberAtEnd(output) ?? ctx.fail(unreadable('pull request url', true));
    });
  const fileIssue: TrackerPort['fileIssue'] = (input) =>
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
  const queuePull: TrackerPort['queuePull'] = (pr) =>
    op<{ errors: TrackerError }>('queue-pull')(async (ctx) => {
      const sha = await ctx.use(headOf(pr));
      await ctx.use(
        call(['pr', 'merge', String(pr), '-R', repository, '--auto', '--match-head-commit', sha]),
      );
    });
  const enqueuePull: TrackerPort['enqueuePull'] = (pr) =>
    op<{ errors: TrackerError }>('enqueue-pull')(async (ctx) => {
      await ctx.use(call(['pr', 'merge', String(pr), '-R', repository, '--disable-auto']));
      const view = await ctx.use(
        read(['pr', 'view', String(pr), '-R', repository, '--json', 'id,headRefOid']),
      );
      const parsed = parseJson(view);
      const row = parsed.kind === 'ok' && isRecord(parsed.value) ? parsed.value : undefined;
      const id = row === undefined ? undefined : textField(row, 'id');
      const sha = row === undefined ? undefined : textField(row, 'headRefOid');
      if (id === undefined || sha === undefined)
        return ctx.fail(unreadable('pull request id', true));
      await ctx.use(
        call([
          'api',
          'graphql',
          '-f',
          `query=${ENQUEUE_MUTATION}`,
          '-f',
          `id=${id}`,
          '-f',
          `sha=${sha}`,
        ]),
      );
    });
  const rerunVerdict: TrackerPort['rerunVerdict'] = (pr) =>
    op<{ errors: TrackerError }>('rerun-verdict')(async (ctx) => {
      const sha = await ctx.use(headOf(pr));
      const listed = await ctx.use(
        read([
          'run',
          'list',
          '-R',
          repository,
          '--workflow',
          'ci.yml',
          '--commit',
          sha,
          '--limit',
          '1',
          '--json',
          'databaseId',
          '--jq',
          '.[0].databaseId',
        ]),
      );
      const runID = restIDOf(listed) ?? ctx.fail(unreadable('ci run of the head', true));
      await ctx.use(call(['run', 'rerun', String(runID), '-R', repository, '--failed']));
    });

  return {
    createRef,
    deleteRef,
    postComment,
    openPull,
    fileIssue,
    queuePull,
    enqueuePull,
    rerunVerdict,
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
    markReady: (pr) => done(call(['pr', 'ready', String(pr), '-R', repository])),
    editPullBody: (pr, body) =>
      done(withBody(['pr', 'edit', String(pr), '-R', repository, '--body-file', BODY_FILE], body)),
    postReview: (pr, reviewJSON) =>
      done(
        withBody(['api', `${api}/pulls/${String(pr)}/reviews`, '--input', BODY_FILE], reviewJSON),
      ),
    setVerdictStatus: (sha, state, description) =>
      done(
        call([
          'api',
          `${api}/statuses/${sha}`,
          '-f',
          `state=${state}`,
          '-f',
          'context=review/verdict',
          '-f',
          `description=${description}`,
        ]),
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
    addDependency: (n, blocker) =>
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
      }),
    removeDependency: (n, blocker) =>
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
      }),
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
    updateBranch: (pr) =>
      done(call(['api', '-X', 'PUT', `${api}/pulls/${String(pr)}/update-branch`])),
    rerunFailedJobs: (runID) =>
      done(call(['run', 'rerun', String(runID), '-R', repository, '--failed'])),
    dismissReview: (pr, review, message) =>
      done(
        call([
          'api',
          '-X',
          'PUT',
          `${api}/pulls/${String(pr)}/reviews/${String(review)}/dismissals`,
          '-f',
          'event=DISMISS',
          '-f',
          `message=${message}`,
        ]),
      ),
  };
}
