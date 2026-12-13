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
  RATE_LIMITER_SOURCES,
  mixedRateLimitersRule,
  noMixedRateLimitersRule,
} from '../../src/rules/no-mixed-rate-limiters.ts';

const lines = (...rows: string[]): string => rows.join('\n');

const OURS = "import { limiter } from '@better-effect/schedule';";
const BOTTLENECK = "import Bottleneck from 'bottleneck';";
const FLEXIBLE = "import { RateLimiterMemory } from 'rate-limiter-flexible';";
const THROTTLE = "import pThrottle from 'p-throttle';";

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
  `This package imports the rate limiter of \`${found}\` and also the rate limiter of \`${other}\` at ${where}, so the same calls can be limited twice with different rules. Fix: remove the import of \`${found}\` and limit these calls with the rate limiter of \`${other}\`, so the package keeps one rate limiter`;

function lintPasses(root: string, passes: readonly Pass[]): Report[][] {
  const rule = mixedRateLimitersRule();
  const plugin = eslintCompatPlugin({
    meta: { name: 'better-effect-lint-harness' },
    rules: { 'no-mixed-rate-limiters': rule },
  });
  const eslintRule = plugin.rules['no-mixed-rate-limiters'];
  assert(isRuleModule(eslintRule), 'the rule has no create function');
  const linter = new Linter({ cwd: root });
  const config: Linter.Config[] = [
    {
      files: ['**/*.ts'],
      languageOptions: { parser: tseslint.parser },
      plugins: { h: { rules: { 'no-mixed-rate-limiters': eslintRule } } },
      rules: { 'h/no-mixed-rate-limiters': 'error' },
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

describe('[no-mixed-rate-limiters][DL-88] a package imports one rate limiter', () => {
  const roots: string[] = [];
  afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  });

  const workspace = (...packages: readonly string[]): string => {
    const root = mkdtempSync(join(tmpdir(), 'mixed-rate-limiters-'));
    roots.push(root);
    for (const name of packages) {
      mkdirSync(join(root, name, 'src'), { recursive: true });
      writeFileSync(join(root, name, 'package.json'), '{}');
    }
    return root;
  };

  it('[ML-01] invalid, our limiter and then the default export of bottleneck in one file report the second import once at 2:1 with the exact message', () => {
    const root = workspace('app');
    const results = lintPasses(root, [{ file: 'app/src/a.ts', code: lines(OURS, BOTTLENECK) }]);
    expect(results).toStrictEqual([
      [
        {
          messageId: 'mixedRateLimiters',
          message: messageOf('bottleneck', '@better-effect/schedule', 'app/src/a.ts:1'),
          line: 2,
          column: 1,
          fix: undefined,
          suggestions: undefined,
        },
      ],
    ]);
  });

  it('[ML-02] invalid, our limiter in one file and RateLimiterMemory from rate-limiter-flexible in another file reports the second file once', () => {
    const root = workspace('app');
    const results = lintPasses(root, [
      { file: 'app/src/a.ts', code: OURS },
      { file: 'app/src/b.ts', code: FLEXIBLE },
    ]);
    expect(results[0]).toStrictEqual([]);
    expect(results[1]).toStrictEqual([
      expect.objectContaining({
        messageId: 'mixedRateLimiters',
        message: messageOf('rate-limiter-flexible', '@better-effect/schedule', 'app/src/a.ts:1'),
        line: 1,
        column: 1,
      }),
    ]);
  });

  it('[ML-03] invalid, two limiter libraries and no limiter of ours report the second library', () => {
    const root = workspace('app');
    const results = lintPasses(root, [
      { file: 'app/src/a.ts', code: BOTTLENECK },
      { file: 'app/src/b.ts', code: FLEXIBLE },
    ]);
    expect(results[0]).toStrictEqual([]);
    expect(results[1]).toStrictEqual([
      expect.objectContaining({
        messageId: 'mixedRateLimiters',
        message: messageOf('rate-limiter-flexible', 'bottleneck', 'app/src/a.ts:1'),
        line: 1,
        column: 1,
      }),
    ]);
  });

  it('[ML-04] valid, one library in two files of one package, and our limiter in one package with a library in another, report nothing', () => {
    const first = workspace('app');
    const firstResults = lintPasses(first, [
      { file: 'app/src/a.ts', code: THROTTLE },
      { file: 'app/src/b.ts', code: THROTTLE },
    ]);
    expect(firstResults).toStrictEqual([[], []]);

    const second = workspace('app', 'web');
    const secondResults = lintPasses(second, [
      { file: 'app/src/a.ts', code: OURS },
      { file: 'web/src/b.ts', code: BOTTLENECK },
    ]);
    expect(secondResults).toStrictEqual([[], []]);
  });

  it('[ML-05] valid, type-only specifiers and type-only declarations never count', () => {
    const root = workspace('app');
    const results = lintPasses(root, [
      { file: 'app/src/a.ts', code: OURS },
      {
        file: 'app/src/b.ts',
        code: lines(
          "import type Bottleneck from 'bottleneck';",
          "import { type TokenBucket } from 'limiter';",
        ),
      },
    ]);
    expect(results).toStrictEqual([[], []]);
  });

  it('[ML-06] valid, an export that is not a limiter and a side-effect import never count', () => {
    const root = workspace('app');
    const results = lintPasses(root, [
      { file: 'app/src/a.ts', code: BOTTLENECK },
      {
        file: 'app/src/b.ts',
        code: lines("import { retry } from '@better-effect/schedule';", "import 'p-throttle';"),
      },
    ]);
    expect(results).toStrictEqual([[], []]);
  });

  it('[ML-07] invalid, RateLimiter from limiter counts as a limiter of its own and reports against our limiter', () => {
    const root = workspace('app');
    const results = lintPasses(root, [
      { file: 'app/src/a.ts', code: OURS },
      { file: 'app/src/b.ts', code: "import { RateLimiter } from 'limiter';" },
    ]);
    expect(results[0]).toStrictEqual([]);
    expect(results[1]).toStrictEqual([
      expect.objectContaining({
        messageId: 'mixedRateLimiters',
        message: messageOf('limiter', '@better-effect/schedule', 'app/src/a.ts:1'),
        line: 1,
        column: 1,
      }),
    ]);
  });

  it('[ML-08] exceptional, a file linted again with new text drops its old imports', () => {
    const root = workspace('app');
    const results = lintPasses(root, [
      { file: 'app/src/a.ts', code: OURS },
      { file: 'app/src/a.ts', code: BOTTLENECK },
    ]);
    expect(results).toStrictEqual([[], []]);
  });

  it('[ML-09] valid, the rule takes no options, has the one message id, and its reports carry no fix and no suggestions', () => {
    expect(acceptsOptions('no-mixed-rate-limiters', noMixedRateLimitersRule, [{}])).toBe(false);
    expect(Object.keys(noMixedRateLimitersRule.meta?.messages ?? {})).toStrictEqual([
      'mixedRateLimiters',
    ]);
    const root = workspace('app');
    const [reports] = lintPasses(root, [{ file: 'app/src/a.ts', code: lines(OURS, BOTTLENECK) }]);
    expect(reports).toHaveLength(1);
    expect(reports?.[0]?.fix).toBeUndefined();
    expect(reports?.[0]?.suggestions).toBeUndefined();
  });

  it('[ML-10] valid, RATE_LIMITER_SOURCES lists the known sources in order, and every level is frozen', () => {
    expect(RATE_LIMITER_SOURCES).toStrictEqual([
      { module: '@better-effect/schedule', exports: ['limiter'] },
      { module: 'bottleneck', exports: ['*'] },
      { module: 'limiter', exports: ['RateLimiter', 'TokenBucket'] },
      { module: 'p-throttle', exports: ['*'] },
      { module: 'rate-limiter-flexible', exports: ['*'] },
    ]);
    expect(Object.isFrozen(RATE_LIMITER_SOURCES)).toBe(true);
    for (const source of RATE_LIMITER_SOURCES) {
      expect(Object.isFrozen(source)).toBe(true);
      expect(Object.isFrozen(source.exports)).toBe(true);
    }
  });
});
