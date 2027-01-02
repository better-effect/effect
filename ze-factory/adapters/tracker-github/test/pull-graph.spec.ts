import { describe, expect, it } from '@rstest/core';
import { err, ok } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { NO_TRUSTED_LOGINS } from '@better-effect/tools-pick';
import { TrackerError } from '@better-effect/zf-model';
import type { GhRun } from '../src/gh-tools.ts';
import { graphPullOf, pullQuery, workModelOf } from '../src/pull-graph.ts';
import { REST_COMMITS_CAP, cutCommits, graphFirstPull, restPull } from '../src/pull-read.ts';

const REPOSITORY = 'octo/repo';
const SHA = 'a'.repeat(40);
const URL = 'https://github.com/octo/repo/pull/9';
const BOT = { login: 'copilot-pull-request-reviewer', __typename: 'Bot' };
const WORK = 'fix: a\n\nCo-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>';
const OLD = 'fix: b\n\nCo-Authored-By: Codex <noreply@openai.com>';
const AT = '2026-12-23T17:15:16Z';

function graphRow(patch: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    number: 9,
    title: 'T',
    url: URL,
    body: 'B',
    isDraft: false,
    state: 'OPEN',
    mergeable: 'MERGEABLE',
    mergeStateStatus: 'CLEAN',
    headRefName: 'issue-7',
    headRefOid: SHA,
    headRepository: { nameWithOwner: REPOSITORY },
    author: { login: 'alice', __typename: 'User' },
    authorAssociation: 'OWNER',
    mergedAt: null,
    closedAt: null,
    reviews: {
      totalCount: 1,
      nodes: [
        {
          fullDatabaseId: '6483714161',
          author: BOT,
          authorAssociation: 'CONTRIBUTOR',
          state: 'COMMENTED',
          commit: { oid: SHA },
          body: 'r',
          submittedAt: AT,
          url: `${URL}#pullrequestreview-6483714161`,
          comments: {
            totalCount: 1,
            nodes: [
              {
                fullDatabaseId: '5000000001',
                url: `${URL}#discussion_r5000000001`,
                author: BOT,
                authorAssociation: 'CONTRIBUTOR',
                createdAt: AT,
                updatedAt: AT,
                body: 'c',
              },
            ],
          },
        },
      ],
    },
    recent: {
      nodes: [
        { commit: { message: WORK, parents: { totalCount: 1 } } },
        { commit: { message: 'Merge main', parents: { totalCount: 2 } } },
      ],
    },
    head: {
      nodes: [
        {
          commit: {
            oid: SHA,
            statusCheckRollup: {
              contexts: {
                totalCount: 2,
                nodes: [
                  {
                    __typename: 'StatusContext',
                    context: 'review/verdict',
                    state: 'PENDING',
                    targetUrl: 'https://example.test/v',
                  },
                  {
                    __typename: 'CheckRun',
                    name: 'build',
                    conclusion: 'SUCCESS',
                    status: 'COMPLETED',
                    detailsUrl: 'https://github.com/octo/repo/actions/runs/51/job/158',
                    url: 'https://github.com/octo/repo/runs/158',
                  },
                ],
              },
            },
          },
        },
      ],
    },
    ...patch,
  };
}

function graphAnswer(row: unknown, errors?: unknown): string {
  const data = { repository: { pullRequest: row } };
  return JSON.stringify(errors === undefined ? { data } : { data, errors });
}

const ROLLUP_PATH = Object.freeze([
  'repository',
  'pullRequest',
  'head',
  'nodes',
  0,
  'commit',
  'statusCheckRollup',
]);

function headWith(rollup: unknown): Record<string, unknown> {
  return { head: { nodes: [{ commit: { oid: SHA, statusCheckRollup: rollup } }] } };
}

function contextsOf(nodes: readonly unknown[]): Record<string, unknown> {
  return headWith({ contexts: { totalCount: nodes.length, nodes } });
}

