import { describe, expect, it } from '@rstest/core';
import { boardIssue } from '@better-effect/zf-jobs/testkit';
import { groupBatches, sizeLabel, plannedLines, memberOf } from '../src/batch-groups.ts';

const PATH = 'ze-factory/jobs/triage/src/job.ts';
const base = ['priority:P2', 'type:cleanup', 'scope:factory', 'from:code-review'];
function issue(number: number, file = PATH, labels = base) {
  return boardIssue(number, labels, {
    body: `Finding: #12/F${String(number)}\nOrigin: code-review\nFiles: ${file}\n\n## Acceptance criteria\nRemove the obsolete name`,
  });
}
describe('triage batch selection', () => {
  it('uses the exact scope, priority, type and file before planning', () => {
    const all = [
      issue(2),
      issue(1),
      issue(3, `${PATH}x`),
      issue(4, PATH, [...base, 'wait:owner']),
      issue(5, PATH, [...base, 'kind:batch']),
    ];
    expect(
      groupBatches(
        all.flatMap((i) => memberOf(i)),
        2000,
      ).map((g) => g.map((m) => m.issue.number)),
    ).toEqual([[1, 2]]);
  });
  it('leaves conflicting, held, parked, vague and dependency work alone', () => {
    const i = issue(6);
    for (const item of [
      { ...i, blocking: 1 },
      { ...i, blockedBy: 1 },
      { ...i, body: `See ${PATH}` },
      issue(1, PATH, ['priority:P3', ...base.slice(1)]),
      issue(1, PATH, [...base, 'scope:kernel']),
      issue(2, '../other.ts'),
      issue(2, PATH, [...base, 'stage:plan']),
    ])
      expect(memberOf(item)).toEqual([]);
  });
  it('measures estimates only once and keeps exact size boundaries', () => {
    expect([0, 50, 51, 200, 201, 500, 501, 1000, 1001].map(sizeLabel)).toEqual([
      'size:XS',
      'size:XS',
      'size:S',
      'size:S',
      'size:M',
      'size:M',
      'size:L',
      'size:L',
      'size:XL',
    ]);
    expect(plannedLines('Planned added lines: 120')).toBe(120);
    for (const body of [
      '',
      'Planned added lines: -1',
      'Planned added lines: 1.5',
      'Planned added lines: 3\nPlanned added lines: 4',
      '> Planned added lines: 6',
    ])
      expect(plannedLines(body)).toBeUndefined();
  });
  it('combines approved mechanical work only in the same package and under the actual line budget', () => {
    const all = [1, 2, 3, 4, 5].flatMap((n) => {
      const file = n === 4 ? 'ze-factory/jobs/heal/src/job.ts' : PATH;
      const i = issue(n, file, [...base, 'stage:green']);
      return memberOf(i, { files: [file], lines: n === 5 ? 1900 : 600 });
    });
    expect(groupBatches(all, 2000).map((g) => g.map((m) => m.issue.number))).toEqual([[1, 2, 3]]);
  });
  it('combines mechanical types after planning but separates different rules', () => {
    const all = ['cleanup', 'test-upkeep', 'apply-rule', 'apply-rule'].flatMap((t, n) => {
      const item = issue(n + 1, PATH, [
        ...base.filter((l) => !l.startsWith('type:')),
        `type:${t}`,
        'stage:red',
      ]);
      return memberOf(
        { ...item, body: `${item.body}\nRule: rule-${String(n)}` },
        { files: [PATH], lines: 10 },
      );
    });
    expect(groupBatches(all, 2000).map((g) => g.map((m) => m.issue.number))).toEqual([[1, 2, 3]]);
  });
});
