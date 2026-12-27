import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import { eslintCompatPlugin } from '@oxlint/plugins';
import { Linter } from 'eslint';
import type { Rule } from 'eslint';
import tseslint from 'typescript-eslint';
import { acceptsOptions } from '../support/options.ts';
import {
  BREAKER_SOURCES,
  mixedBreakersRule,
  noMixedBreakersRule,
} from '../../src/rules/no-mixed-breakers.ts';

const lines = (...rows: string[]): string => rows.join('\n');

const OURS = "import { breaker } from '@better-effect/schedule';";
const OPOSSUM = "import CircuitBreaker from 'opossum';";
const COCKATIEL = "import { circuitBreaker } from 'cockatiel';";
const BRAKES = "import Brakes from 'brakes';";

interface Pass {
  readonly file: string;
  readonly code: string;
}

interface Report {
  readonly messageId: string;
  readonly message: string;
  readonly line: number;
  readonly column: number;
  readonly fix: unknown;
  readonly suggestions: unknown;
}

const isRuleModule = (value: unknown): value is Rule.RuleModule =>
  typeof value === 'object' && value !== null && 'create' in value;

const messageOf = (found: string, other: string, where: string): string =>
  `This package imports the breaker of \`${found}\` and also the breaker of \`${other}\` at ${where}, so two breakers can trip on the same calls with different rules. Fix: remove the import of \`${found}\` and wrap these calls with the breaker of \`${other}\`, so the package keeps one breaker`;

function lintPasses(root: string, passes: readonly Pass[]): Report[][] {
  const rule = mixedBreakersRule();
  const plugin = eslintCompatPlugin({
    meta: { name: 'better-effect-lint-harness' },
    rules: { 'no-mixed-breakers': rule },
  });
  const eslintRule = plugin.rules['no-mixed-breakers'];
  assert(isRuleModule(eslintRule), 'the rule has no create function');
  const linter = new Linter({ cwd: root });
  const config: Linter.Config[] = [
    {
      files: ['**/*.ts'],
      languageOptions: { parser: tseslint.parser },
      plugins: { h: { rules: { 'no-mixed-breakers': eslintRule } } },
      rules: { 'h/no-mixed-breakers': 'error' },
    },
  ];
  return passes.map((pass) =>
    linter.verify(pass.code, config, { filename: join(root, pass.file) }).map((message) => ({
      messageId: message.messageId ?? '',
      message: message.message,
      line: message.line,
      column: message.column,
      fix: message.fix,
      suggestions: message.suggestions,
    })),
  );
}

