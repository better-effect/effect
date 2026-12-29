import type { Linter } from 'eslint';
import { lintRule, reportsOfRule } from './local-rule-lint.ts';
import type { Report } from './local-rule-lint.ts';

export const RULE_NAME = 'no-guard-copy';
export const RULE_ID = `local/${RULE_NAME}`;

export type { Report };

export function lint(
  code: string,
  filename = 'packages/sample/src/sample.ts',
): readonly Linter.LintMessage[] {
  return lintRule(RULE_NAME, code, filename);
}

export function reportsOf(code: string, filename?: string): readonly Report[] {
  return reportsOfRule(RULE_NAME, code, filename);
}