const REST: Readonly<Record<string, string>> = Object.freeze({
  pull: JSON.stringify({
    number: 9,
    title: 'T',
    html_url: URL,
    body: 'B',
    draft: false,
    state: 'open',
    merged: false,
    mergeable: true,
    mergeable_state: 'clean',
    head: { ref: 'issue-7', sha: SHA, repo: { full_name: REPOSITORY } },
    user: { login: 'alice' },
    author_association: 'OWNER',
    merged_at: null,
    closed_at: null,
  }),
  reviews: JSON.stringify({
    id: 6_483_714_161,
    user: { login: 'copilot-pull-request-reviewer[bot]' },
    author_association: 'CONTRIBUTOR',
    state: 'COMMENTED',
    commit_id: SHA,
    body: 'r',
    submitted_at: AT,
    html_url: `${URL}#pullrequestreview-6483714161`,
  }),
  'review-comments': JSON.stringify({
    id: 5_000_000_001,
    html_url: `${URL}#discussion_r5000000001`,
    user: { login: 'copilot-pull-request-reviewer[bot]' },
    author_association: 'CONTRIBUTOR',
    created_at: AT,
    updated_at: AT,
    body: 'c',
  }),
  commits: [
    JSON.stringify({ message: WORK, parents: 1 }),
    JSON.stringify({ message: 'Merge main', parents: 2 }),
  ].join('\n'),
  checks: JSON.stringify({
    name: 'build',
    conclusion: 'success',
    status: 'completed',
    html_url: 'https://github.com/octo/repo/runs/158',
    details_url: 'https://github.com/octo/repo/actions/runs/51/job/158',
  }),
  statuses: JSON.stringify({
    context: 'review/verdict',
    state: 'pending',
    target_url: 'https://example.test/v',
  }),
});

function restKey(args: readonly string[]): string {
  const path = args.find((arg) => arg.startsWith('repos/')) ?? '';
  if (path.includes('/check-runs')) return 'checks';
  if (path.includes('/status?')) return 'statuses';
  if (path.includes('/reviews?')) return 'reviews';
  if (path.includes('/pulls/9/comments?')) return 'review-comments';
  if (path.includes('/pulls/9/commits?')) return 'commits';
  return 'pull';
}

function runOf(
  graph: string | undefined,
  rest: Readonly<Record<string, string>> = REST,
): { readonly run: GhRun; readonly calls: string[] } {
  const calls: string[] = [];
  const run: GhRun = (args) => async () => {
    const key = args[1] === 'graphql' ? 'graphql' : restKey(args);
    calls.push(key);
    if (key !== 'graphql') return Promise.resolve(ok(rest[key] ?? ''));
    return Promise.resolve(
      graph === undefined
        ? err(new TrackerError({ message: 'down', class: 'outage', status: 502, write: false }))
        : ok(graph),
    );
  };
  return { run, calls };
}

async function settled<A>(operation: Op<A, TrackerError>): Promise<A | string> {
  const result = await operation({});
  return result.kind === 'ok' ? result.value : result.kind;
}

const context = (run: GhRun) => ({ run, repository: REPOSITORY, trust: NO_TRUSTED_LOGINS });

