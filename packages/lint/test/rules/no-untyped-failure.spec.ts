import path from 'node:path';
import { eslintCompatPlugin } from '@oxlint/plugins';
import { describe, expect, it } from '@rstest/core';
import { Linter } from 'eslint';
import type { Rule } from 'eslint';
import tseslint from 'typescript-eslint';
import { noUntypedFailureRule } from '../../src/rules/no-untyped-failure.ts';
import { acceptsOptions } from '../support/options.ts';

const RULE = 'no-untyped-failure';
const PLUGIN = 'spec';
const FIXTURE_DIR = path.resolve(import.meta.dirname, '../fixtures/typed-core');
const FIXTURE_FILE = path.join(FIXTURE_DIR, 'file.ts');
const PACKAGE_ROOT = path.resolve(FIXTURE_DIR, '../../..');
const PRELUDE_LINES = 4;
const GUIDE =
  'https://github.com/better-effect/effect/blob/main/docs/rules/lint-rules.md#no-untyped-failure';

const lines = (...rows: string[]): string => rows.join('\n');

const messageOf = (name: string, declared: string): string =>
  `The op '${name}' declares its failures as \`${declared}\`, so callers cannot handle each failure by name. Fix: Replace \`${declared}\` with a union of failure classes in the op spec, written as \`errors: NotFound | Timeout\`. Guide: ${GUIDE}`;

const PRELUDE = lines(
  "import { op } from '@better-effect/core';",
  "import type { Op, OpSpec } from '@better-effect/core';",
  "interface NotFound { readonly name: 'NotFound' }",
  "interface Timeout { readonly name: 'Timeout' }",
);

interface RunOptions {
  readonly typed: boolean;
  readonly cwd: string;
}

const TYPED: RunOptions = { typed: true, cwd: FIXTURE_DIR };
const UNTYPED: RunOptions = { typed: false, cwd: FIXTURE_DIR };
const FROM_PACKAGE_ROOT: RunOptions = { typed: true, cwd: PACKAGE_ROOT };

const isRule = (value: unknown): value is Rule.RuleModule =>
  typeof value === 'object' &&
  value !== null &&
  'create' in value &&
  typeof value.create === 'function';

const rulesOf = (): Readonly<Record<string, Rule.RuleModule>> => {
  const plugin = eslintCompatPlugin({
    meta: { name: PLUGIN },
    rules: { [RULE]: noUntypedFailureRule },
  });
  const rules: Record<string, Rule.RuleModule> = {};
  for (const [name, found] of Object.entries<unknown>(plugin.rules)) {
    if (isRule(found)) {
      rules[name] = found;
    }
  }
  return rules;
};

const lint = (body: string, options: RunOptions = TYPED): readonly Linter.LintMessage[] => {
  const linter = new Linter({ configType: 'flat', cwd: options.cwd });
  return linter.verify(
    lines(PRELUDE, body),
    [
      {
        files: ['**/*.ts'],
        plugins: { [PLUGIN]: { rules: rulesOf() } },
        languageOptions: {
          parser: tseslint.parser,
          parserOptions: options.typed
            ? { projectService: true, tsconfigRootDir: FIXTURE_DIR }
            : {},
        },
        rules: { [`${PLUGIN}/${RULE}`]: 'error' },
      },
    ],
    { filename: FIXTURE_FILE },
  );
};

const reportsOf = (messages: readonly Linter.LintMessage[]) =>
  messages.map(({ ruleId, messageId, message, line, column }) => ({
    ruleId,
    messageId,
    message,
    line,
    column,
  }));

interface Expected {
  readonly line: number;
  readonly column: number;
  readonly name: string;
  readonly declared: string;
}

const reportOf = ({ line, column, name, declared }: Expected) => ({
  ruleId: `${PLUGIN}/${RULE}`,
  messageId: 'untypedFailure',
  message: messageOf(name, declared),
  line: line + PRELUDE_LINES,
  column,
});

const LOAD_UNKNOWN = "export const load = op<{ errors: unknown }>('load')(async () => 1);";

