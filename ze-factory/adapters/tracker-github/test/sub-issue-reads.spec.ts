import { describe, expect, it } from '@rstest/core';
import { err, ok } from '@better-effect/kernel';
import { TrackerError } from '@better-effect/zf-model';
import { githubIssues } from '../src/github-issues.ts';
import type { GhRun } from '../src/gh-tools.ts';

function scripted(rows: readonly unknown[], missing = false) {
  const calls: string[][] = [];
  const run: GhRun = (args) => async () => {
    calls.push([...args]);
    if (missing)
      return Promise.resolve(
        err(
          new TrackerError({
            message: 'Not found',
            class: 'unrecognized',
            status: 404,
            write: false,
          }),
        ),
      );
    return Promise.resolve(ok(rows.map((row) => JSON.stringify(row)).join('\n')));
  };
  return {
    port: githubIssues({ run, repository: 'octo/repo', trust: { trustedLogins: [] } }),
    calls,
  };
}
const closed = '2026-12-24T00:00:00Z';
const child = {
  number: 1,
  state: 'closed',
  state_reason: 'completed',
  closed_at: closed,
  repository_url: 'https://api.github.com/repos/octo/repo',
  sub_issues_summary: { total: 0, completed: 0 },
};
describe('parent reads: unit tests generated from this BDD description: Given tracker pages, When the adapter reads completed parents and their children, Then missing data fails closed and other repositories stay distinct', () => {
  it('[ADTG-5278-1] paginated completed issues exclude pulls and unfinished rows (valid)', async () => {
    const p = { number: 2, title: 'Epic', body: 'Work', labels: ['epic'], subIssues: 2 };
    const rows = [p, { ...p, number: 4 }];
    const { port, calls } = scripted(rows);
    expect(await port.finishedParents()({})).toStrictEqual(ok(rows));
    expect(calls[0]).toContain('--paginate');
    expect(calls[0]).toContain('repos/octo/repo/issues?state=open&per_page=100');
    expect(calls[0]?.at(-1)).toContain('.pull_request == null');
    expect(calls[0]?.at(-1)).toContain(
      '.sub_issues_summary.total == .sub_issues_summary.completed',
    );
  });
  it('[ADTG-5278-2] all three closure reasons and open rows decode (valid)', async () => {
    const { port, calls } = scripted([
      child,
      { ...child, number: 2, state_reason: 'not_planned' },
      { ...child, number: 3, state_reason: 'duplicate' },
      { ...child, number: 4, state: 'open', state_reason: null, closed_at: null },
    ]);
    expect(await port.subIssues(5)({})).toStrictEqual(
      ok([
        { number: 1, open: false, reason: 'completed', closedAt: closed },
        { number: 2, open: false, reason: 'not planned', closedAt: closed },
        { number: 3, open: false, reason: 'duplicate', closedAt: closed },
        { number: 4, open: true, reason: undefined },
      ]),
    );
    expect(calls[0]).toContain('repos/octo/repo/issues/5/sub_issues?per_page=100');
  });
  it('[ADTG-5278-3] a missing number or summary is unreadable (invalid)', async () => {
    for (const row of [
      { ...child, number: undefined },
      { ...child, sub_issues_summary: null },
      { ...child, repository_url: null },
      { ...child, state: 'unknown' },
    ])
      expect((await scripted([row]).port.subIssues(1)({})).kind).toBe('failure');
  });
  it('[ADTG-5278-4] 404 fails the read (exceptional)', async () => {
    expect((await scripted([], true).port.subIssues(4)({})).kind).toBe('failure');
  });
  it('[ADTG-5278-5] [regression] linking still writes once (valid)', async () => {
    const { port, calls } = scripted([]);
    expect((await port.addSubIssue(1, 99)({})).kind).toBe('ok');
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain('repos/octo/repo/issues/1/sub_issues');
    expect(calls[0]).toContain('sub_issue_id=99');
  });
  it('[ADTG-5278-6] only other repositories and positive counts are included (valid)', async () => {
    const { port } = scripted([
      {
        ...child,
        repository_url: 'https://api.github.com/repos/other/repo',
        sub_issues_summary: { total: 6, completed: 2 },
      },
    ]);
    expect(await port.subIssues(1)({})).toStrictEqual(
      ok([
        {
          number: 1,
          open: false,
          reason: 'completed',
          closedAt: closed,
          openBelow: 4,
          repository: 'other/repo',
        },
      ]),
    );
  });
});
