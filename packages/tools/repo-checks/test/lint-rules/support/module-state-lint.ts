import { assert, expect } from '@rstest/core';
import { Linter } from 'eslint';
import type { ESLint } from 'eslint';
import tseslint from 'typescript-eslint';
import plugin from '../../../../../../tools/lint-local/local.plugin.ts';

export const RULE_NAME = 'no-module-state';
export const RULE_ID = `local/${RULE_NAME}`;
export const SAMPLE_FILE = 'sample.ts';

export type Report = readonly [id: string, line: number, column: number];

function isEslintPlugin(value: unknown): value is ESLint.Plugin {
  return typeof value === 'object' && value !== null && 'rules' in value;
}

export function lint(code: string, filename: string = SAMPLE_FILE): readonly Linter.LintMessage[] {
  const rule: unknown = Reflect.get(plugin.rules, RULE_NAME);
  expect(rule, `the plugin has the rule ${RULE_NAME}`).toBeDefined();
  const registered: unknown = plugin;
  assert(isEslintPlugin(registered), 'the local plugin has no rules');
  const config: Linter.Config = {
    files: ['**/*.ts'],
    languageOptions: { parser: tseslint.parser },
    plugins: { local: registered },
    rules: { [RULE_ID]: 'error' },
  };
  return new Linter({ configType: 'flat' }).verify(code, [config], { filename });
}

export function reportsOf(code: string, filename: string = SAMPLE_FILE): readonly Report[] {
  return lint(code, filename).map((message): Report => {
    const id = message.ruleId === RULE_ID ? message.messageId : undefined;
    return [id ?? message.message, message.line, message.column];
  });
}
