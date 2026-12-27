import { describe, expect, it } from '@rstest/core';
import { findUndeclaredUses } from '../../src/kit/undeclared-uses.ts';
import { coreProgram, summarize } from '../support/core-program.ts';
import type { UseSummary } from '../support/core-program.ts';

const lines = (...rows: string[]): string => rows.join('\n');

const PRELUDE = lines(
  "import { op } from '@better-effect/core';",
  "import type { Op, OpContext } from '@better-effect/core';",
  "interface DbError { readonly name: 'DbError' }",
  "interface NetError { readonly name: 'NetError' }",
  'interface Db { readonly query: (sql: string) => number }',
  'interface Cache { readonly get: (key: string) => string }',
  'declare const failsDb: Op<number, DbError, {}>;',
  'declare const needsDb: Op<number, never, { db: Db }>;',
  'declare const failsAndNeeds: Op<number, DbError, { db: Db }>;',
);

const itemsOf = (body: string): readonly UseSummary[] => {
  const { program, file } = coreProgram(lines(PRELUDE, body));
  return summarize(findUndeclaredUses(program, file), file);
};

const errorItem = (builder: string | undefined): UseSummary => ({
  kind: 'error',
  name: 'DbError',
  argument: 'failsDb',
  builder,
});

const depItem = (argument: string, builder: string | undefined): UseSummary => ({
  kind: 'dep',
  name: 'db',
  argument,
  builder,
});

describe('[undeclared-uses][DL-327] findUndeclaredUses also reads helpers that take an OpContext, and waitUntil()', () => {
  it('[UU-12] an undeclared failure in a function that takes an OpContext gives one error item without an op', () => {
    const sources: readonly string[] = [
      lines(
        'export async function helper(ctx: OpContext<NetError, {}>): Promise<number> {',
        '  return ctx.use(failsDb);',
        '}',
      ),
      'export const helper = async ({ use }: OpContext<NetError, {}>) => use(failsDb);',
      lines(
        'export const helper = async (id: string, ctx: OpContext<NetError, {}>) => {',
        '  await ctx.use(failsDb);',
        '  return id;',
        '};',
      ),
      lines(
        'export const helper = async (ctx: OpContext<NetError, {}>) => {',
        '  const { use } = ctx;',
        '  return use(failsDb);',
        '};',
      ),
      lines(
        'export class Store {',
        '  async save(ctx: OpContext<NetError, {}>): Promise<number> {',
        '    return ctx.use(failsDb);',
        '  }',
        '}',
      ),
      'export const helper = async <E>(ctx: OpContext<E, {}>) => ctx.use(failsDb);',
      lines(
        'const body = async (ctx: OpContext<NetError, {}>) => ctx.use(failsDb);',
        "export const named = op<{ errors: NetError }>('named')(body);",
      ),
    ];
    for (const source of sources) {
      expect(itemsOf(source), source).toStrictEqual([errorItem(undefined)]);
    }
  });

  it('[UU-13] a dep that the context of a helper lacks gives one dep item that names the key, without an op', () => {
    expect(
      itemsOf(
        'export const helper = async (ctx: OpContext<never, { cache: Cache }>) => ctx.use(needsDb);',
      ),
    ).toStrictEqual([depItem('needsDb', undefined)]);
  });

  it('[UU-14] in a helper inside an op, the function that declares the context decides which op the item names', () => {
    const outer = "op<{ errors: NetError }>('outer')";
    const ownContexts: readonly string[] = ['OpContext<NetError, {}>', 'OpContext<never, {}>'];
    for (const context of ownContexts) {
      expect(
        itemsOf(
          lines(
            `export const a = ${outer}(async () => {`,
            `  const helper = async (own: ${context}) => own.use(failsDb);`,
            '  return helper.length;',
            '});',
          ),
        ),
        context,
      ).toStrictEqual([errorItem(undefined)]);
    }
    expect(
      itemsOf(
        lines(
          `export const a = ${outer}(async (ctx) => {`,
          '  const closure = async (id: string) => {',
          '    await ctx.use(failsDb);',
          '    return id;',
          '  };',
          "  return closure('one');",
          '});',
        ),
      ),
    ).toStrictEqual([errorItem(outer)]);
  });

  it('[UU-15] waitUntil gives a dep item for an undeclared dep and no error item for an undeclared failure', () => {
    const builder = "op('bg')";
    expect(
      itemsOf(`export const a = ${builder}(async (ctx) => ctx.waitUntil(failsAndNeeds));`),
    ).toStrictEqual([depItem('failsAndNeeds', builder)]);
    expect(
      itemsOf(`export const a = ${builder}(async ({ waitUntil }) => waitUntil(failsAndNeeds));`),
    ).toStrictEqual([depItem('failsAndNeeds', builder)]);
    expect(
      itemsOf(
        lines(
          'export function helper(ctx: OpContext<never, {}>): void {',
          '  ctx.waitUntil(failsAndNeeds);',
          '}',
        ),
      ),
    ).toStrictEqual([depItem('failsAndNeeds', undefined)]);
  });

  it('[UU-16] [regression] needs that the context declares, or a call that @ts-expect-error covers, give no item', () => {
    expect(
      itemsOf(
        lines(
          'export async function helper(ctx: OpContext<DbError, { db: Db }>): Promise<number> {',
          '  ctx.waitUntil(failsAndNeeds);',
          '  return ctx.use(failsAndNeeds);',
          '}',
        ),
      ),
    ).toStrictEqual([]);
    expect(
      itemsOf(
        lines(
          "export const a = op('covered')(async (ctx) => {",
          '  // @ts-expect-error the dep is missing on purpose',
          '  ctx.waitUntil(needsDb);',
          '});',
          'export async function helper(ctx: OpContext<NetError, {}>): Promise<number> {',
          '  // @ts-expect-error DbError is not declared on purpose',
          '  return ctx.use(failsDb);',
          '}',
        ),
      ),
    ).toStrictEqual([]);
  });

  it('[UU-17] [regression] the waitUntil member of another object gives no item', () => {
    expect(
      itemsOf(
        lines(
          'declare const platform: { waitUntil: (sub: Op<unknown, unknown, {}>) => void };',
          "export const a = op('other')(async () => {",
          '  platform.waitUntil(needsDb);',
          '});',
          'export function helper(ctx: OpContext<never, {}>): number {',
          '  platform.waitUntil(needsDb);',
          '  return ctx.attempt;',
          '}',
        ),
      ),
    ).toStrictEqual([]);
  });
});
