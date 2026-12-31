import { eslintCompatPlugin } from '@oxlint/plugins';
import type { YagniRule } from './create-rule.ts';

export function withEslintCreate(name: string, rule: YagniRule): YagniRule {
  eslintCompatPlugin({ rules: { [name]: rule } });
  return rule;
}