describe('[no-mixed-breakers][DL-73] a package imports one circuit breaker', () => {
  const roots: string[] = [];
  afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  });

  const workspace = (...packages: readonly string[]): string => {
    const root = mkdtempSync(join(tmpdir(), 'mixed-breakers-'));
    roots.push(root);
    for (const name of packages) {
      mkdirSync(join(root, name, 'src'), { recursive: true });
      writeFileSync(join(root, name, 'package.json'), '{}');
    }
    return root;
  };

  it('[MB-01] invalid, our breaker and then the default export of opossum in one file reports the second import once at 2:1 with the exact message', () => {
    const root = workspace('app');
    const results = lintPasses(root, [{ file: 'app/src/a.ts', code: lines(OURS, OPOSSUM) }]);
    expect(results).toStrictEqual([
      [
        {
          messageId: 'mixedBreakers',
          message: messageOf('opossum', '@better-effect/schedule', 'app/src/a.ts:1'),
          line: 2,
          column: 1,
          fix: undefined,
          suggestions: undefined,
        },
      ],
    ]);
  });

  it('[MB-02] invalid, our breaker in one file and cockatiel in another file of the package reports the second file once', () => {
    const root = workspace('app');
    const results = lintPasses(root, [
      { file: 'app/src/a.ts', code: OURS },
      { file: 'app/src/b.ts', code: COCKATIEL },
    ]);
    expect(results[0]).toStrictEqual([]);
    expect(results[1]).toStrictEqual([
      {
        messageId: 'mixedBreakers',
        message: messageOf('cockatiel', '@better-effect/schedule', 'app/src/a.ts:1'),
        line: 1,
        column: 1,
        fix: undefined,
        suggestions: undefined,
      },
    ]);
  });

  it('[MB-03] invalid, two breaker libraries and no breaker of ours report the second import', () => {
    const root = workspace('app');
    const results = lintPasses(root, [
      { file: 'app/src/a.ts', code: OPOSSUM },
      { file: 'app/src/b.ts', code: COCKATIEL },
    ]);
    expect(results[0]).toStrictEqual([]);
    expect(results[1]).toStrictEqual([
      expect.objectContaining({
        messageId: 'mixedBreakers',
        message: messageOf('cockatiel', 'opossum', 'app/src/a.ts:1'),
        line: 1,
        column: 1,
      }),
    ]);
  });

  it('[MB-04] invalid, a namespace import of a library whose every export counts is reported after our breaker', () => {
    const root = workspace('app');
    const results = lintPasses(root, [
      { file: 'app/src/a.ts', code: OURS },
      { file: 'app/src/b.ts', code: "import * as O from 'opossum';" },
    ]);
    expect(results[1]).toStrictEqual([
      expect.objectContaining({
        messageId: 'mixedBreakers',
        message: messageOf('opossum', '@better-effect/schedule', 'app/src/a.ts:1'),
        line: 1,
        column: 1,
      }),
    ]);
  });

  it('[MB-05] invalid, three sources in one package report the second and the third import, each naming the first source', () => {
    const root = workspace('app');
    const results = lintPasses(root, [
      { file: 'app/src/a.ts', code: OURS },
      { file: 'app/src/b.ts', code: COCKATIEL },
      { file: 'app/src/c.ts', code: BRAKES },
    ]);
    expect(results[0]).toStrictEqual([]);
    expect(results[1]).toStrictEqual([
      expect.objectContaining({
        message: messageOf('cockatiel', '@better-effect/schedule', 'app/src/a.ts:1'),
      }),
    ]);
    expect(results[2]).toStrictEqual([
      expect.objectContaining({
        message: messageOf('brakes', '@better-effect/schedule', 'app/src/a.ts:1'),
      }),
    ]);
  });

  it('[MB-06] valid, our breaker in two files of one package reports nothing', () => {
    const root = workspace('app');
    const results = lintPasses(root, [
      { file: 'app/src/a.ts', code: OURS },
      { file: 'app/src/b.ts', code: OURS },
    ]);
    expect(results).toStrictEqual([[], []]);
  });

  it('[MB-07] valid, one library used twice in one file and in two files reports nothing', () => {
    const root = workspace('app');
    const results = lintPasses(root, [
      { file: 'app/src/a.ts', code: lines(OPOSSUM, "import * as O from 'opossum';") },
      { file: 'app/src/b.ts', code: OPOSSUM },
    ]);
    expect(results).toStrictEqual([[], []]);
  });

  it('[MB-08] valid, our breaker in one package and a library in another package reports nothing', () => {
    const root = workspace('app', 'web');
    const results = lintPasses(root, [
      { file: 'app/src/a.ts', code: OURS },
      { file: 'web/src/b.ts', code: OPOSSUM },
    ]);
    expect(results).toStrictEqual([[], []]);
  });

  it('[MB-09] valid, type-only specifiers and type-only declarations never count', () => {
    const root = workspace('app');
    const results = lintPasses(root, [
      { file: 'app/src/a.ts', code: OURS },
      {
        file: 'app/src/b.ts',
        code: lines(
          "import type CB from 'opossum';",
          "import { type CircuitBreakerPolicy } from 'cockatiel';",
        ),
      },
    ]);
    expect(results).toStrictEqual([[], []]);
  });

  it('[MB-10] valid, an export that is not a breaker and a namespace import of cockatiel never count; only opossum against ours reports', () => {
    const root = workspace('app');
    const results = lintPasses(root, [
      { file: 'app/src/a.ts', code: OURS },
      {
        file: 'app/src/b.ts',
        code: lines(
          "import { retry } from 'cockatiel';",
          "import * as cockatiel from 'cockatiel';",
        ),
      },
      {
        file: 'app/src/c.ts',
        code: lines(OPOSSUM, "import { retry as again } from '@better-effect/schedule';"),
      },
    ]);
    expect(results[0]).toStrictEqual([]);
    expect(results[1]).toStrictEqual([]);
    expect(results[2]).toStrictEqual([
      expect.objectContaining({
        message: messageOf('opossum', '@better-effect/schedule', 'app/src/a.ts:1'),
        line: 1,
        column: 1,
      }),
    ]);
  });

  it('[MB-11] valid, a side-effect import has no specifier and does not count', () => {
    const root = workspace('app');
    const results = lintPasses(root, [
      { file: 'app/src/a.ts', code: lines(OURS, "import 'opossum';") },
    ]);
    expect(results).toStrictEqual([[]]);
  });

  it('[MB-12] exceptional, a file linted again with new text drops its old imports', () => {
    const root = workspace('app');
    const results = lintPasses(root, [
      { file: 'app/src/a.ts', code: OURS },
      { file: 'app/src/a.ts', code: OPOSSUM },
    ]);
    expect(results).toStrictEqual([[], []]);
  });

  it('[MB-13] valid, the rule takes no options, has the one message id, and its reports carry no fix and no suggestions', () => {
    expect(acceptsOptions('no-mixed-breakers', noMixedBreakersRule, [{}])).toBe(false);
    expect(Object.keys(noMixedBreakersRule.meta?.messages ?? {})).toStrictEqual(['mixedBreakers']);
    const root = workspace('app');
    const [reports] = lintPasses(root, [{ file: 'app/src/a.ts', code: lines(OURS, OPOSSUM) }]);
    expect(reports).toHaveLength(1);
    expect(reports?.[0]?.fix).toBeUndefined();
    expect(reports?.[0]?.suggestions).toBeUndefined();
  });

  it('[MB-14] valid, BREAKER_SOURCES lists the known sources in order, and every level is frozen', () => {
    expect(BREAKER_SOURCES).toStrictEqual([
      { module: '@better-effect/schedule', exports: ['breaker'] },
      { module: 'opossum', exports: ['*'] },
      { module: 'brakes', exports: ['*'] },
      {
        module: 'cockatiel',
        exports: [
          'circuitBreaker',
          'CircuitBreakerPolicy',
          'ConsecutiveBreaker',
          'CountBreaker',
          'SamplingBreaker',
        ],
      },
    ]);
    expect(Object.isFrozen(BREAKER_SOURCES)).toBe(true);
    for (const source of BREAKER_SOURCES) {
      expect(Object.isFrozen(source)).toBe(true);
      expect(Object.isFrozen(source.exports)).toBe(true);
    }
  });
});