describe('the pull read in one GraphQL query', () => {
  it('[GQP-01] the GraphQL answer maps to the same snapshot as the REST reads of the same pull (valid)', async () => {
    const graph = graphPullOf(graphAnswer(graphRow()), NO_TRUSTED_LOGINS);
    const rest = await settled(restPull(context(runOf(undefined).run))(9));
    expect(typeof rest).not.toBe('string');
    expect(graph).toStrictEqual(rest);
    expect(graph?.workModel).toBeDefined();
  });

  it('[GQP-13] the base branch is the same through GraphQL and REST, and is left out when the answer does not name it (valid, exceptional)', async () => {
    const based: unknown = JSON.parse(REST['pull'] ?? '{}');
    const rest = {
      ...REST,
      pull: JSON.stringify(Object.assign({}, based, { base: { ref: 'release' } })),
    };
    const pull = await settled(restPull(context(runOf(undefined, rest).run))(9));
    const graph = graphPullOf(graphAnswer(graphRow({ baseRefName: 'release' })), NO_TRUSTED_LOGINS);
    expect(pull).toMatchObject({ number: 9, baseBranch: 'release' });
    expect(graph).toStrictEqual(pull);
    expect(pullQuery(9)).toContain(' baseRefName ');
    const bare = graphPullOf(graphAnswer(graphRow()), NO_TRUSTED_LOGINS);
    expect(bare).toMatchObject({ number: 9 });
    expect(bare).not.toHaveProperty('baseBranch');
  });

  it('[GQP-02] the pull read sends one GraphQL query and no REST read when the answer is whole (valid)', async () => {
    const { run, calls } = runOf(graphAnswer(graphRow()));
    const pull = await settled(graphFirstPull(context(run))(9));
    expect(calls).toStrictEqual(['graphql']);
    expect(typeof pull === 'string' ? pull : pull.number).toBe(9);
    expect(pullQuery(9)).toContain('recent:commits(last:100)');
    expect(pullQuery(9)).toContain('fullDatabaseId');
  });

  it('[GQP-03] a failed query, a null pull, more than 100 reviews, more than 100 review comments, more than 100 checks or a head that moved fall back to REST (invalid)', async () => {
    const answers: readonly (string | undefined)[] = [
      undefined,
      graphAnswer(null),
      graphAnswer(graphRow({ reviews: { totalCount: 101, nodes: [] } })),
      graphAnswer(
        graphRow({
          reviews: {
            totalCount: 1,
            nodes: [{ fullDatabaseId: '1', comments: { totalCount: 101, nodes: [] } }],
          },
        }),
      ),
      graphAnswer(
        graphRow({
          head: {
            nodes: [
              {
                commit: {
                  oid: SHA,
                  statusCheckRollup: { contexts: { totalCount: 101, nodes: [] } },
                },
              },
            ],
          },
        }),
      ),
      graphAnswer(graphRow({ head: { nodes: [{ commit: { oid: 'b'.repeat(40) } }] } })),
    ];
    for (const answer of answers) {
      const { run, calls } = runOf(answer);
      const pull = await settled(graphFirstPull(context(run))(9));
      expect(typeof pull === 'string' ? pull : pull.number).toBe(9);
      expect(calls.filter((call) => call !== 'graphql')).toHaveLength(6);
    }
  });

  it('[GQP-04] a head with no checks gives an empty check list, and merged and conflicting states map like REST (valid)', () => {
    const pull = graphPullOf(
      graphAnswer(
        graphRow({
          state: 'MERGED',
          mergeable: 'CONFLICTING',
          mergedAt: AT,
          closedAt: AT,
          head: { nodes: [{ commit: { oid: SHA, statusCheckRollup: null } }] },
        }),
      ),
      NO_TRUSTED_LOGINS,
    );
    expect(pull).toMatchObject({ state: 'merged', mergeable: 'false', mergedAt: AT, checks: [] });
    const unknown = graphPullOf(graphAnswer(graphRow({ mergeable: 'UNKNOWN' })), NO_TRUSTED_LOGINS);
    expect(unknown?.mergeable).toBe('unknown');
  });

  it('[GQP-05] the work model is read from the newest commits, so an old model at the start of a long pull is not used (valid)', () => {
    const many = Array.from({ length: 99 }, () => ({
      commit: { message: 'Merge main', parents: { totalCount: 2 } },
    }));
    const pull = graphPullOf(
      graphAnswer(
        graphRow({
          recent: { nodes: [{ commit: { message: WORK, parents: { totalCount: 1 } } }, ...many] },
        }),
      ),
      NO_TRUSTED_LOGINS,
    );
    expect(pull?.workModel).toBe(workModelOf([{ message: WORK, merge: false }]));
    expect(workModelOf([{ message: 'Merge', merge: true }])).toBeUndefined();
    expect(workModelOf(undefined)).toBeUndefined();
  });

  it('[GQP-06] a REST commit list cut at 250 gives no work model, so a stale model of an old commit is not reported (exceptional)', async () => {
    const lines = Array.from({ length: REST_COMMITS_CAP }, (_, at) =>
      JSON.stringify({ message: at === 0 ? WORK : OLD, parents: 1 }),
    ).join('\n');
    const pull = await settled(
      restPull(context(runOf(undefined, { ...REST, commits: lines }).run))(9),
    );
    expect(typeof pull === 'string' ? pull : pull.workModel).toBeUndefined();
    expect(cutCommits([{ message: WORK, merge: false }])).toHaveLength(1);
    expect(cutCommits(undefined)).toBeUndefined();
  });

  it('[GQP-07] a null check rollup next to an error on that rollup falls back to REST, so a failed check is not lost (invalid)', async () => {
    const answer = graphAnswer(graphRow(headWith(null)), [
      { message: 'timeout', path: ROLLUP_PATH },
    ]);
    expect(graphPullOf(answer, NO_TRUSTED_LOGINS)).toBeUndefined();
    const { run, calls } = runOf(answer);
    const pull = await settled(graphFirstPull(context(run))(9));
    expect(calls.filter((call) => call !== 'graphql')).toHaveLength(6);
    expect(typeof pull === 'string' ? pull : pull.checks.map((check) => check.name)).toStrictEqual([
      'build',
      'review/verdict',
    ]);
  });

  it('[GQP-08] a null node in the checks, the reviews or the review comments makes the answer partial, even when the count matches (invalid)', () => {
    const run = {
      __typename: 'CheckRun',
      name: 'build',
      conclusion: 'FAILURE',
      status: 'COMPLETED',
      detailsUrl: 'https://github.com/octo/repo/actions/runs/51/job/158',
      url: 'https://github.com/octo/repo/runs/158',
    };
    const rows = [
      graphRow(contextsOf([null, run])),
      graphRow({ reviews: { totalCount: 1, nodes: [null] } }),
      graphRow({
        reviews: {
          totalCount: 1,
          nodes: [{ fullDatabaseId: '1', comments: { totalCount: 1, nodes: [null] } }],
        },
      }),
    ];
    for (const row of rows) {
      expect(graphPullOf(graphAnswer(row), NO_TRUSTED_LOGINS)).toBeUndefined();
    }
    expect(
      graphPullOf(graphAnswer(graphRow(contextsOf([run]))), NO_TRUSTED_LOGINS)?.checks,
    ).toHaveLength(1);
  });

  it('[GQP-09] an error at the pull, above it, inside the reviews or the commits, or with no path makes the answer partial (invalid, exceptional)', () => {
    const errors: readonly unknown[] = [
      [{ message: 'x', path: ['repository', 'pullRequest', 'reviews'] }],
      [{ message: 'x', path: ['repository', 'pullRequest', 'recent', 'nodes', 3] }],
      [{ message: 'x', path: ['repository'] }],
      [{ message: 'x' }],
      [{ message: 'x', path: 'repository' }],
      'not a list',
    ];
    for (const error of errors) {
      expect(graphPullOf(graphAnswer(graphRow(), error), NO_TRUSTED_LOGINS)).toBeUndefined();
    }
  });

  it('[GQP-10] a null check rollup with no error, or with an empty error list, is a head with no checks (valid)', () => {
    for (const errors of [undefined, []]) {
      const pull = graphPullOf(graphAnswer(graphRow(headWith(null)), errors), NO_TRUSTED_LOGINS);
      expect(pull?.checks).toStrictEqual([]);
    }
  });

  it('[GQP-11] [regression] a check run gives the time of its start and a status the time of its creation, the same through GraphQL and REST (valid)', async () => {
    const link = 'https://github.com/octo/repo/actions/runs/51/job/158';
    const later = '2026-12-23T17:20:00Z';
    const nodes = [
      {
        __typename: 'CheckRun',
        name: 'Verdict',
        conclusion: 'FAILURE',
        status: 'COMPLETED',
        detailsUrl: link,
        url: link,
        startedAt: AT,
      },
      {
        __typename: 'StatusContext',
        context: 'review/verdict',
        state: 'SUCCESS',
        targetUrl: link,
        createdAt: later,
      },
    ];
    const rest = {
      ...REST,
      checks: JSON.stringify({ name: 'Verdict', conclusion: 'failure', started_at: AT }),
      statuses: JSON.stringify({ context: 'review/verdict', state: 'success', created_at: later }),
    };
    const graph = graphPullOf(graphAnswer(graphRow(contextsOf(nodes))), NO_TRUSTED_LOGINS);
    const pull = await settled(restPull(context(runOf(undefined, rest).run))(9));
    expect(graph?.checks.map((check) => check.at)).toStrictEqual([AT, later]);
    expect(typeof pull === 'string' ? pull : pull.checks.map((check) => check.at)).toStrictEqual([
      AT,
      later,
    ]);
    expect(pullQuery(9)).toContain('detailsUrl url startedAt');
    expect(pullQuery(9)).toContain('targetUrl createdAt');
  });

  it('[GQP-12] [regression]a check run and a commit status keep their source, the same through GraphQL and REST, also when each has the name of the other (valid)', async () => {
    const nodes = [
      {
        __typename: 'CheckRun',
        name: 'review/verdict',
        conclusion: 'SUCCESS',
        status: 'COMPLETED',
      },
      { __typename: 'StatusContext', context: 'Verdict', state: 'FAILURE' },
    ];
    const rest = {
      ...REST,
      checks: JSON.stringify({ name: 'review/verdict', conclusion: 'success' }),
      statuses: JSON.stringify({ context: 'Verdict', state: 'failure' }),
    };
    const wanted = [
      ['review/verdict', 'job'],
      ['Verdict', 'status'],
    ];
    const graph = graphPullOf(graphAnswer(graphRow(contextsOf(nodes))), NO_TRUSTED_LOGINS);
    const pull = await settled(restPull(context(runOf(undefined, rest).run))(9));
    expect(graph?.checks.map((check) => [check.name, check.source])).toStrictEqual(wanted);
    expect(
      typeof pull === 'string' ? pull : pull.checks.map((check) => [check.name, check.source]),
    ).toStrictEqual(wanted);
  });
});
