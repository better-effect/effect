import { existsSync } from 'node:fs';
import path from 'node:path';
import { assert, describe, expect, it } from '@rstest/core';
import {
  lintRule,
  reportsOfRule,
} from '../../../../../tools/scripts/test/support/local-rule-lint.ts';
import type { Report } from '../../../../../tools/scripts/test/support/local-rule-lint.ts';

const RULE_NAME = 'no-constant-restatement';
const SPEC = 'packages/sample/test/sample.spec.ts';
const NESTED_SPEC = 'packages/sample/test/unit/sample.spec.ts';
const ROOT = path.resolve(import.meta.dirname, '../../../../..');
const GUIDE = 'ai-sdlc/repository/knowledge/code.md';
const OPTIONS: readonly unknown[] = [
  {
    publicExports: {
      'packages/sample/src/clock.ts': ['CLOCK_STEP_MS'],
      'packages/sample/src/deadline.ts': ['readDeadline', 'DEFAULT_DEADLINE_MS'],
    },
  },
];
const LIMITS = "import { MAX_ROUNDS, EDGE_DIRS, MAX_PASSES } from '../src/limits.ts';";
const DEADLINE = "import { DEFAULT_DEADLINE_MS } from '../src/deadline.ts';";

function messageFor(names: string): string {
  return [
    `This test only repeats the value of ${names}. It fails on each change of the value and checks no behaviour.`,
    'Fix: test what the value does, or delete the test.',
    `Guide: ${GUIDE}`,
  ].join('\n');
}

function lines(...parts: readonly string[]): string {
  return parts.join('\n');
}

function restatedAt(code: string, needle: string): Report {
  const index = code.indexOf(needle);
  assert(index >= 0, `the source does not hold ${needle}`);
  const before = code.slice(0, index).split('\n');
  return ['restated', before.length, (before.at(-1) ?? '').length + 1];
}

function expectRestated(code: string, ...needles: readonly string[]): void {
  expect(reportsOfRule(RULE_NAME, code, SPEC, OPTIONS), code).toStrictEqual(
    needles.map((needle) => restatedAt(code, needle)),
  );
}

function expectSilent(code: string, filename = SPEC): void {
  expect(reportsOfRule(RULE_NAME, code, filename, OPTIONS), code).toStrictEqual([]);
}

function messagesOf(code: string): readonly string[] {
  return lintRule(RULE_NAME, code, SPEC, OPTIONS).map(({ message }) => message);
}

