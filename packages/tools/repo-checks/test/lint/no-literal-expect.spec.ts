import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import {
  lintRule,
  reportsOfRule,
} from '../../../../../tools/scripts/test/support/local-rule-lint.ts';

const RULE = 'no-literal-expect';
const SPEC = 'packages/sample/test/sample.spec.ts';
const ROOT = path.resolve(import.meta.dirname, '../../../../..');
const GUIDE = 'ai-sdlc/responsibilities/red-review/check-the-failure.md';
const PROBLEM =
  'This expect reads a value that the test itself writes, so it cannot fail when the product breaks.';
const LITERAL_TEXT = [
  PROBLEM,
  'Fix: give `expect` the result of the code under test.',
  '  expect(isRunID(text)).toBe(true);',
  `Guide: ${GUIDE}`,
].join('\n');
const REDUNDANT_TEXT = [
  PROBLEM,
  'Fix: remove this `expect` line. The test has another check.',
  `Guide: ${GUIDE}`,
].join('\n');
const TRUE_LINE = 'expect(true).toBe(true);';
const CHECK = 'expect(read()).toBe(1);';
const BOUND: readonly (readonly [head: string, name: string])[] = [
  ["import { expect, it } from '@rstest/core';", 'expect'],
  ["import { expect as check, it } from '@rstest/core';", 'check'],
  ["import * as api from '@rstest/core';", 'api.expect'],
  ["import * as api from '@rstest/core';", "api['expect']"],
  ["import { expect, it } from '@rstest/core';\nconst check = expect;", 'check'],
];
const HIDDEN: readonly string[] = [
  "import { expect } from 'chai';",
  "import { expect } from '@rstest/core/browser';",
  "import { it } from './runner.ts';",
  'function expect(char) { return read(char); }',
  'const expect = expect.extend({});',
  'const { expect } = tools;',
  '{ var expect = read; }',
  'enum expect { a }',
];
const WRAPPED: readonly string[] = [
  'true as boolean',
  '(true)',
  'true!',
  '<boolean>true',
  'true satisfies boolean',
];
const HELPERS: readonly (readonly [head: string, call: string])[] = [
  ["import { expectEqual } from './types.ts';\n", 'expectEqual<A, B>();'],
  ['function expectRead() {}\n', 'expectRead();'],
  ['const expectRead = () => {};\n', 'expectRead();'],
  ['', 'expectRead();'],
];

const inTest = (...lines: readonly string[]): string =>
  ["it('a', () => {", ...lines.map((line) => `  ${line}`), '});', ''].join('\n');

const idsOf = (code: string): readonly string[] =>
  reportsOfRule(RULE, code, SPEC).map(([id]) => id);

function fixed(code: string): string {
  let text = code;
  for (const { fix } of lintRule(RULE, code, SPEC).toReversed()) {
    if (fix !== undefined) text = text.slice(0, fix.range[0]) + fix.text + text.slice(fix.range[1]);
  }
  return text;
}

function expectNoFix(code: string, count = 1): void {
  expect(idsOf(code), code).toStrictEqual(Array.from({ length: count }, () => 'literal'));
  expect(fixed(code), code).toBe(code);
}

function expectSilent(code: string): void {
  expect(idsOf(code), code).toStrictEqual([]);
}

