import { describe, expect, it } from '@rstest/core';
import { op, run as runOp } from '@better-effect/kernel';
import type { Clock, Op } from '@better-effect/kernel';
import { GhRateLimitError, PickError } from '../../../ze-factory/support/pick/src/index.ts';
import type { GhFailure } from '../../../ze-factory/support/pick/src/index.ts';
import {
  dependsOn,
  EXIT_FAILURE,
  EXIT_PASS,
  EXIT_USAGE,
  migrateDependencies,
  POST_TRIES,
  POST_WAIT,
  RATE_LIMIT_WAIT,
  parseOptions,
  planLinks,
  USAGE,
} from '../../../packages/tools/dependencies-migration/src/index.ts';
import type {
  Link,
  Outcome,
  Tracker,
} from '../../../packages/tools/dependencies-migration/src/index.ts';
import { assertOk } from '../../../packages/kernel/test/support/outcomes.ts';

interface Fake {
  readonly tracker: Tracker;
  readonly posts: Link[];
  readonly pauses: number[];
  readonly clock: Clock;
}

function resolved<A>(value: A): Op<A> {
  return op('resolved')(async () => Promise.resolve(value));
}

function fake(failures: readonly GhFailure[] = []): Fake {
  const posts: Link[] = [];
  const pauses: number[] = [];
  const left = [...failures];
  const tracker: Tracker = {
    openIssues: () =>
      resolved([
        { number: 1, body: '**Depends on:** #2, #3' },
        { number: 4, body: 'No dependencies here.' },
      ]),
    existingBlockers: (_repository, issue) => resolved(new Set(issue === 1 ? [3] : [])),
    issueNodeOf: (_repository, issue) => resolved(`id-${String(issue)}`),
    post: (_repository, link) =>
      op<{ errors: GhFailure }>('post')(async (ctx) => {
        posts.push(link);
        const failure = left.shift();
        return Promise.resolve(failure === undefined ? '' : ctx.fail(failure));
      }),
  };
  const clock: Clock = {
    now: () => 0,
    sleep: async (milliseconds) => {
      pauses.push(milliseconds);
      return Promise.resolve();
    },
  };
  return { tracker, posts, pauses, clock };
}

async function runMigration(args: readonly string[], probe: Fake): Promise<Outcome> {
  return assertOk(
    await runOp(migrateDependencies(args, probe.tracker), {}, { clock: probe.clock }),
  );
}

const rateLimit = (): GhRateLimitError =>
  new GhRateLimitError({ message: 'secondary rate limit', transient: true });

describe('dependencies migration', () => {
  it('[DM-01] reads every issue on a Depends on line up to the next bold label, and ignores the words in prose', () => {
    const body = [
      'This issue now **depends on #1771** for its conversion.',
      '**Depends on:** #2835 (cache inputs) · #2934 (cli tests) · #1771 · **Blocks:** #945, #941',
      '- Depends on: #12',
    ].join('\n');
    expect(dependsOn(body)).toStrictEqual([2835, 2934, 1771, 12]);
  });

  it('[DM-02] plans one link for each blocker that GitHub does not hold yet, and none to the issue itself', () => {
    const issues = [
      { number: 1, body: '**Depends on:** #2, #3, #1' },
      { number: 4, body: 'No dependencies here.' },
      { number: 5, body: '**Depends on:** #2' },
    ];
    const existing = new Map([[1, new Set([3])]]);
    const plan = planLinks(issues, (issue) => existing.get(issue) ?? new Set());
    expect(plan).toStrictEqual({
      issuesWithLines: 2,
      existing: 1,
      links: [
        { issue: 1, blocker: 2 },
        { issue: 5, blocker: 2 },
      ],
    });
  });

  it('[DM-03] takes --dry-run and --repo, and shows usage for any other argument', async () => {
    expect(parseOptions([])).toStrictEqual({ dryRun: false, repository: 'better-effect/effect' });
    expect(parseOptions(['--dry-run', '--repo', 'org/repo'])).toStrictEqual({
      dryRun: true,
      repository: 'org/repo',
    });
    expect(assertOk(await runOp(migrateDependencies(['--force'])))).toStrictEqual({
      code: EXIT_USAGE,
      lines: [USAGE],
    });
  });
  it('[DM-04] makes no change on a dry run', async () => {
    const probe = fake();
    expect((await runMigration(['--dry-run'], probe)).code).toBe(EXIT_PASS);
    expect(probe.posts).toStrictEqual([]);
    expect(probe.pauses).toStrictEqual([]);
  });

  it('[DM-05] posts each missing link once, pauses after each post, and edits no issue body', async () => {
    const probe = fake();
    const outcome = await runMigration([], probe);
    expect(outcome.code).toBe(EXIT_PASS);
    expect(probe.posts).toStrictEqual([{ issue: 1, blocker: 2 }]);
    expect(POST_WAIT).toBe(1000);
    expect(probe.pauses).toStrictEqual([POST_WAIT]);
    expect(Object.keys(probe.tracker)).toStrictEqual([
      'openIssues',
      'existingBlockers',
      'issueNodeOf',
      'post',
    ]);
  });

  it('[DM-06] waits on a rate limit and tries again, and stops at once on any other failure', async () => {
    const limited = fake([rateLimit()]);
    expect((await runMigration([], limited)).code).toBe(EXIT_PASS);
    expect(limited.posts).toHaveLength(2);
    expect(RATE_LIMIT_WAIT).toBe(60_000);
    expect(limited.pauses).toStrictEqual([RATE_LIMIT_WAIT, POST_WAIT]);
    const broken = fake([new PickError({ message: 'HTTP 422' })]);
    expect((await runMigration([], broken)).code).not.toBe(EXIT_PASS);
    expect(broken.posts).toHaveLength(1);
    expect(broken.pauses).toStrictEqual([]);
  });

  it('[DM-07] gives up after the post limit of rate limits in a row, waits between the tries only, and names the link', async () => {
    const probe = fake(Array.from({ length: POST_TRIES }, rateLimit));
    const outcome = await runMigration([], probe);
    expect(outcome.code).toBe(EXIT_FAILURE);
    expect(probe.posts).toHaveLength(POST_TRIES);
    expect(probe.pauses).toStrictEqual(
      Array.from({ length: POST_TRIES - 1 }, () => RATE_LIMIT_WAIT),
    );
    expect(outcome.lines.join('\n')).toContain('#1 blocked by #2');
  });
});