describe('no-constant-restatement', () => {
  it('[NCR-01] a test that only compares an internal constant with a number or a list is reported at its it call', () => {
    expectRestated(
      lines(
        LIMITS,
        "describe('limits', () => {",
        "  it('the pass limit', () => { expect(MAX_PASSES).toBe(10); });",
        "  it('the edge folders', () => {",
        "    expect(EDGE_DIRS).toStrictEqual(['airlocks']);",
        '  });',
        '});',
        "it('the round limit', () => { expect(MAX_ROUNDS).toBe(5); });",
      ),
      "it('the pass limit'",
      "it('the edge folders'",
      "it('the round limit'",
    );
  });

  it('[NCR-02] each of the three matchers, each kind of written value and each form of the callback is reported', () => {
    const checks: readonly string[] = [
      'expect(MAX_PASSES).toBe(10)',
      'expect(MAX_PASSES).toEqual(10)',
      'expect(MAX_PASSES).toStrictEqual(10)',
      "expect(MAX_PASSES).toBe('ten')",
      'expect(MAX_PASSES).toBe(true)',
      'expect(MAX_PASSES).toBe(null)',
      'expect(MAX_PASSES).toBe(-1)',
      'expect(MAX_PASSES).toBe(+1)',
      'expect(MAX_PASSES).toBe(`ten`)',
      'expect(MAX_PASSES).toEqual([])',
      "expect(MAX_PASSES).toEqual(['nx', -2, ['sync']])",
      'expect(MAX_PASSES).toEqual({})',
      "expect(MAX_PASSES).toEqual({ low: 1, 'high-end': [2, { top: `x` }] })",
      "expect(MAX_PASSES, 'the pass limit').toBe(10)",
    ];
    for (const check of checks) {
      expectRestated(lines(LIMITS, `it('case', () => { ${check}; });`), "it('case'");
    }
    expectRestated(lines(LIMITS, "it('case', () => expect(MAX_PASSES).toBe(10));"), "it('case'");
    expectRestated(
      lines(LIMITS, "it('case', function () { expect(MAX_PASSES).toBe(10); });"),
      "it('case'",
    );
  });

  it('[NCR-03] a test of two internal constants gives one report that names each of them once', () => {
    const code = lines(
      LIMITS,
      "it('case', () => {",
      '  expect(MAX_ROUNDS).toBe(5);',
      "  expect(EDGE_DIRS).toEqual(['airlocks']);",
      '  expect(MAX_ROUNDS).toEqual(5);',
      '});',
    );
    expectRestated(code, "it('case'");
    expect(messagesOf(code)).toStrictEqual([messageFor('MAX_ROUNDS, EDGE_DIRS')]);
  });

  it('[NCR-04] a public constant is silent through its declaring file, the package entry and the package name', () => {
    const test = "it('case', () => { expect(DEFAULT_DEADLINE_MS).toBe(30000); });";
    const sources: readonly string[] = [
      '../src/deadline.ts',
      '../src/index.ts',
      '@better-effect/sample',
    ];
    for (const source of sources) {
      expectSilent(lines(`import { DEFAULT_DEADLINE_MS } from '${source}';`, test));
    }
    expectSilent(lines(DEADLINE, test), path.resolve(SPEC));
  });

  it('[NCR-05] a public name of another file, a renamed import and a constant that no public entry exports are reported', () => {
    const test = "it('case', () => { expect(DEFAULT_DEADLINE_MS).toBe(30000); });";
    expectRestated(
      lines("import { DEFAULT_DEADLINE_MS } from '../src/clock.ts';", test),
      "it('case'",
    );
    const renamed = lines(
      "import { MAX_PASSES as limit } from '../src/limits.ts';",
      "it('case', () => { expect(limit).toBe(10); });",
    );
    expectRestated(renamed, "it('case'");
    expect(messagesOf(renamed)).toStrictEqual([messageFor('MAX_PASSES')]);
    for (const source of ['../src/index.ts', '@better-effect/sample']) {
      expectRestated(
        lines(
          `import { MAX_PASSES } from '${source}';`,
          "it('case', () => { expect(MAX_PASSES).toBe(10); });",
        ),
        "it('case'",
      );
    }
  });

  it('[NCR-06] a test with one more check or step is silent, before or after the constant', () => {
    const others: readonly string[] = [
      'expect(run(endless).passes).toBe(10);',
      'expect(result.passes).toBe(MAX_PASSES);',
      'expect(DEFAULT_DEADLINE_MS).toBe(30000);',
      'expectSilent(MAX_PASSES);',
      'assert(ready);',
      'const passes = 10;',
    ];
    for (const other of others) {
      const restated = 'expect(MAX_PASSES).toBe(10);';
      expectSilent(lines(LIMITS, DEADLINE, `it('case', () => { ${restated} ${other} });`));
      expectSilent(lines(LIMITS, DEADLINE, `it('case', () => { ${other} ${restated} });`));
    }
    expectSilent(
      lines(
        LIMITS,
        "it('pass 11 does not run', async () => {",
        '  const result = await codemod(endless);',
        '  expect(result.passes).toBe(MAX_PASSES);',
        '});',
      ),
    );
  });

  it('[NCR-07] a constant of the spec, of its own test folder, of a namespace or of a third-party package is silent, and so is an export with no upper-case name', () => {
    const test = "it('case', () => { expect(MAX_PASSES).toBe(10); });";
    expectRestated(lines(LIMITS, test), "it('case'");
    expectSilent(lines('const MAX_PASSES = 10;', test));
    expectSilent(lines("import { MAX_PASSES } from './support/limits.ts';", test));
    expectSilent(lines("import { MAX_PASSES } from '../support/limits.ts';", test), NESTED_SPEC);
    expectSilent(lines("import { MAX_PASSES } from 'third-party';", test));
    expectSilent(lines("import { MAX_PASSES } from '@third/party';", test));
    expectSilent(lines("import { maxPasses as MAX_PASSES } from '../src/limits.ts';", test));
    expectSilent(
      lines(
        "import * as limits from './support/limits.ts';",
        "it('case', () => { expect(limits.MAX_PASSES).toBe(10); });",
      ),
    );
  });

  it('[NCR-08] a value that the test does not write out, another matcher and a negated matcher are silent', () => {
    const checks: readonly string[] = [
      'expect(MAX_PASSES).toBe(passes)',
      'expect(MAX_PASSES).toBe(readPasses())',
      'expect(MAX_PASSES).toBe(-passes)',
      'expect(MAX_PASSES).toBe(`${passes}`)',
      'expect(EDGE_DIRS).toEqual([first])',
      'expect(EDGE_DIRS).toEqual([...dirs])',
      "expect(EDGE_DIRS).toEqual([, 'airlocks'])",
      'expect(EDGE_DIRS).toEqual({ low: passes })',
      'expect(EDGE_DIRS).toEqual({ ...dirs })',
      'expect(EDGE_DIRS).toEqual({ [name]: 1 })',
      "expect(EDGE_DIRS).toContain('airlocks')",
      'expect(EDGE_DIRS).toHaveLength(1)',
      'expect(MAX_PASSES).not.toBe(11)',
    ];
    for (const check of checks) {
      expectSilent(lines(LIMITS, `it('case', () => { ${check}; });`));
    }
  });

  it('[NCR-09] a file whose name does not end in .spec.ts is silent, and the same text in a spec is reported', () => {
    const code = lines(LIMITS, "it('case', () => { expect(MAX_PASSES).toBe(10); });");
    expectSilent(code, 'packages/sample/test/sample.ts');
    expectSilent(code, 'packages/sample/test/sample.test.ts');
    expectRestated(code, "it('case'");
  });

  it('[NCR-10] the message is the three-line text with the name of the constant, and its guide path exists', () => {
    const code = lines(LIMITS, "it('case', () => { expect(MAX_PASSES).toBe(10); });");
    expect(messagesOf(code)).toStrictEqual([messageFor('MAX_PASSES')]);
    expect(existsSync(path.join(ROOT, GUIDE))).toBe(true);
  });

  it('[NCR-11] calls with missing or spread arguments and an empty test are silent and do not throw', () => {
    const calls: readonly string[] = [
      'it();',
      "it('case');",
      'it(...cases);',
      "it('case', ...rest);",
      "it('case', run);",
      "it('case', () => {});",
      "it('case', () => { expect().toBe(10); });",
      "it('case', () => { expect(...EDGE_DIRS).toBe(10); });",
      "it('case', () => { expect(MAX_PASSES).toBe(); });",
      "it('case', () => { expect(MAX_PASSES).toBe(...values); });",
      "it('case', () => { expect(MAX_PASSES); });",
      "it('case', () => { return; });",
    ];
    for (const call of calls) expectSilent(lines(LIMITS, call));
  });
});
