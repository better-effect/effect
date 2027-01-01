import { op } from '@better-effect/kernel';
import { afterSent, TrackerError } from '@better-effect/zf-model';
import type { EndedPull } from '@better-effect/zf-model';
import type { PullRequestPort } from '@better-effect/zf-ports';
import { toListedPull } from './listed-pull-decode.ts';
import type { ListedPull } from './listed-pull-decode.ts';
import { failedLogOf } from './failed-log.ts';
import { graphFirstPull } from './pull-read.ts';
import { githubReviewThreads } from './github-review-threads.ts';
import { BODY_FILE, ghTools, numberAtEnd, recovering, restIDOf, trimmed } from './gh-tools.ts';
import type { GhContext } from './gh-tools.ts';
import { decodeAll, toPullLabels, toThreadID, unreadable } from './tracker-decode.ts';

export const FAILED_LOG_LINES = 400;
export const OPEN_OWN_FILTER = '[.[] | select(.isCrossRepository == false)][0].number';
const ENDED_FILTER =
  '.[] | select(.head.repo.full_name == .base.repo.full_name) | {number, baseBranch: .base.ref, state: (if .merged_at != null then "MERGED" elif .state == "closed" then "CLOSED" else "OPEN" end), closedAt: .closed_at, mergedAt: .merged_at, headRepository: .head.repo.full_name, author: .user.login, association: .author_association}';

function ownerOf(repository: string): string {
  return repository.split('/')[0] ?? repository;
}

function endedOf(listed: readonly ListedPull[], repository: string): EndedPull | undefined {
  const own = listed.filter((row) => row.headRepository.toLowerCase() === repository.toLowerCase());
  if (own.some((row) => row.state === 'open')) return undefined;
  const newest = own
    .filter((row) => row.trusted)
    .toSorted((a, b) => b.number - a.number)
    .at(0);
  if (newest === undefined || newest.state === 'open') return undefined;
  return {
    ...(newest.baseBranch === undefined ? {} : { baseBranch: newest.baseBranch }),
    number: newest.number,
    state: newest.state,
    closedAt: newest.closedAt,
    headRepository: newest.headRepository,
    crossRepository: false,
    ...(newest.mergedAt === undefined ? {} : { mergedAt: newest.mergedAt }),
  };
}
const THREADS_FILTER =
  '.data.repository.pullRequest.reviewThreads.nodes[]|select(.isResolved==false)|{id}';

function threadsQuery(owner: string, name: string, pr: number): string {
  return `query($endCursor:String){repository(owner:"${owner}",name:"${name}"){pullRequest(number:${String(pr)}){reviewThreads(first:100,after:$endCursor){nodes{id isResolved} pageInfo{hasNextPage endCursor}}}}}`;
}

function headMoved(pr: number, head: string, found: string): TrackerError {
  return new TrackerError({
    message: `the head of PR #${String(pr)} is ${found}, not the checked ${head}: nothing was re-run`,
    class: 'stale',
    status: undefined,
    write: false,
  });
}

export function githubPullRequests(context: GhContext): PullRequestPort {
  const { repository, trust } = context;
  const { api, owner, name, read, call, withBody, done, decoded, rows, commentsOf, headOf } =
    ghTools(context);
  const pull = graphFirstPull(context);
  const openPullOf: PullRequestPort['openPullOf'] = (branch) =>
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
            'number,isCrossRepository',
            '--jq',
            OPEN_OWN_FILTER,
          ]),
        ),
      );
      return listed === '' || listed === 'null' ? undefined : Number(listed);
    });
  const endedPullOf: PullRequestPort['endedPullOf'] = (branch) =>
    op<{ errors: TrackerError }>('ended-pull-of')(async (ctx) => {
      const listed = await ctx.use(
        rows(
          'ended pulls',
          [
            'api',
            `${api}/pulls?head=${encodeURIComponent(`${ownerOf(repository)}:${branch}`)}&state=all&per_page=100`,
            '--jq',
            ENDED_FILTER,
          ],
          (lines) => decodeAll(lines, (row) => toListedPull(row, trust)),
        ),
      );
      return endedOf(listed, repository);
    });
  const unresolvedThreads: PullRequestPort['unresolvedThreads'] = (pr) =>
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
  const reviewDecision: PullRequestPort['reviewDecision'] = (pr) =>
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
  const failedLog: PullRequestPort['failedLog'] = (runID) =>
    op<{ errors: TrackerError }>('failed-log')(async (ctx) => {
      const log = await ctx.use(
        read(['run', 'view', String(runID), '-R', repository, '--log-failed']),
      );
      return failedLogOf(log, FAILED_LOG_LINES);
    });
  const openPull: PullRequestPort['openPull'] = (input) =>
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
  const rerunVerdict: PullRequestPort['rerunVerdict'] = (pr, head) =>
    op<{ errors: TrackerError }>('rerun-verdict')(async (ctx) => {
      const found = await ctx.use(headOf(pr));
      if (found !== head) return ctx.fail(headMoved(pr, head, found));
      const listed = await ctx.use(
        read([
          'run',
          'list',
          '-R',
          repository,
          '--workflow',
          'ci.yml',
          '--commit',
          head,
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

  const pullLabels: PullRequestPort['pullLabels'] = (pr) =>
    decoded('pull labels', ['api', `${api}/issues/${String(pr)}`], toPullLabels);
  const labelPull: PullRequestPort['labelPull'] = (pr, change) =>
    op<{ errors: TrackerError }>('label-pull')(async (ctx) => {
      const labels = `${api}/issues/${String(pr)}/labels`;
      if (change.add.length > 0) {
        const values = change.add.flatMap((label) => ['-f', `labels[]=${label}`]);
        await ctx.use(call(['api', '-X', 'POST', labels, ...values]));
      }
      let sent = change.add.length > 0;
      for (const label of change.remove) {
        const removal = recovering(
          call(['api', '-X', 'DELETE', `${labels}/${encodeURIComponent(label)}`]),
          undefined,
          (error) => (error.status === 404 ? { value: undefined } : undefined),
        );
        await ctx.use(sent ? afterSent(removal) : removal);
        sent = true;
      }
    });

  return {
    ...githubReviewThreads(context),
    pull,
    pullLabels,
    labelPull,
    openPullOf,
    endedPullOf,
    unresolvedThreads,
    reviewDecision,
    failedLog,
    openPull,
    rerunVerdict,
    pullComments: (pr) => commentsOf(pr, undefined),
    markReady: (pr) => done(call(['pr', 'ready', String(pr), '-R', repository])),
    closePull: (pr) => done(call(['pr', 'close', String(pr), '-R', repository])),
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
