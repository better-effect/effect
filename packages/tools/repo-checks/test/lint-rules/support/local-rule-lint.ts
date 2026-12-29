import { assert, expect } from '@rstest/core';
import { Linter } from 'eslint';
import type { ESLint } from 'eslint';
import tseslint from 'typescript-eslint';
import plugin from '../../../../../../tools/lint-local/local.plugin.ts';

export type Report = readonly [id: string, line: number, column: number];

function isEslintPlugin(value: unknown): value is ESLint.Plugin {
  return typeof value === 'object' && value !== null && 'rules' in value;
}

export function lintRule(
  ruleName: string,
  code: string,
  filename = 'packages/sample/src/sample.ts',
): readonly Linter.LintMessage[] {
  const rule: unknown = Reflect.get(plugin.rules, ruleName);
  expect(rule, `the plugin has the rule ${ruleName}`).toBeDefined();
  const registered: unknown = plugin;
  assert(isEslintPlugin(registered), 'the local plugin has no rules');
  const config: Linter.Config = {
    files: ['**/*.ts'],
    languageOptions: { parser: tseslint.parser },
    plugins: { local: registered },
    rules: { [`local/${ruleName}`]: 'error' },
  };
  return new Linter({ configType: 'flat' }).verify(code, [config], { filename });
}

export function reportsOfRule(
  ruleName: string,
  code: string,
  filename?: string,
): readonly Report[] {
  const ruleId = `local/${ruleName}`;
  return lintRule(ruleName, code, filename).map((message): Report => {
    const id = message.ruleId === ruleId ? message.messageId : undefined;
    return [id ?? message.message, message.line, message.column];
  });
}
