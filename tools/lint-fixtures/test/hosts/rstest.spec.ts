import { ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { ESLint } from 'eslint';
import { isRecord, repoRoot } from './expectations.ts';

type Finding = readonly [string, number];
type Row = readonly [id: string, subject: string, rule: string, line: string];

const TEST_FILE = 'packages/core/test/rstest-rules-sample.spec.ts';
const CLI_TEST_FILE = 'packages/cli/test/rstest-rules-sample.spec.ts';
const LOOSE_FILE = 'packages/wire/test/rstest-rules-sample.spec.ts';
const LIBRARY_FILE = 'packages/test/src/index.ts';
const STRICT_EQUAL = 'jest/prefer-strict-equal';
const LINT_TEST_FILE = 'packages/lint/test/rstest-rules-sample.spec.ts';
const STRICT_FILES: readonly string[] = [TEST_FILE, LINT_TEST_FILE];
const RULES_PAGE = 'docs/rules/lint-rules.md';
const PREFIX = 'jest/';
const LINT_TIMEOUT_MS = 240_000;
const SPEC_RULES: readonly string[] = [
  'jest/consistent-test-it',
  'jest/expect-expect',
  'jest/no-alias-methods',
  'jest/no-commented-out-tests',
  'jest/no-conditional-expect',
  'jest/no-disabled-tests',
  'jest/no-duplicate-hooks',
  'jest/no-focused-tests',
  'jest/no-identical-title',
  'jest/no-standalone-expect',
  'jest/prefer-to-be',
  'jest/prefer-to-have-length',
  'jest/require-to-throw-message',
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

const TYPE_ONLY_CASE: readonly string[] = [
  "import { it } from '@rstest/core';",
  "import { typeOnly } from './support/expect-type.ts';",
  '',
  "it('checks types only', () => {",
  '  typeOnly(() => [run(42)]);',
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

const JOINED_TITLE = "  it('[AB-1]joins the id and the text', () => {";

const TITLE_CASE: readonly string[] = [
  "import { describe, expect, it } from '@rstest/core';",
  '',
  "describe('[titles]of a suite', () => {",
  JOINED_TITLE,
  '    expect(1).toBe(1);',
  '  });',
  "  it('[AB-2] has one space', () => {",
  '    expect(1).toBe(1);',
  '  });',
  "  it('[AB-3][regression] has two tags', () => {",
  '    expect(1).toBe(1);',
  '  });',
  "  it('reads list[0]of the result', () => {",
  '    expect(1).toBe(1);',
  '  });',
  '});',
];

const TITLE_ROWS: readonly Row[] = [
  ['LH-1808-9', 'a title with no space after its id', 'jest/valid-title', JOINED_TITLE],
];

const SETTLED_TO_EQUAL = '    await expect(Promise.resolve([1])).resolves.toEqual([1]);';

const STRICT_CASE: readonly string[] = [
  "import { describe, expect, it } from '@rstest/core';",
  '',
  "describe('strict equality', () => {",
  "  it('compares with toStrictEqual', () => {",
  '    expect([1]).toStrictEqual([1]);',
  '  });',
  "  it('compares a settled value with toEqual', async () => {",
  SETTLED_TO_EQUAL,
  '  });',
  '});',
];

const STRICT_ROWS: readonly Row[] = [
  [
    'LH-1852-1',
    'a toEqual call after resolves in a swept test file',
    STRICT_EQUAL,
    SETTLED_TO_EQUAL,
  ],
];

const GUARDED: readonly string[] = [
  "import { describe, expect, it } from '@rstest/core';",
  '',
  "describe('guarded assertions', () => {",
  "  it('asserts inside a condition', () => {",
  '    expect(1).toBe(1);',
  "    if (String(1) === '1') {",
  '      expect(2).toBe(2);',
  '    }',
  '  });',
  "  it('expects a throw with no message', () => {",
  "    expect(() => JSON.parse('{')).toThrow();",
  '  });',
  '});',
];

const GUARDED_ROWS: readonly Row[] = [
  [
    'LH-2125-1',
    'an expect inside a condition',
    'jest/no-conditional-expect',
    '      expect(2).toBe(2);',
  ],
  [
    'LH-2125-2',
    'a toThrow call with no message',
    'jest/require-to-throw-message',
    "    expect(() => JSON.parse('{')).toThrow();",
  ],
];

const UNGUARDED: readonly string[] = [
  "import { describe, expect, it } from '@rstest/core';",
  '',
  "describe('unguarded assertions', () => {",
  "  it('asserts with no condition', () => {",
  '    expect(1).toBe(1);',
  '  });',
  "  it('expects a throw with a message', () => {",
  "    expect(() => JSON.parse('{')).toThrow('Unexpected');",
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
  [
    'LH-1852-2',
    'a toEqual call in a swept test file',
    STRICT_EQUAL,
    '    expect(1).toEqual(true);',
  ],
];

const TABLES: readonly (readonly [source: readonly string[], rows: readonly Row[]])[] = [
  [VIOLATIONS, ROWS],
  [ONE_WAY, ONE_WAY_ROWS],
  [STRICT_CASE, STRICT_ROWS],
  [TITLE_CASE, TITLE_ROWS],
];

const EMPTY_CONDITIONAL_CASES: readonly string[] = [
  "  it.skipIf(false)('skips with no assertion', () => {});",
  "  it.runIf(true)('runs with no assertion', () => {});",
  "  skippedIt('skips by alias with no assertion', () => {});",
  "  ranIt('runs by alias with no assertion', () => {});",
];

const STANDALONE_EXPECT = 'expect(2).toBe(2);';

const CONDITIONAL_CASE: readonly string[] = [
  "import { describe, expect, it } from '@rstest/core';",
  '',
  'const skippedIt = it.skipIf(false);',
  'const ranIt = it.runIf(true);',
  '',
  "describe('conditional cases', () => {",
  "  it.skipIf(false)('skips', () => {",
  '    expect(1).toBe(1);',
  '  });',
  "  it.runIf(true)('runs', () => {",
  '    expect(1).toBe(1);',
  '  });',
  "  skippedIt('skips by alias', () => {",
  '    expect(1).toBe(1);',
  '  });',
  "  ranIt('runs by alias', () => {",
  '    expect(1).toBe(1);',
  '  });',
  ...EMPTY_CONDITIONAL_CASES,
  '});',
  '',
  STANDALONE_EXPECT,
];

const CONDITIONAL_TEST_CASE: readonly string[] = CONDITIONAL_CASE.map((line) =>
  line.replace('it }', 'test }').replace('it.', 'test.'),
);

const FOREIGN_ASSERTION = '  expect(1).toBe(1);';

const FOREIGN_CASE: readonly string[] = [
  "import { expect } from '@rstest/core';",
  "import { it } from 'another-runner';",
  '',
  'const skippedIt = it.skipIf(false);',
  '',
  "skippedIt('asserts nothing in another runner', () => {});",
  "skippedIt('belongs to another runner', () => {",
  FOREIGN_ASSERTION,
  '});',
];

const NAMED_BODIES: readonly string[] = [
  "import { describe, expect, it } from '@rstest/core';",
  '',
  'const ranIt = it.runIf(true);',
  '',
  'function assertsAbove(): void {',
  '  expect(1).toBe(1);',
  '}',
  '',
  "describe('named bodies', () => {",
  "  it('has its function above', assertsAbove);",
  "  it.skipIf(false)('skips with its function above', assertsAbove);",
  "  ranIt('runs by alias with its function above', assertsAbove);",
  "  it.skipIf(false)('skips with its function below', assertsBelow);",
  "  ranIt('runs by alias with its function below', assertsBelow);",
  "  it.runIf(true)('shares the function below', assertsBelow);",
  "  it.skipIf(false).each([1])('repeats the function above', assertsAbove);",
  "  it.skipIf(false)('has options', { timeout: 1 }, assertsAbove);",
  "  it.skipIf(false)('has a checked type', assertsAbove satisfies () => void);",
  "  it.runIf(true)('has a written type', assertsAbove as () => void);",
  "  ranIt('has a non-null mark', assertsBelow!);",
  '});',
  '',
  'function assertsBelow(): void {',
  '  expect(1).toBe(1);',
  '}',
];

const EMPTY_NAMED_BODIES: readonly string[] = [
  "  it.skipIf(false)('skips an empty function', assertsNothing);",
  "  ranIt('runs an empty function by alias', assertsNothing);",
  "  it.runIf(true)('runs an empty function with a type', assertsNothing as () => void);",
];

const EMPTY_NAMED_CASE: readonly string[] = [
  "import { describe, it } from '@rstest/core';",
  '',
  'const ranIt = it.runIf(true);',
  '',
  'function assertsNothing(): void {',
  '  String(1);',
  '}',
  '',
  "describe('empty named bodies', () => {",
  ...EMPTY_NAMED_BODIES,
  '});',
];

const NEAR_MISSES: readonly string[] = [
  "import { expect, it } from '@rstest/core';",
  '',
  'function assertsNothing(): void {',
  '  String(1);',
  '}',
  '',
  'function assertsOne(): void {',
  '  expect(1).toBe(1);',
  '}',
  '',
  'function register(title: string, body: () => void): void {',
  "  expect(title).toBe('case');",
  '  it.skipIf(false)(title, assertsNothing);',
  "  it.runIf(true)('takes its body as a parameter', body);",
  '}',
  '',
  'function hides(assertsOne: () => void): void {',
  "  it.skipIf(false)('takes a parameter with the name of a function', assertsOne);",
  '}',
  '',
  'it.skipIf(false)(assertsOne, assertsNothing);',
  "it.runIf(true)('takes the result of a function', assertsOne());",
  "register('case', assertsNothing);",
  'hides(assertsNothing);',
];

const BRACKET_CASES: readonly string[] = [
  "it['skipIf'](false)('skips by a quoted name', () => {",
  "it[`runIf`](true)('runs by a template name', () => {",
  "it[`skip\\u0049f`](false)('skips by an escaped name', () => {",
  "it['runIf' as 'runIf'](true)('runs by a typed name', () => {",
  "quotedIt('skips by a quoted alias', () => {",
  "templateIt('runs by a template alias', () => {",
];

const bracketFile = (body: string): readonly string[] => [
  "import { describe, expect, it } from '@rstest/core';",
  '',
  "const quotedIt = it['skipIf'](false);",
  'const templateIt = it[`runIf`](true);',
  '',
  "describe('bracketed conditions', () => {",
  ...BRACKET_CASES.map((line) => `  ${line} ${body} });`),
  '});',
];

const LATE_TITLES: readonly string[] = [
  'it(assertsLater, assertsNothing);',
  'it.skipIf(false)(assertsLater, assertsNothing);',
  'ranIt(assertsLater, assertsNothing);',
  'it[`runIf`](true)(assertsLater, assertsNothing);',
  'it.skipIf(false).each([1])(assertsLater, assertsNothing);',
  'it.skipIf(false)(assertsLater, { timeout: 1 }, assertsNothing);',
  'it.runIf(true)(assertsLater);',
];

const LATE_TITLE_FILE: readonly string[] = [
  "import { expect, it } from '@rstest/core';",
  '',
  'const ranIt = it.runIf(true);',
  '',
  'function assertsNothing(): void {',
  '  String(1);',
  '}',
  '',
  ...LATE_TITLES,
  "it.skipIf(false)('shares the title function as its body', assertsLater);",
  'it.runIf(true)(assertsLater, assertsLater);',
  '',
  'function assertsLater(): void {',
  ...LATE_TITLES.map(() => '  expect(1).toBe(1);'),
  '}',
];

const LATE_PARAMETERS: readonly string[] = [
  '  it.skipIf(false)(title, assertsNothing);',
  "  it.runIf(true)('takes its options as a parameter', options, assertsNothing);",
  "  it.skipIf(false)('takes its timeout as a parameter', assertsNothing, limit);",
  "  it.runIf(true)('has an inline body', options, () => {});",
];

const LATE_PARAMETER_FILE: readonly string[] = [
  "import { expect, it } from '@rstest/core';",
  '',
  'function assertsNothing(): void {',
  '  String(1);',
  '}',
  '',
  'export function register(title: string, options: object, limit: number): void {',
  ...LATE_PARAMETERS,
  ...LATE_PARAMETERS.map(() => '  expect(1).toBe(1);'),
  '}',
];

const BODY_PARAMETER_FILE: readonly string[] = [
  "import { expect, it } from '@rstest/core';",
  '',
  'export function register(options: object, body: () => void): void {',
  "  it.skipIf(false)('takes its body as a parameter', body);",
  "  it.runIf(true)('takes its options and its body as parameters', options, body);",
  "  it.runIf(true)('takes its body after literal options', { timeout: 1 }, body);",
  '  expect(1).toBe(1);',
  '  expect(2).toBe(2);',
  '  expect(3).toBe(3);',
  '}',
];

const CONDITIONAL_CALLS: readonly string[] = [
  'it.skipIf(false)',
  'it.runIf(true)',
  'it.concurrent.skipIf(false)',
  'it.skipIf(false).runIf(true)',
  'skippedIt',
];

const CONDITIONAL_FORMS: readonly string[] = [
  ...CONDITIONAL_CALLS,
  'it.skipIf(false).each([1])',
  'it.concurrent.runIf(true).each([1])',
  'skippedIt.each([1])',
];

const conditionalFile = (cases: readonly string[]): readonly string[] => [
  "import { describe, expect, it, test } from '@rstest/core';",
  '',
  'const skippedIt = it.skipIf(false);',
  'const skippedTest = test.skipIf(false);',
  '',
  "describe('conditional chains', () => {",
  "  it('same title', () => { expect(1).toBe(1); });",
  ...cases,
  '});',
  '',
  STANDALONE_EXPECT,
];

const assertingCases = (forms: readonly string[], title: string): readonly string[] =>
  forms.map((form) => `  ${form}('${title}', () => { expect(1).toBe(1); });`);

const SAME_TITLES = assertingCases(CONDITIONAL_CALLS, 'same title');
const EMPTY_TITLES = assertingCases(CONDITIONAL_FORMS, '');
const TEST_WORDS = assertingCases(
  CONDITIONAL_FORMS.map((form) => form.replace('it.', 'test.').replace('skippedIt', 'skippedTest')),
  'uses test',
);
const EMPTY_FORMS = CONDITIONAL_FORMS.map((form) => `  ${form}('asserts nothing', () => {});`);
const FLOATING_CHAINS = CONDITIONAL_CALLS.map(
  (form) =>
    `  ${form}('floats', () => { Promise.resolve(1).then((v) => { expect(v).toBe(1); }); });`,
);

type FormRow = readonly [id: string, subject: string, rule: string, cases: readonly string[]];

const CONDITIONAL_ROWS: readonly FormRow[] = [
  ['LH-3975-1', 'a repeated title', 'jest/no-identical-title', SAME_TITLES],
  ['LH-3975-2', 'an empty title', 'jest/valid-title', EMPTY_TITLES],
  ['LH-3975-3', 'the word test', 'jest/consistent-test-it', TEST_WORDS],
  ['LH-3975-4', 'a floating promise', 'jest/valid-expect-in-promise', FLOATING_CHAINS],
  ['LH-3975-5', 'a case with no assertion', 'jest/expect-expect', EMPTY_FORMS],
];

const FIXED_FORMS: readonly string[] = [
  "it('uses test'",
  '.toBe(true)',
  'toHaveLength(1)',
  'toHaveBeenCalled()',
];

async function resultOf(
  source: readonly string[],
  fix: boolean,
  file = TEST_FILE,
): Promise<ESLint.LintResult> {
  const eslint = new ESLint({
    cwd: repoRoot,
    fix,
    ruleFilter: ({ ruleId }) => ruleId.startsWith(PREFIX),
    overrideConfig: { languageOptions: { parserOptions: { projectService: false } } },
  });
  const [result] = await eslint.lintText(`${source.join('\n')}\n`, {
    filePath: path.join(repoRoot, file),
  });
  ok(result !== undefined);
  return result;
}

async function findingsIn(
  source: readonly string[],
  file = TEST_FILE,
): Promise<readonly Finding[]> {
  const { messages } = await resultOf(source, false, file);
  return messages.map(({ ruleId, line }): Finding => [ruleId ?? 'fatal', line]);
}

async function linesWith(
  source: readonly string[],
  rule: string,
  file = TEST_FILE,
): Promise<readonly number[]> {
  const findings = await findingsIn(source, file);
  return findings.filter(([reported]) => reported === rule).map(([, line]) => line);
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
          expect(await linesWith(source, rule)).toEqual([source.lastIndexOf(text) + 1]);
        },
        LINT_TIMEOUT_MS,
      );
    }
  }

  it(
    '[LH-2524-1] a toEqual call in a spec of the lint package is reported by eslint (invalid)',
    async () => {
      expect(await linesWith(STRICT_CASE, STRICT_EQUAL, LINT_TEST_FILE)).toEqual([
        STRICT_CASE.indexOf(SETTLED_TO_EQUAL) + 1,
      ]);
    },
    LINT_TIMEOUT_MS,
  );

  it(
    '[LH-2464-1] an expect inside a skipIf or runIf case or an alias of one is not standalone (valid)',
    async () => {
      expect(await linesWith(CONDITIONAL_CASE, 'jest/no-standalone-expect')).toEqual([
        CONDITIONAL_CASE.indexOf(STANDALONE_EXPECT) + 1,
      ]);
    },
    LINT_TIMEOUT_MS,
  );

  it(
    '[LH-2464-2] a skipIf or runIf case or an alias of one with no assertion is reported once (invalid)',
    async () => {
      expect(await linesWith(CONDITIONAL_CASE, 'jest/expect-expect')).toEqual(
        EMPTY_CONDITIONAL_CASES.map((line) => CONDITIONAL_CASE.indexOf(line) + 1),
      );
    },
    LINT_TIMEOUT_MS,
  );

  it(
    '[LH-4246-1] [regression] an expect inside a conditional test case or an alias of one is not standalone (valid)',
    async () => {
      expect(await linesWith(CONDITIONAL_TEST_CASE, 'jest/no-standalone-expect')).toEqual([
        CONDITIONAL_TEST_CASE.indexOf(STANDALONE_EXPECT) + 1,
      ]);
    },
    LINT_TIMEOUT_MS,
  );

  it(
    '[LH-4246-2] [regression] a conditional test case or an alias of one with no assertion is reported once (invalid)',
    async () => {
      expect(await linesWith(CONDITIONAL_TEST_CASE, 'jest/expect-expect')).toEqual(
        EMPTY_CONDITIONAL_CASES.map((line) => CONDITIONAL_CASE.indexOf(line) + 1),
      );
    },
    LINT_TIMEOUT_MS,
  );

  it(
    '[LH-4246-3] [regression] an empty case through an alias of another runner is not reported (valid)',
    async () => {
      expect(await linesWith(FOREIGN_CASE, 'jest/expect-expect')).toEqual([]);
    },
    LINT_TIMEOUT_MS,
  );

  it(
    '[LH-2464-3] [regression] an alias of another runner is no rstest case (invalid)',
    async () => {
      expect(await linesWith(FOREIGN_CASE, 'jest/no-standalone-expect')).toEqual([
        FOREIGN_CASE.indexOf(FOREIGN_ASSERTION) + 1,
      ]);
    },
    LINT_TIMEOUT_MS,
  );

  it(
    '[LH-4256-1] a conditional case whose named body asserts has no finding (valid)',
    async () => {
      expect(await findingsIn(NAMED_BODIES)).toEqual([]);
    },
    LINT_TIMEOUT_MS,
  );

  it(
    '[LH-4256-2] [regression] a conditional case whose named body asserts nothing is reported once (invalid)',
    async () => {
      expect(await linesWith(EMPTY_NAMED_CASE, 'jest/expect-expect')).toEqual(
        EMPTY_NAMED_BODIES.map((line) => EMPTY_NAMED_CASE.indexOf(line) + 1),
      );
    },
    LINT_TIMEOUT_MS,
  );

  it(
    '[LH-4256-3] a bracketed skipIf or runIf case with an assertion has no finding (valid)',
    async () => {
      expect(await findingsIn(bracketFile('expect(1).toBe(1);'))).toEqual([]);
    },
    LINT_TIMEOUT_MS,
  );

  it(
    '[LH-4256-4] a bracketed skipIf or runIf case with no assertion is reported once (invalid)',
    async () => {
      const source = bracketFile('String(1);');
      expect(await linesWith(source, 'jest/expect-expect')).toEqual(
        BRACKET_CASES.map((line) => source.findIndex((text) => text.includes(line)) + 1),
      );
    },
    LINT_TIMEOUT_MS,
  );

  it(
    '[LH-4256-5] [regression] a case whose body is no asserting function is reported once (invalid)',
    async () => {
      expect(await linesWith(NEAR_MISSES, 'jest/expect-expect')).toEqual(
        NEAR_MISSES.flatMap((line, at) => (line.trimStart().startsWith('it.') ? [at + 1] : [])),
      );
    },
    LINT_TIMEOUT_MS,
  );

  it(
    '[LH-4256-6] a case with no assertion is reported once when its title asserts further down (invalid)',
    async () => {
      expect(await linesWith(LATE_TITLE_FILE, 'jest/expect-expect')).toEqual(
        LATE_TITLES.map((line) => LATE_TITLE_FILE.indexOf(line) + 1),
      );
    },
    LINT_TIMEOUT_MS,
  );

  it(
    '[LH-4256-7] a case with no assertion is reported once when it takes a parameter that is no body (invalid)',
    async () => {
      expect(await linesWith(LATE_PARAMETER_FILE, 'jest/expect-expect')).toEqual(
        LATE_PARAMETERS.map((line) => LATE_PARAMETER_FILE.indexOf(line) + 1),
      );
    },
    LINT_TIMEOUT_MS,
  );

  it(
    '[LH-4256-8] [regression] a body parameter of a function that asserts after the case has no finding (valid)',
    async () => {
      expect(await linesWith(BODY_PARAMETER_FILE, 'jest/expect-expect')).toEqual([]);
    },
    LINT_TIMEOUT_MS,
  );

  for (const [id, subject, rule, cases] of CONDITIONAL_ROWS) {
    it(
      `[${id}] ${subject} is reported once on each conditional form (invalid)`,
      async () => {
        const source = conditionalFile(cases);
        expect(await linesWith(source, rule)).toEqual(
          cases.map((line) => source.indexOf(line) + 1),
        );
      },
      LINT_TIMEOUT_MS,
    );
  }

  it(
    '[LH-3975-6] an expect inside a chained conditional case is not standalone (valid)',
    async () => {
      const source = conditionalFile(assertingCases(CONDITIONAL_FORMS, 'asserts'));
      expect(await linesWith(source, 'jest/no-standalone-expect')).toEqual([source.length]);
    },
    LINT_TIMEOUT_MS,
  );

  it(
    '[LH-3975-7] the autofix renames the test word and keeps the condition (valid)',
    async () => {
      const source = conditionalFile(TEST_WORDS);
      const { output } = await resultOf(source, true);
      const fixed = source.map((line) => line.replace('test.', 'it.'));
      expect(output).toBe(`${fixed.join('\n')}\n`);
    },
    LINT_TIMEOUT_MS,
  );

  it(
    '[LH-3975-8] [regression] a conditional case of another runner has no finding (valid)',
    async () => {
      const source = conditionalFile(SAME_TITLES).map((line) =>
        line.replace('@rstest/core', 'another-runner'),
      );
      expect(await findingsIn(source)).toEqual([]);
    },
    LINT_TIMEOUT_MS,
  );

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
      const strict = [...SPEC_RULES, STRICT_EQUAL].toSorted();
      for (const file of STRICT_FILES) expect(await specRulesOf(file)).toEqual(strict);
      expect(await specRulesOf(LOOSE_FILE)).toEqual(SPEC_RULES);
      expect(await specRulesOf(LIBRARY_FILE)).toEqual([]);
    },
    LINT_TIMEOUT_MS,
  );

  it(
    '[LH-2525-1] a cli test file has exactly the listed rules and the strict equality rule (valid)',
    async () => {
      const strict = [...SPEC_RULES, STRICT_EQUAL].toSorted();
      expect(await specRulesOf(CLI_TEST_FILE)).toStrictEqual(strict);
    },
    LINT_TIMEOUT_MS,
  );

  it(
    '[LH-1796-13][regression] an expect helper with a message counts as the assertion (valid)',
    async () => {
      expect(await findingsIn(HELPER_CASE)).toEqual([]);
    },
    LINT_TIMEOUT_MS,
  );

  it(
    '[LH-4607-1] [regression] a test whose only check is typeOnly has an assertion (valid)',
    async () => {
      expect(await linesWith(TYPE_ONLY_CASE, 'jest/expect-expect')).toEqual([]);
    },
    LINT_TIMEOUT_MS,
  );

  for (const [id, subject, rule, text] of GUARDED_ROWS) {
    it(
      `[${id}] ${subject} is reported by eslint (invalid)`,
      async () => {
        expect(await linesWith(GUARDED, rule)).toEqual([GUARDED.lastIndexOf(text) + 1]);
      },
      LINT_TIMEOUT_MS,
    );
  }

  it(
    '[LH-2125-3] [regression] an unconditional expect and a toThrow call with a message are not reported (valid)',
    async () => {
      expect(await findingsIn(UNGUARDED)).toEqual([]);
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
