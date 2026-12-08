import { ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { ESLint } from 'eslint';
import { isRecord, repoRoot } from './expectations.ts';

type Finding = readonly [string, number];
type Row = readonly [id: string, subject: string, rule: string, line: string];

const TEST_FILE = 'packages/core/test/rstest-rules-sample.spec.ts';
const LIBRARY_FILE = 'packages/test/src/index.ts';
const RULES_PAGE = 'docs/rules/lint-rules.md';
const PREFIX = 'jest/';
const LINT_TIMEOUT_MS = 240_000;
const SPEC_RULES: readonly string[] = [
  'jest/consistent-test-it',
  'jest/expect-expect',
  'jest/no-alias-methods',
  'jest/no-commented-out-tests',
  'jest/no-disabled-tests',
  'jest/no-duplicate-hooks',
  'jest/no-focused-tests',
  'jest/no-identical-title',
  'jest/no-standalone-expect',
  'jest/prefer-to-be',
  'jest/prefer-to-have-length',
  'jest/valid-expect',
  'jest/valid-expect-in-promise',
  'jest/valid-title',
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

const ONE_WAY: readonly string[] = [
  "import { beforeEach, describe, expect, it, test } from '@rstest/core';",
  '',
  "describe('one way', () => {",
  '  beforeEach(() => {',
  '    String(1);',
  '  });',
  '  beforeEach(() => {',
  '    String(2);',
  '  });',
  "  test('uses test', () => {",
  '    expect(1).toBe(1);',
  '  });',
  "  it('', () => {",
  '    expect(1).toBe(1);',
  '  });',
  "  it('compares a boolean with toEqual', () => {",
  '    expect(1).toEqual(true);',
  '  });',
  "  it('reads a length', () => {",
  '    expect([1].length).toBe(1);',
  '  });',
  "  it('uses an alias', () => {",
  '    expect(String).toBeCalled();',
  '  });',
  '});',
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

const ROWS: readonly Row[] = [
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

const ONE_WAY_ROWS: readonly Row[] = [
  ['LH-1808-1', 'a second hook of one kind', 'jest/no-duplicate-hooks', '  beforeEach(() => {'],
  [
    'LH-1808-2',
    'a test call inside a describe',
    'jest/consistent-test-it',
    "  test('uses test', () => {",
  ],
  ['LH-1808-3', 'an empty title', 'jest/valid-title', "  it('', () => {"],
  [
    'LH-1808-4',
    'a boolean compared with toEqual',
    'jest/prefer-to-be',
    '    expect(1).toEqual(true);',
  ],
  [
    'LH-1808-5',
    'a length compared with toBe',
    'jest/prefer-to-have-length',
    '    expect([1].length).toBe(1);',
  ],
  ['LH-1808-6', 'an alias matcher', 'jest/no-alias-methods', '    expect(String).toBeCalled();'],
];

const TABLES: readonly (readonly [source: readonly string[], rows: readonly Row[]])[] = [
  [VIOLATIONS, ROWS],
  [ONE_WAY, ONE_WAY_ROWS],
];

const FIXED_FORMS: readonly string[] = [
  "it('uses test'",
  '.toBe(true)',
  'toHaveLength(1)',
  'toHaveBeenCalled()',
];

async function resultOf(source: readonly string[], fix: boolean): Promise<ESLint.LintResult> {
  const eslint = new ESLint({
    cwd: repoRoot,
    fix,
    ruleFilter: ({ ruleId }) => ruleId.startsWith(PREFIX),
    overrideConfig: { languageOptions: { parserOptions: { projectService: false } } },
  });
  const [result] = await eslint.lintText(`${source.join('\n')}\n`, {
    filePath: path.join(repoRoot, TEST_FILE),
  });
  ok(result !== undefined);
  return result;
}

async function findingsIn(source: readonly string[]): Promise<readonly Finding[]> {
  const { messages } = await resultOf(source, false);
  return messages.map(({ ruleId, line }): Finding => [ruleId ?? 'fatal', line]);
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
  for (const [source, rows] of TABLES) {
    for (const [id, subject, rule, text] of rows) {
      it(
        `[${id}] ${subject} is reported by eslint (invalid)`,
        async () => {
          const lines = (await findingsIn(source))
            .filter(([reported]) => reported === rule)
            .map(([, line]) => line);
          expect(lines).toEqual([source.lastIndexOf(text) + 1]);
        },
        LINT_TIMEOUT_MS,
      );
    }
  }

  it(
    '[LH-1808-7] the autofix writes the one form of each assertion and declaration (valid)',
    async () => {
      const { output } = await resultOf(ONE_WAY, true);
      for (const form of FIXED_FORMS) expect(output ?? '').toContain(form);
    },
    LINT_TIMEOUT_MS,
  );

  it(
    '[LH-1808-8] [regression] the autofix leaves a clean test file unchanged (valid)',
    async () => {
      const { output } = await resultOf(HELPER_CASE, true);
      expect(output).toBeUndefined();
    },
    LINT_TIMEOUT_MS,
  );

  it(
    '[LH-1796-12] a test file has exactly the listed rules and library code has none (valid)',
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
