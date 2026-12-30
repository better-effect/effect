import { all } from '@better-effect/core';
import { op, settle } from '@better-effect/kernel';
import type { TrackerError } from '@better-effect/zf-model';
import type { PullRequestPort } from '@better-effect/zf-ports';
import { toComment, toReview } from './author-decode.ts';
import { COMMENT_PAGE, ghTools } from './gh-tools.ts';
import type { GhContext } from './gh-tools.ts';
import { graphPullOf, pullQuery, workModelOf } from './pull-graph.ts';
import { decodeAll, toChecks, toCommit, toPull, toStatuses } from './tracker-decode.ts';
import type { WorkCommit } from './tracker-decode.ts';

export const REST_COMMITS_CAP = 250;

export function cutCommits(
  commits: readonly WorkCommit[] | undefined,
): readonly WorkCommit[] | undefined {
  return commits === undefined || commits.length >= REST_COMMITS_CAP ? undefined : commits;
}

export function restPull(context: GhContext): PullRequestPort['pull'] {
  const { trust } = context;
  const { api, decoded, pagedRows } = ghTools(context);
  return (n) =>
    op<{ errors: TrackerError }>('pull')(async (ctx) => {
      const [base, reviews, reviewComments, commits] = await ctx.use(
        all([
          decoded('pull', ['api', `${api}/pulls/${String(n)}`], (row) => toPull(row, trust)),
          pagedRows(
            'reviews',
            `${api}/pulls/${String(n)}/reviews?per_page=100`,
            (lines) => decodeAll(lines, (row) => toReview(row, trust)),
            '.[]',
            COMMENT_PAGE,
          ),
          pagedRows(
            'review comments',
            `${api}/pulls/${String(n)}/comments?per_page=100`,
            (lines) => decodeAll(lines, (row) => toComment(row, trust)),
            '.[]',
            COMMENT_PAGE,
          ),
          settle(
            pagedRows(
              'commits',
              `${api}/pulls/${String(n)}/commits?per_page=100`,
              (lines) => decodeAll(lines, toCommit),
              '.[] | {message: .commit.message, parents: (.parents | length)}',
              COMMENT_PAGE,
            ),
          ),
        ]),
      );
      const [checks, statuses] = await ctx.use(
        all([
          pagedRows(
            'checks',
            `${api}/commits/${base.headSha}/check-runs?per_page=100`,
            toChecks,
            '.check_runs[]',
            COMMENT_PAGE,
          ),
          pagedRows(
            'commit statuses',
            `${api}/commits/${base.headSha}/status?per_page=100`,
            toStatuses,
            '.statuses[]',
            COMMENT_PAGE,
          ),
        ]),
      );
      const workModel = workModelOf(cutCommits(commits.kind === 'ok' ? commits.value : undefined));
      return {
        ...base,
        checks: [...checks, ...statuses],
        reviews,
        reviewComments,
        ...(workModel === undefined ? {} : { workModel }),
      };
    });
}

export function graphFirstPull(context: GhContext): PullRequestPort['pull'] {
  const { owner, name } = ghTools(context);
  const rest = restPull(context);
  return (n) =>
    op<{ errors: TrackerError }>('pull-graph')(async (ctx) => {
      const args = ['api', 'graphql', '-f', `query=${pullQuery(n)}`, '-f', `o=${owner}`];
      const tried = await ctx.use(
        settle(context.run([...args, '-f', `r=${name}`], { write: false, partial: true })),
      );
      const pull = tried.kind === 'ok' ? graphPullOf(tried.value, context.trust) : undefined;
      return pull?.number === n ? pull : ctx.use(rest(n));
    });
}
