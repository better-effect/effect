import { ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { ESLint } from 'eslint';
import { isRecord, repoRoot } from './expectations.ts';

type Finding = readonly [string, number];

const TEST_FILE = 'packages/core/test/rstest-rules-sample.spec.ts';
const LIBRARY_FILE = 'packages/test/src/index.ts';
const RULES_PAGE = 'docs/rules/lint-rules.md';
const PREFIX = 'jest/';
const LINT_TIMEOUT_MS = 240_000;
const SPEC_RULES: readonly string[] = [
  'jest/expect-expect',
  'jest/no-commented-out-tests',
  'jest/no-disabled-tests',
  'jest/no-focused-tests',
  'jest/no-identical-title',
  'jest/no-standalone-expect',
  'jest/valid-expect',
  'jest/valid-expect-in-promise',
];

const VIOLATIONS: readonly string[] = [
  "import { describe, expect, it } from '@rstest/core';",
  '',
  "describe('rule violations', () => {",
  "  it.only('is focused', () => {",
  '    expect(1).toBe(1);',
  '  });',
  "  it.skip('is disabled', () => {",
  '    expect(1).toBe(1);',
  '  });',
  "  it('asserts nothing', () => {",
  '    String(1);',
  '  });',
  "  it('has an expect with no matcher', () => {",
  '    expect(1);',
  '  });',
  "  it('leaves an assertion in a floating chain', () => {",
  '    Promise.resolve(1).then((value) => {',
  '      expect(value).toBe(1);',
  '    });',
  '  });',
  "  it('same title', () => {",
  '    expect(1).toBe(1);',
  '  });',
  "  it('same title', () => {",
  '    expect(2).toBe(2);',
  '  });',
  "  // it('is commented out', () => {});",
  '});',
  '',
  'expect(1).toBe(1);',
];

const HELPER_CASE: readonly string[] = [
  "import { describe, expect, it } from '@rstest/core';",
  '',
  'function expectPositive(value: number): void {',
  "  expect(value, 'positive').toBeGreaterThan(0);",
  '}',
  '',
  "describe('a helper', () => {",
  "  it('asserts through the helper', () => {",
  '    expectPositive(1);',
  '  });',
  '});',
];

const ROWS: readonly (readonly [string, string, string, string])[] = [
  ['LH-1796-1', 'a focused test', 'jest/no-focused-tests', "  it.only('is focused', () => {"],
  ['LH-1796-2', 'a skipped test', 'jest/no-disabled-tests', "  it.skip('is disabled', () => {"],
  ['LH-1796-3', 'a test with no expect', 'jest/expect-expect', "  it('asserts nothing', () => {"],
  ['LH-1796-4', 'an expect with no matcher', 'jest/valid-expect', '    expect(1);'],
  [
    'LH-1796-5',
    'an expect in an unreturned promise chain',
    'jest/valid-expect-in-promise',
    '    Promise.resolve(1).then((value) => {',
  ],
  ['LH-1796-6', 'an expect outside a test', 'jest/no-standalone-expect', 'expect(1).toBe(1);'],
  [
    'LH-1796-8',
    'a commented-out test',
    'jest/no-commented-out-tests',
    "  // it('is commented out', () => {});",
  ],
  [
    'LH-1796-11',
    'a second test with one title',
    'jest/no-identical-title',
    "  it('same title', () => {",
  ],
];

async function findingsIn(source: readonly string[]): Promise<readonly Finding[]> {
  const eslint = new ESLint({
    cwd: repoRoot,
    ruleFilter: ({ ruleId }) => ruleId.startsWith(PREFIX),
    overrideConfig: { languageOptions: { parserOptions: { projectService: false } } },
  });
  const [result] = await eslint.lintText(`${source.join('\n')}\n`, {
    filePath: path.join(repoRoot, TEST_FILE),
  });
  ok(result !== undefined);
  return result.messages.map(({ ruleId, line }): Finding => [ruleId ?? 'fatal', line]);
}

const isOn = (entry: unknown): boolean => {
  const values: readonly unknown[] = Array.isArray(entry) ? entry : [];
  return values.length > 0 && values[0] !== 0;
};

async function specRulesOf(file: string): Promise<readonly string[]> {
  const config: unknown = await new ESLint({ cwd: repoRoot }).calculateConfigForFile(
    path.join(repoRoot, file),
  );
  const rules = isRecord(config) ? config['rules'] : undefined;
  ok(isRecord(rules));
  return Object.entries(rules)
    .filter(([id, entry]) => id.startsWith(PREFIX) && isOn(entry))
    .map(([id]) => id)
    .toSorted();
}

describe('lint hosts', () => {
  for (const [id, subject, rule, source] of ROWS) {
    it(
      `[${id}] ${subject} is reported by eslint (invalid)`,
      async () => {
        const lines = (await findingsIn(VIOLATIONS))
          .filter(([reported]) => reported === rule)
          .map(([, line]) => line);
        expect(lines).toEqual([VIOLATIONS.lastIndexOf(source) + 1]);
      },
      LINT_TIMEOUT_MS,
    );
  }

  it(
    '[LH-1796-12] a test file has exactly the eight rules and library code has none (valid)',
    async () => {
      expect(await specRulesOf(TEST_FILE)).toEqual(SPEC_RULES);
      expect(await specRulesOf(LIBRARY_FILE)).toEqual([]);
    },
    LINT_TIMEOUT_MS,
  );

  it(
    '[LH-1796-13] [regression] an expect helper with a message counts as the assertion (valid)',
    async () => {
      expect(await findingsIn(HELPER_CASE)).toEqual([]);
    },
    LINT_TIMEOUT_MS,
  );

  it('[LH-1796-14] the rules page says that jest/ names the lint plugin (valid)', () => {
    const page = readFileSync(path.join(repoRoot, RULES_PAGE), 'utf8').split('\n');
    expect(
      page.filter((line) => line.includes('`jest/*`') && line.includes('`@rstest/core`')),
    ).toHaveLength(1);
  });
});
