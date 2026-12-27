import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { ESLint } from 'eslint';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const RULE = '@typescript-eslint/restrict-template-expressions';
const SAMPLE_FILE = path.join(ROOT, 'tools/lint-fixtures/clean/narrowing.ts');
const LINT_TIMEOUT_MS = 120_000;
const ACCEPTED_TYPES: readonly string[] = ['number', 'bigint', '1 | 2', 'string | number'];
const REPORTED_TYPES: readonly string[] = [
  'boolean',
  'null',
  'undefined',
  'RegExp',
  'any',
  'never',
  'object',
  'number | undefined',
];

const eslint = new ESLint({ cwd: ROOT, ruleFilter: ({ ruleId }) => ruleId === RULE });

const messagesOf = async (type: string, part: string): Promise<readonly string[]> => {
  const source = `export const show = (value: ${type}): string => \`value \${${part}}\`;\n`;
  const results = await eslint.lintText(source, { filePath: SAMPLE_FILE });
  return results.flatMap((result) => result.messages.map((message) => message.message));
};

describe('the types that a template literal accepts under the root eslint config', () => {
  it(
    '[LH-4588-1] the root eslint config accepts a number and a bigint in a template literal',
    async () => {
      for (const type of ACCEPTED_TYPES) {
        expect(await messagesOf(type, 'value'), type).toStrictEqual([]);
      }
    },
    LINT_TIMEOUT_MS,
  );

  it(
    '[LH-4588-2] [regression] the root eslint config reports each other type that is not a string',
    async () => {
      for (const type of REPORTED_TYPES) {
        expect(await messagesOf(type, 'value'), type).toStrictEqual([
          `Invalid type "${type}" of template literal expression.`,
        ]);
      }
    },
    LINT_TIMEOUT_MS,
  );

  it(
    '[LH-4588-3] [regression] a number that String converts first still passes',
    async () => {
      expect(await messagesOf('number', 'String(value)')).toStrictEqual([]);
    },
    LINT_TIMEOUT_MS,
  );
});
