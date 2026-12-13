import { describe, expect, it } from '@rstest/core';
import { err, ok } from '@better-effect/kernel';
import { PickError } from '../../../packages/tools/pick/src/index.ts';
import {
  dependsOn,
  EXIT_PASS,
  EXIT_USAGE,
  POST_WAIT,
  RATE_LIMIT_WAIT,
  parseOptions,
  planLinks,
  run,
  USAGE,
} from '../../../packages/tools/dependencies-migration/src/index.ts';
import type { Link, Tracker } from '../../../packages/tools/dependencies-migration/src/index.ts';

interface Fake {
  readonly tracker: Tracker;
  readonly posts: Link[];
  readonly pauses: number[];
}

function fake(failures: readonly string[] = []): Fake {
  const posts: Link[] = [];
  const pauses: number[] = [];
  const left = [...failures];
  const tracker: Tracker = {
    openIssues: () =>
      ok([
        { number: 1, body: '**Depends on:** #2, #3' },
        { number: 4, body: 'No dependencies here.' },
      ]),
    existingBlockers: (_repository, issue) => new Set(issue === 1 ? [3] : []),
    issueId: (_repository, issue) => ok(`id-${String(issue)}`),
    post: (_repository, link) => {
      posts.push(link);
      const failure = left.shift();
      return failure === undefined ? ok('') : err(new PickError({ message: failure }));
    },
    pause: (seconds) => {
      pauses.push(seconds);
    },
  };
  return { tracker, posts, pauses };
}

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

  it('[DM-03] takes --dry-run and --repo, and shows usage for any other argument', () => {
    expect(parseOptions([])).toStrictEqual({ dryRun: false, repository: 'better-effect/effect' });
    expect(parseOptions(['--dry-run', '--repo', 'org/repo'])).toStrictEqual({
      dryRun: true,
      repository: 'org/repo',
    });
    expect(run(['--force'])).toStrictEqual({ code: EXIT_USAGE, lines: [USAGE] });
  });
  it('[DM-04] makes no change on a dry run', () => {
    const probe = fake();
    expect(run(['--dry-run'], probe.tracker).code).toBe(EXIT_PASS);
    expect(probe.posts).toStrictEqual([]);
    expect(probe.pauses).toStrictEqual([]);
  });

  it('[DM-05] posts each missing link once, pauses after each post, and edits no issue body', () => {
    const probe = fake();
    const outcome = run([], probe.tracker);
    expect(outcome.code).toBe(EXIT_PASS);
    expect(probe.posts).toStrictEqual([{ issue: 1, blocker: 2 }]);
    expect(probe.pauses).toStrictEqual([POST_WAIT]);
    expect(Object.keys(probe.tracker)).toStrictEqual([
      'openIssues',
      'existingBlockers',
      'issueId',
      'post',
      'pause',
    ]);
  });

  it('[DM-06] waits on a rate limit and tries again, and stops at once on any other failure', () => {
    const limited = fake(['secondary rate limit']);
    expect(run([], limited.tracker).code).toBe(EXIT_PASS);
    expect(limited.posts).toHaveLength(2);
    expect(limited.pauses).toStrictEqual([RATE_LIMIT_WAIT, POST_WAIT]);
    const broken = fake(['HTTP 422']);
    expect(run([], broken.tracker).code).not.toBe(EXIT_PASS);
    expect(broken.posts).toHaveLength(1);
    expect(broken.pauses).toStrictEqual([]);
  });
});