describe('no-literal-expect', () => {
  it('[NLE-01] an expect on a written value is reported once', () => {
    for (const line of [
      TRUE_LINE,
      "expect('director-traces.jsonl').not.toMatch(/^traces.*\\.jsonl$/u);",
      'expect(false).toBe(false);',
      'expect(1).toBe(1);',
      'expect(1n).toBe(1n);',
      'expect(null).toBeNull();',
      'expect(/a/u).toBeDefined();',
      'expect(`a`).toBe(`a`);',
      "expect('').toBe('');",
      'expect.soft(true).toBe(true);',
      "expect(true, 'why').toBe(true);",
      'await expect(1).resolves.toBe(1);',
      'expect(1)?.toBe(1);',
      'expect?.(1).toBe(1);',
      '(expect as Check)(1).toBe(1);',
      'expect(expect(1).toBe(1)).toBe(read());',
    ]) {
      expectNoFix(inTest(line).replace('() =>', 'async () =>'));
    }
  });

  it('[NLE-02] an expect on any other value is silent', () => {
    for (const line of [
      "expect(isRunID('x')).toBe(false);",
      'expect([first, second]).toStrictEqual([1, 2]);',
      'expect(`a${b}`).toBe(`ab`);',
      "expect(Object.freeze('a')).toBe('a');",
      'expect(-1).toBe(-1);',
      'expect(undefined).toBe(undefined);',
      'expect().toBe(1);',
      'expect(...values).toBe(1);',
      "log('expect(true).toBe(true)'); // expect(true).toBe(true);",
    ]) {
      expectSilent(inTest(line));
    }
  });

  it('[NLE-03] the fix removes the line of a typeOnly test, and a second pass changes nothing', () => {
    const wanted = inTest('typeOnly(() => [run(42)]);');
    expect(fixed(inTest('typeOnly(() => [run(42)]);', '', TRUE_LINE))).toBe(wanted);
    expect(fixed(inTest(TRUE_LINE, CHECK))).toBe(inTest(CHECK));
    expect(fixed(inTest(CHECK, TRUE_LINE).replaceAll('\n', '\r\n'))).toBe(
      inTest(CHECK).replaceAll('\n', '\r\n'),
    );
    for (const line of ["expect('a').toBe('a');", 'expect(null).toBe(null);']) {
      expect(fixed(inTest(CHECK, line)), line).toBe(inTest(CHECK));
    }
    const soft = 'expect.soft(read()).toBe(1);';
    expect(fixed(inTest(soft, TRUE_LINE))).toBe(inTest(soft));
    expectSilent(wanted);
  });

  it('[NLE-04] a line that is the only check, or that is no plain toBe of one value, has no fix', () => {
    expectNoFix(inTest(TRUE_LINE));
    expectNoFix(inTest(TRUE_LINE, TRUE_LINE), 2);
    expectNoFix(inTest('expect(read());', TRUE_LINE));
    for (const line of [
      'expect(/a/u).toBe(/a/u);',
      'expect(1).toBe(2);',
      'expect(true).toEqual(true);',
      'expect(true).not.toBe(true);',
      'expect.soft(true).toBe(true);',
      "expect(true, 'why').toBe(true);",
      "expect(true).toBe(true, 'why');",
      'expect(1).resolves.toBe(1);',
      'if (a) expect(true).toBe(true);',
      'const seen = expect(true).toBe(true);',
      'void expect(true).toBe(true);',
    ]) {
      expectNoFix(inTest(CHECK, line));
    }
  });

  it('[NLE-05] each message is its whole text, and the guide exists', () => {
    expect(lintRule(RULE, inTest(TRUE_LINE), SPEC)[0]?.message).toBe(LITERAL_TEXT);
    expect(lintRule(RULE, inTest(CHECK, TRUE_LINE), SPEC)[0]?.message).toBe(REDUNDANT_TEXT);
    expect(existsSync(path.join(ROOT, GUIDE))).toBe(true);
  });

  it('[NLE-06] a check counts only for its own test', () => {
    expectNoFix(inTest(CHECK) + inTest(TRUE_LINE));
    expectNoFix(`function check() {\n  ${CHECK}\n  ${TRUE_LINE}\n}\n`);
    expectNoFix(`const check = () => {\n  ${CHECK}\n  ${TRUE_LINE}\n};\n`);
    expectNoFix(`const check = function () {\n  ${CHECK}\n  ${TRUE_LINE}\n};\n`);
    for (const head of ['test(', 'it.only(', 'it.each([1])(', 'it.each`a`(', 'it.skipIf(slow)(']) {
      const code = inTest(CHECK, TRUE_LINE).replace('it(', head);
      expect(fixed(code), head).toBe(inTest(CHECK).replace('it(', head));
    }
  });

  it('[NLE-07] an assertion count anywhere in the file stops each fix', () => {
    expectNoFix(inTest('expect.assertions(2);', CHECK, TRUE_LINE));
    expectNoFix(inTest('expect.hasAssertions();', 'typeOnly(() => []);', TRUE_LINE));
    expectNoFix(`${inTest(CHECK, TRUE_LINE)}beforeEach(() => {\n  expect.hasAssertions();\n});\n`);
  });

  it('[NLE-08] a removal that joins two lines of code has no fix', () => {
    for (const next of [
      '(bar)();',
      '[1].map(read);',
      '`a`.trim();',
      '+read();',
      '-read();',
      '/a/u.test(b);',
      '<string>read();',
    ]) {
      expectNoFix(inTest(CHECK, 'foo()', TRUE_LINE, next));
      expect(fixed(inTest(CHECK, 'foo();', TRUE_LINE, next))).toBe(inTest(CHECK, 'foo();', next));
    }
    expectNoFix(inTest(CHECK, 'const f = () => {}', TRUE_LINE, '(bar)();'));
    expect(fixed(inTest(TRUE_LINE, '(read)();', CHECK))).toBe(inTest('(read)();', CHECK));
    expect(fixed(inTest(CHECK, 'foo()', TRUE_LINE, 'bar()'))).toBe(inTest(CHECK, 'foo()', 'bar()'));
  });

  it('[NLE-09] a comment at the line, or other code on it, has no fix', () => {
    expectNoFix(inTest(CHECK, '// note', `${TRUE_LINE} check();`));
    expectNoFix(inTest(CHECK, '// @ts-expect-error', TRUE_LINE));
    expectNoFix(inTest(CHECK, 'expect(true /* why */).toBe(true);'));
    expectNoFix(inTest(CHECK, `${TRUE_LINE} // why`));
    expectNoFix(inTest(`${CHECK} ${TRUE_LINE}`));
  });

  it('[NLE-10] a block that the removal leaves empty has no fix', () => {
    expectNoFix(inTest(CHECK, 'try {', '  read();', '} catch {', `  ${TRUE_LINE}`, '}'));
    expectNoFix(inTest(CHECK, 'if (a) {', `  ${TRUE_LINE}`, '  expect(1).toBe(1);', '}'), 2);
  });

  it('[NLE-11] expect is found by its binding', () => {
    for (const [head, name] of BOUND) {
      expectNoFix([head, inTest(`${name}(true).toBe(true);`)].join('\n'));
    }
    for (const head of HIDDEN) expectSilent([head, inTest(TRUE_LINE)].join('\n'));
    expectSilent("it('a', ({ expect }) => {\n  expect(true).toBe(true);\n});\n");
  });

  it('[NLE-12] a helper and a test are found by their binding', () => {
    const imports = "import { expect, it } from '@rstest/core';\n";
    const skipped = 'const skippedIt = it.skipIf(slow);\n';
    const alias = inTest(CHECK, TRUE_LINE).replace('it(', 'skippedIt(');
    expect(fixed(imports + skipped + alias)).toBe(
      imports + skipped + inTest(CHECK).replace('it(', 'skippedIt('),
    );
    for (const [head, name] of [
      ["import { expect, it as spec } from '@rstest/core';\n", 'spec('],
      ["import * as api from '@rstest/core';\n", 'api.test('],
    ] as const) {
      const code = head + inTest(CHECK, TRUE_LINE).replace('it(', name);
      expect(fixed(code), head).toBe(head + inTest(CHECK).replace('it(', name));
    }
    for (const [head, call] of HELPERS) {
      expect(fixed(head + inTest(call, TRUE_LINE)), head).toBe(head + inTest(call));
    }
    const typed = inTest('typeOnly(() => []);', TRUE_LINE);
    const renamed = typed.replace('typeOnly', 'types');
    const helper = "import { typeOnly } from './types.ts';\n";
    expect(fixed(helper + typed)).toBe(helper + inTest('typeOnly(() => []);'));
    expectNoFix(`import { typeOnly as types } from './types.ts';\n${renamed}`);
    expectNoFix(typed.replace('()', '({ typeOnly })'));
    expectNoFix(inTest('expectRead();', TRUE_LINE).replace('()', '(expectRead)'));
  });

  it('[NLE-13] a type wrapper or parentheses around the value change nothing', () => {
    for (const value of WRAPPED) {
      expectNoFix(inTest(`expect(${value}).toBe(true);`));
      expect(fixed(inTest(CHECK, `expect(${value}).toBe(true);`))).toBe(inTest(CHECK));
    }
  });

  it('[NLE-14] a line that jest/valid-expect or jest/no-standalone-expect reports is silent', () => {
    expectSilent(inTest('expect(1);'));
    expectSilent(inTest('expect(1).toBe;'));
    expectSilent(`${TRUE_LINE}\n`);
    expectSilent(`describe('a', () => {\n  ${TRUE_LINE}\n});\n`);
  });
});
