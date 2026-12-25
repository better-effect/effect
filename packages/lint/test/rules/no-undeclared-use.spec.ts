import path from 'node:path';
import { eslintCompatPlugin } from '@oxlint/plugins';
import { describe, expect, it } from '@rstest/core';
import { Linter } from 'eslint';
import type { Rule } from 'eslint';
import tseslint from 'typescript-eslint';
import { noUndeclaredUseRule } from '../../src/rules/no-undeclared-use.ts';

const RULE = 'no-undeclared-use';
const PLUGIN = 'spec';
const FIXTURE_DIR = path.resolve(import.meta.dirname, '../fixtures/typed-core');
const FIXTURE_FILE = path.join(FIXTURE_DIR, 'file.ts');
const ERROR_MESSAGE =
  "use: error not declared: DbError. Fix: declare it in the `errors` of the op's spec";
const DEP_MESSAGE = "use: dep not declared: db. Fix: declare it in the `deps` of the op's spec";

const lines = (...rows: string[]): string => rows.join('\n');

const isRule = (value: unknown): value is Rule.RuleModule =>
  typeof value === 'object' &&
  value !== null &&
  'create' in value &&
  typeof value.create === 'function';

const rulesOf = (): Readonly<Record<string, Rule.RuleModule>> => {
  const plugin = eslintCompatPlugin({
    meta: { name: PLUGIN },
    rules: { [RULE]: noUndeclaredUseRule },
  });
  const rules: Record<string, Rule.RuleModule> = {};
  for (const [name, found] of Object.entries<unknown>(plugin.rules)) {
    if (isRule(found)) {
      rules[name] = found;
    }
  }
  return rules;
};

const PRELUDE = lines(
  "import { op } from '@better-effect/core';",
  "import type { Op, OpContext } from '@better-effect/core';",
  "interface DbError { readonly name: 'DbError' }",
  "interface NetError { readonly name: 'NetError' }",
  'interface Db { readonly query: (sql: string) => number }',
  'interface Cache { readonly get: (key: string) => string }',
  'declare const failsDb: Op<number, DbError, {}>;',
  'declare const needsDb: Op<number, never, { db: Db }>;',
);

const lint = (body: string, typed: boolean): readonly Linter.LintMessage[] => {
  const linter = new Linter({ configType: 'flat', cwd: FIXTURE_DIR });
  return linter.verify(
    lines(PRELUDE, body),
    [
      {
        files: ['**/*.ts'],
        plugins: { [PLUGIN]: { rules: rulesOf() } },
        languageOptions: {
          parser: tseslint.parser,
          parserOptions: typed ? { projectService: true, tsconfigRootDir: FIXTURE_DIR } : {},
        },
        rules: { [`${PLUGIN}/${RULE}`]: 'error' },
      },
    ],
    { filename: FIXTURE_FILE },
  );
};

const locationOf = (body: string, needle: string): { line: number; column: number } => {
  const before = lines(PRELUDE, body).split(needle)[0] ?? '';
  const rows = before.split('\n');
  return { line: rows.length, column: (rows.at(-1)?.length ?? 0) + 1 };
};

const reportsOf = (messages: readonly Linter.LintMessage[]) =>
  messages.map(({ ruleId, messageId, message, line, column }) => ({
    ruleId,
    messageId,
    message,
    line,
    column,
  }));

describe('[no-undeclared-use][DL-309] the rule reports a use() whose sub-op needs an undeclared failure or dep', () => {
  it('[no-undeclared-use][NU-01] an undeclared failure is reported on the argument of use with the error message', () => {
    const body = lines(
      "export const parent = op<{ errors: NetError }>('parent')(async (ctx) => {",
      '  await ctx.use(failsDb);',
      '  return 1;',
      '});',
    );
    expect(reportsOf(lint(body, true))).toStrictEqual([
      {
        ruleId: `${PLUGIN}/${RULE}`,
        messageId: 'undeclaredError',
        message: ERROR_MESSAGE,
        ...locationOf(body, 'failsDb);'),
      },
    ]);
  });

  it('[no-undeclared-use][NU-02] an undeclared dep is reported on the argument of use with the dep message', () => {
    const body = lines(
      "export const parent = op<{ deps: { cache: Cache } }>('parent')(async (ctx) => {",
      '  await ctx.use(needsDb);',
      '  return 1;',
      '});',
    );
    expect(reportsOf(lint(body, true))).toStrictEqual([
      {
        ruleId: `${PLUGIN}/${RULE}`,
        messageId: 'undeclaredDep',
        message: DEP_MESSAGE,
        ...locationOf(body, 'needsDb);'),
      },
    ]);
  });

  it('[no-undeclared-use][NU-03] an op that declares every need is not reported', () => {
    const body = lines(
      "export const parent = op<{ errors: DbError; deps: { db: Db } }>('parent')(async (ctx) => {",
      '  await ctx.use(failsDb);',
      '  await ctx.use(needsDb);',
      '  return 1;',
      '});',
    );
    expect(lint(body, true)).toStrictEqual([]);
  });

  it('[no-undeclared-use][NU-03] a use that @ts-expect-error covers is not reported', () => {
    const body = lines(
      "export const parent = op('parent')(async (ctx) => {",
      '  // @ts-expect-error DbError is not declared on purpose',
      '  await ctx.use(failsDb);',
      '  return 1;',
      '});',
    );
    expect(lint(body, true)).toStrictEqual([]);
  });

  it('[no-undeclared-use][NU-04] a run without type information reports nothing and does not throw', () => {
    const body = lines(
      "export const parent = op<{ errors: NetError }>('parent')(async (ctx) => {",
      '  await ctx.use(failsDb);',
      '  return 1;',
      '});',
    );
    expect(() => lint(body, false)).not.toThrow();
    expect(lint(body, false)).toStrictEqual([]);
  });

  it('[no-undeclared-use][NU-05] an undeclared failure in a helper that takes an OpContext is reported on the argument of use', () => {
    const body = lines(
      'export async function save(ctx: OpContext<NetError, {}>): Promise<number> {',
      '  return ctx.use(failsDb);',
      '}',
    );
    expect(reportsOf(lint(body, true))).toStrictEqual([
      {
        ruleId: `${PLUGIN}/${RULE}`,
        messageId: 'undeclaredError',
        message: ERROR_MESSAGE,
        ...locationOf(body, 'failsDb);'),
      },
    ]);
  });

  it('[no-undeclared-use][NU-06] an undeclared dep of a sub-op in waitUntil is reported on the argument of waitUntil', () => {
    const body = lines(
      "export const parent = op<{ deps: { cache: Cache } }>('parent')(async (ctx) => {",
      '  ctx.waitUntil(needsDb);',
      '  return 1;',
      '});',
    );
    expect(reportsOf(lint(body, true))).toStrictEqual([
      {
        ruleId: `${PLUGIN}/${RULE}`,
        messageId: 'undeclaredDep',
        message: DEP_MESSAGE,
        ...locationOf(body, 'needsDb);'),
      },
    ]);
  });
});
