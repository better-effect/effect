import { describe, expect, it } from '@rstest/core';
import { findingGroups, findingsOf, ruleTodo } from '../src/index.ts';
import type { Finding, FindingGroup, FindingRule } from '../src/index.ts';

const NOW = Date.parse('2026-12-22T08:00:00Z');
const HOUR_MS = 3_600_000;
const URL_OF = 'https://github.com/better-effect/effect/issues/1#issuecomment-1';
const LEVELS: Readonly<Record<string, Finding['level']>> = {
  'D-01': 'HIGH',
  'D-05': 'MEDIUM',
  'D-08': 'MEDIUM',
  'D-11': 'LOW',
};

function finding(rule: FindingRule, text: string, at = NOW): Finding {
  return { rule, level: LEVELS[rule] ?? 'LOW', text, url: URL_OF, at };
}

function pair(rule: FindingRule): readonly Finding[] {
  return [finding(rule, `${rule} first`), finding(rule, `${rule} second`)];
}

function sentenceOf(rule: FindingRule, count = 2): string | undefined {
  const items = Array.from({ length: count }, (_, index) => finding(rule, `x${String(index)}`));
  return findingGroups(items, NOW).at(0)?.text;
}

function ruleOf(group: FindingGroup): FindingRule {
  return group.rule;
}

describe('factory board finding groups: unit tests generated from this BDD description: Given a list of findings sorted by level and rule and an input clock, When the findings are grouped by rule, Then there is one group for each rule that has findings, in the order of the list, holding its findings, its level, its fixed what-to-do sentence and a group sentence with the count (FGR-01); a group of one finding has the sentence of that finding (FGR-02); each rule D-01 to D-17 has one fixed group sentence with the count of its findings (FGR-03); the group sentence of D-08 names the oldest wait by the clock and the sentences of D-04, D-05 and D-14 name their limits (FGR-04); an empty list gives no group and a hostile text stays raw and does not throw (FGR-05); the groups of real findings from the rules keep the order of the findings (FGR-06)', () => {
  it('[FGR-01] 5 findings of two rules give two groups in the order of the list, each with its level, its todo sentence, its count in the sentence and its findings (valid)', () => {
    const list = [...pair('D-01'), ...pair('D-08'), finding('D-08', 'third')];
    const groups = findingGroups(list, NOW);
    expect(groups.map(ruleOf)).toStrictEqual(['D-01', 'D-08']);
    expect(groups.map((group) => group.level)).toStrictEqual(['HIGH', 'MEDIUM']);
    expect(groups.map((group) => group.findings.length)).toStrictEqual([2, 3]);
    expect(groups.map((group) => group.todo)).toStrictEqual([ruleTodo('D-01'), ruleTodo('D-08')]);
    expect(groups.at(0)?.text).toBe('2 slots hold an item with a lease that ended');
    expect(groups.at(1)?.text).toContain('3 PRs wait in a review stage and nobody holds them');
    expect(groups.at(1)?.findings.map((item) => item.text)).toStrictEqual([
      'D-08 first',
      'D-08 second',
      'third',
    ]);
  });

  it('[FGR-02] a group of one finding has the sentence of that finding, with the singular of the finding (valid)', () => {
    const one = finding('D-16', 'zed runs 1 slot with the old worker id');
    const groups = findingGroups([one], NOW);
    expect(groups).toStrictEqual([
      {
        rule: 'D-16',
        level: 'LOW',
        text: 'zed runs 1 slot with the old worker id',
        todo: ruleTodo('D-16'),
        findings: [one],
      },
    ]);
  });

  it('[FGR-03] each rule has one fixed group sentence with the count (valid)', () => {
    const sentences: readonly (readonly [FindingRule, string])[] = [
      ['D-01', '2 slots hold an item with a lease that ended'],
      ['D-02', '2 slots hold an item and their runner stopped'],
      ['D-03', '2 runners gave no sign and have no stop line'],
      ['D-04', '2 issues failed 2 or more times in 24 hours'],
      ['D-05', '2 slots work for more than 2 h'],
      ['D-06', 'nobody holds the job questions and slots work'],
      ['D-07', '2 PRs are approved and have failed checks'],
      ['D-08', '2 PRs wait in a review stage and nobody holds them · oldest 0 s'],
      ['D-09', '2 PRs wait for the owner'],
      ['D-10', '2 PRs close no issue'],
      ['D-11', '2 PRs have an issue with no stage'],
      ['D-12', '2 PRs have a stage label that differs from their issue'],
      ['D-13', '2 PRs are blocked'],
      ['D-14', '2 runs left the path 3 or more times'],
      ['D-15', '2 runners have traces with no tokens or no price'],
      ['D-16', '2 authors run slots with the old worker id'],
      ['D-17', 'comments are not read'],
    ];
    for (const [rule, text] of sentences) {
      expect(sentenceOf(rule), rule).toBe(text);
    }
    expect(sentences).toHaveLength(17);
  });

  it('[FGR-04] the group sentence of D-08 gives the age of the oldest wait by the clock, 22 findings give 22 PRs, and a one-hour difference changes the age (valid)', () => {
    const list = [
      finding('D-08', 'a', NOW - 15 * 24 * HOUR_MS - 12 * HOUR_MS),
      ...Array.from({ length: 21 }, (_, index) =>
        finding('D-08', `b${String(index)}`, NOW - 9 * HOUR_MS),
      ),
    ];
    expect(findingGroups(list, NOW).at(0)?.text).toBe(
      '22 PRs wait in a review stage and nobody holds them · oldest 15 d 12 h',
    );
    expect(findingGroups(list, NOW + HOUR_MS).at(0)?.text).toContain('oldest 15 d 13 h');
  });

  it('[FGR-05] an empty list gives no group, and a hostile text stays raw in the sentence of a group of one and does not throw (invalid and exceptional)', () => {
    expect(findingGroups([], NOW)).toStrictEqual([]);
    const poison = '<img src=x onerror=alert(1)>';
    expect(findingGroups([finding('D-11', poison)], NOW).at(0)?.text).toBe(poison);
    expect(findingGroups([finding('D-11', poison), finding('D-11', poison)], NOW)).toHaveLength(1);
  });

  it('[FGR-06] findings of the rules give groups that keep the order of the findings, with the count of the findings of each rule (valid)', () => {
    const pulls = [1, 2, 3].map((number) => ({
      number,
      title: 't',
      url: URL_OF,
      author: 'valorkin',
      draft: false,
      stage: 'no stage',
      extra: [],
      prLabel: 'missing' as const,
      checks: 'none',
      verdict: 'none',
      updatedAt: new Date(NOW).toISOString(),
    }));
    const head = {
      runnersLive: 0,
      slotsWork: 0,
      slotsIdle: 0,
      slotsExpired: 0,
      openPulls: 3,
      questionsWaiting: 0,
      skipped: 0,
      firstSkippedURL: undefined,
    };
    const findings = findingsOf({ head, runners: [], jobs: [], pulls, runs: [], now: NOW });
    const groups = findingGroups(findings, NOW);
    expect(groups.map(ruleOf)).toStrictEqual(['D-10']);
    expect(groups.at(0)?.text).toBe('3 PRs close no issue');
    expect(findings).toHaveLength(3);
  });
});
