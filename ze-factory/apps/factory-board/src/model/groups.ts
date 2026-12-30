import { groupOf } from './order.ts';
import { ruleGroupText, ruleTodo } from './rules.ts';
import type { Finding, FindingGroup } from './types.ts';

export function findingGroups(findings: readonly Finding[], now: number): readonly FindingGroup[] {
  return [...groupOf(findings, (finding) => finding.rule).values()].flatMap((items) => {
    const [first] = items;
    if (first === undefined) return [];
    const text = items.length === 1 ? first.text : ruleGroupText(first.rule, items, now);
    return [
      { rule: first.rule, level: first.level, text, todo: ruleTodo(first.rule), findings: items },
    ];
  });
}
