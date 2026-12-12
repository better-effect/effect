import { describe, expect, it } from '@rstest/core';
import {
  dependsOn,
  EXIT_USAGE,
  parseOptions,
  planLinks,
  run,
  USAGE,
} from '../../../packages/tools/dependencies-migration/src/index.ts';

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
});
