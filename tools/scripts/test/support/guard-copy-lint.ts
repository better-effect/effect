import { reportsOfRule } from './local-rule-lint.ts';
import type { Report } from './local-rule-lint.ts';

export const RULE_NAME = 'no-guard-copy';

export type { Report };

export function reportsOf(code: string, filename?: string): readonly Report[] {
  return reportsOfRule(RULE_NAME, code, filename);
}