describe('[no-untyped-failure][DL-452] the rule reports an op whose declared failure type is unknown or any', () => {
  it('[NUF-01] errors: unknown is reported on the type argument with the op name', () => {
    expect(reportsOf(lint(LOAD_UNKNOWN))).toStrictEqual([
      reportOf({ line: 1, column: 24, name: 'load', declared: 'unknown' }),
    ]);
  });

  it('[NUF-02] errors: any is reported as any', () => {
    const body = "export const load = op<{ errors: any }>('load')(async () => 1);";
    expect(reportsOf(lint(body))).toStrictEqual([
      reportOf({ line: 1, column: 24, name: 'load', declared: 'any' }),
    ]);
  });

  it('[NUF-03] a union with unknown is reported as unknown', () => {
    const body = "export const load = op<{ errors: NotFound | unknown }>('load')(async () => 1);";
    expect(reportsOf(lint(body))).toStrictEqual([
      reportOf({ line: 1, column: 24, name: 'load', declared: 'unknown' }),
    ]);
  });

  it('[NUF-04] a union with any is reported as any', () => {
    const body = "export const load = op<{ errors: NotFound | any }>('load')(async () => 1);";
    expect(reportsOf(lint(body))).toStrictEqual([
      reportOf({ line: 1, column: 24, name: 'load', declared: 'any' }),
    ]);
  });

  it('[NUF-05] a spec reached through a type alias is reported on the alias use', () => {
    const body = lines(
      'type Spec = { errors: unknown };',
      "export const load = op<Spec>('load')(async () => 1);",
    );
    expect(reportsOf(lint(body))).toStrictEqual([
      reportOf({ line: 2, column: 24, name: 'load', declared: 'unknown' }),
    ]);
  });

  it('[NUF-06] OpSpec itself is reported, because its errors are unknown', () => {
    const body = "export const load = op<OpSpec>('load')(async () => 1);";
    expect(reportsOf(lint(body))).toStrictEqual([
      reportOf({ line: 1, column: 24, name: 'load', declared: 'unknown' }),
    ]);
  });

  it('[NUF-07] an optional errors member of type unknown is reported', () => {
    const body = "export const load = op<{ errors?: unknown }>('load')(async () => 1);";
    expect(reportsOf(lint(body))).toStrictEqual([
      reportOf({ line: 1, column: 24, name: 'load', declared: 'unknown' }),
    ]);
  });

  it('[NUF-08] a builder kept in a variable is reported once, at its own call', () => {
    const body = lines(
      "const build = op<{ errors: unknown }>('load');",
      'export const load = build(async () => 1);',
    );
    expect(reportsOf(lint(body))).toStrictEqual([
      reportOf({ line: 1, column: 18, name: 'load', declared: 'unknown' }),
    ]);
  });

  it('[NUF-09] an op imported under another name is reported', () => {
    const body = lines(
      "import { op as makeOp } from '@better-effect/core';",
      "export const load = makeOp<{ errors: unknown }>('load')(async () => 1);",
    );
    expect(reportsOf(lint(body))).toStrictEqual([
      reportOf({ line: 2, column: 28, name: 'load', declared: 'unknown' }),
    ]);
  });

  it('[NUF-10] two ops are reported in source order, each with its own declared type', () => {
    const body = lines(
      "export const a = op<{ errors: unknown }>('a')(async () => 1);",
      "export const b = op<{ errors: any }>('b')(async () => 1);",
    );
    expect(reportsOf(lint(body))).toStrictEqual([
      reportOf({ line: 1, column: 21, name: 'a', declared: 'unknown' }),
      reportOf({ line: 2, column: 21, name: 'b', declared: 'any' }),
    ]);
  });

  it('[NUF-11] a name that is not a string literal is reported by its source text', () => {
    const body = lines(
      "const NAME = 'load';",
      'export const load = op<{ errors: unknown }>(NAME)(async () => 1);',
    );
    expect(reportsOf(lint(body))).toStrictEqual([
      reportOf({ line: 2, column: 24, name: 'NAME', declared: 'unknown' }),
    ]);
  });

  it('[NUF-12] a spec that is any itself is reported as any', () => {
    const body = "export const load = op<any>('load')(async () => 1);";
    expect(reportsOf(lint(body))).toStrictEqual([
      reportOf({ line: 1, column: 24, name: 'load', declared: 'any' }),
    ]);
  });

  it('[NUF-13] a union of failure classes is not reported', () => {
    const body = "export const load = op<{ errors: NotFound | Timeout }>('load')(async () => 1);";
    expect(reportsOf(lint(body))).toStrictEqual([]);
  });

  it('[NUF-14] an op with no type argument, and an op with one failure class, are not reported', () => {
    const body = lines(
      "export const load = op('load')(async () => 1);",
      "export const other = op<{ errors: NotFound }>('other')(async () => 1);",
    );
    expect(reportsOf(lint(body))).toStrictEqual([]);
  });

  it('[NUF-15] a spec with no errors member is not reported', () => {
    const body = lines(
      "export const a = op<{}>('a')(async () => 1);",
      "export const b = op<{ deps: { clock: () => number } }>('b')(async () => 1);",
    );
    expect(reportsOf(lint(body))).toStrictEqual([]);
  });

  it('[NUF-16] never, and an array of unknown values, are typed failures', () => {
    const body = lines(
      "export const a = op<{ errors: never }>('a')(async () => 1);",
      "export const b = op<{ errors: readonly unknown[] }>('b')(async () => 1);",
    );
    expect(reportsOf(lint(body))).toStrictEqual([]);
  });

  it('[NUF-17] a type parameter as the failure type is not reported', () => {
    const body = "export function make<E>() { return op<{ errors: E }>('make')(async () => 1); }";
    expect(reportsOf(lint(body))).toStrictEqual([]);
  });

  it('[NUF-18] a local binding called op that shadows the import is not judged', () => {
    const body =
      "export function build(op: <S>(name: string) => (body: () => number) => number) { return op<{ errors: unknown }>('load')(() => 1); }";
    expect(reportsOf(lint(body))).toStrictEqual([]);
  });

  it('[NUF-19] a declared Op type with unknown failures is not judged', () => {
    const body = lines('declare const load: Op<string, unknown>;', 'export const again = load;');
    expect(reportsOf(lint(body))).toStrictEqual([]);
  });

  it('[NUF-20] a test file is not reported, and the same code outside a test path is', () => {
    expect(reportsOf(lint(LOAD_UNKNOWN, FROM_PACKAGE_ROOT))).toStrictEqual([]);
    expect(reportsOf(lint(LOAD_UNKNOWN, TYPED))).toHaveLength(1);
  });

  it('[NUF-21] a run without type information reports nothing and does not throw', () => {
    expect(() => lint(LOAD_UNKNOWN, UNTYPED)).not.toThrow();
    expect(reportsOf(lint(LOAD_UNKNOWN, UNTYPED))).toStrictEqual([]);
  });

  it('[NUF-22] the message names the op, gives one fix with exact code and ends with the guide link', () => {
    const anyBody = "export const load = op<{ errors: any }>('load')(async () => 1);";
    expect(lint(LOAD_UNKNOWN).map(({ message }) => message)).toStrictEqual([
      messageOf('load', 'unknown'),
    ]);
    expect(lint(anyBody).map(({ message }) => message)).toStrictEqual([messageOf('load', 'any')]);
    expect(messageOf('load', 'unknown').endsWith(GUIDE)).toBe(true);
  });

  it('[NUF-23] the rule takes no options, has one message id and offers no fix or suggestion', () => {
    expect(acceptsOptions(RULE, noUntypedFailureRule, [{}])).toBe(false);
    expect(Object.keys(noUntypedFailureRule.meta?.messages ?? {})).toStrictEqual([
      'untypedFailure',
    ]);
    const [found] = lint(LOAD_UNKNOWN);
    expect(found).toBeDefined();
    expect(found?.fix).toBeUndefined();
    expect(found?.suggestions).toBeUndefined();
  });

  it('[NUF-29] [regression] anyUnknownInErrorContext: an op that declares its failures as unknown is reported', () => {
    expect(reportsOf(lint(LOAD_UNKNOWN)).map(({ ruleId }) => ruleId)).toStrictEqual([
      `${PLUGIN}/${RULE}`,
    ]);
  });

  it('[NUF-31] [regression] an op reached through a namespace import is reported', () => {
    const body = lines(
      "import * as core from '@better-effect/core';",
      "export const load = core.op<{ errors: unknown }>('load')(async () => 1);",
    );
    expect(reportsOf(lint(body))).toStrictEqual([
      reportOf({ line: 2, column: 29, name: 'load', declared: 'unknown' }),
    ]);
  });

  it('[NUF-32] [regression] an alias of any is reported as any', () => {
    const body = lines(
      'type Loose = any;',
      "export const load = op<{ errors: Loose }>('load')(async () => 1);",
    );
    expect(reportsOf(lint(body))).toStrictEqual([
      reportOf({ line: 2, column: 24, name: 'load', declared: 'any' }),
    ]);
  });
});

describe('[no-untyped-failure] a failure type that does not resolve', () => {
  it('[NUF-30] a name that does not resolve is not reported, because the compiler reports it', () => {
    const member = "export const load = op<{ errors: Missing }>('load')(async () => 1);";
    const union = "export const load = op<{ errors: NotFound | Missing }>('load')(async () => 1);";
    const spec = "export const load = op<Missing>('load')(async () => 1);";
    expect([member, union, spec].map((body) => reportsOf(lint(body)))).toStrictEqual([[], [], []]);
  });
});
