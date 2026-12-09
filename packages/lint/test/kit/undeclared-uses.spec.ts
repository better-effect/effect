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
  'declare const failsNet: Op<number, NetError, {}>;',
  'declare const failsBoth: Op<number, NetError | DbError, { db: Db; cache: Cache }>;',
  'declare const needsDb: Op<number, never, { db: Db }>;',
  'declare const needsCache: Op<number, never, { cache: Cache }>;',
  'declare const optionalDb: Op<number, never, { db?: Db }>;',
);

const itemsOf = (body: string): readonly UseSummary[] => {
  const { program, file } = coreProgram(lines(PRELUDE, body));
  return summarize(findUndeclaredUses(program, file), file);
};

const dbMissing = (builder: string, argument = 'failsDb'): UseSummary => ({
  kind: 'error',
  name: 'DbError',
  argument,
  builder,
});

describe('[undeclared-uses][DL-327] findUndeclaredUses lists the use() calls whose sub-op needs more than the op declares', () => {
  it('[UU-01] an undeclared failure gives one error item with the use call and the whole op call', () => {
    const { program, file } = coreProgram(
      lines(
        PRELUDE,
        "export const parent = op<{ errors: NetError }>('parent')(async (ctx) => {",
        '  await ctx.use(failsDb);',
        '  return 1;',
        '});',
      ),
    );
    const found = findUndeclaredUses(program, file);
    expect(summarize(found, file)).toStrictEqual([dbMissing("op<{ errors: NetError }>('parent')")]);
    const [item] = found;
    expect(item?.callNode.getText(file)).toBe('ctx.use(failsDb)');
    expect(item?.opNode.getText(file).startsWith("op<{ errors: NetError }>('parent')(")).toBe(true);
    expect(item?.opNode.getText(file).endsWith('})')).toBe(true);
    expect(item?.opNode.expression.getText(file)).toBe("op<{ errors: NetError }>('parent')");
    expect(item?.callNode.getSourceFile()).toBe(file);
    expect(item?.opNode.getSourceFile()).toBe(file);
  });

  it('[UU-02] an undeclared dep gives one dep item that names the key', () => {
    expect(
      itemsOf(
        lines(
          "export const parent = op<{ deps: { cache: Cache } }>('parent')(async (ctx) => {",
          '  await ctx.use(needsDb);',
          '  return 1;',
          '});',
        ),
      ),
    ).toStrictEqual([
      {
        kind: 'dep',
        name: 'db',
        argument: 'needsDb',
        builder: "op<{ deps: { cache: Cache } }>('parent')",
      },
    ]);
  });

  it('[UU-03] several needs give one item per name and call, errors first, each group sorted, calls in source order', () => {
    const builder = "op('many')";
    expect(
      itemsOf(
        lines(
          "export const many = op('many')(async (ctx) => {",
          '  await ctx.use(failsBoth);',
          '  await ctx.use(needsDb);',
          '  await ctx.use(failsBoth);',
          '  return 1;',
          '});',
        ),
      ),
    ).toStrictEqual([
      { kind: 'error', name: 'DbError', argument: 'failsBoth', builder },
      { kind: 'error', name: 'NetError', argument: 'failsBoth', builder },
      { kind: 'dep', name: 'cache', argument: 'failsBoth', builder },
      { kind: 'dep', name: 'db', argument: 'failsBoth', builder },
      { kind: 'dep', name: 'db', argument: 'needsDb', builder },
      { kind: 'error', name: 'DbError', argument: 'failsBoth', builder },
      { kind: 'error', name: 'NetError', argument: 'failsBoth', builder },
      { kind: 'dep', name: 'cache', argument: 'failsBoth', builder },
      { kind: 'dep', name: 'db', argument: 'failsBoth', builder },
    ]);
  });

  it('[UU-03] a union of sub-ops gives each name once, also when two members need the same one', () => {
    const builder = "op('union')";
    expect(
      itemsOf(
        lines(
          'declare const either: Op<number, DbError, {}> | Op<string, NetError, { db: Db }>;',
          'declare const twins: Op<number, DbError, {}> | Op<string, DbError, {}>;',
          "export const union = op('union')(async (ctx) => {",
          '  await ctx.use(either);',
          '  await ctx.use(twins);',
          '  return 1;',
          '});',
        ),
      ),
    ).toStrictEqual([
      { kind: 'error', name: 'DbError', argument: 'either', builder },
      { kind: 'error', name: 'NetError', argument: 'either', builder },
      { kind: 'dep', name: 'db', argument: 'either', builder },
      { kind: 'error', name: 'DbError', argument: 'twins', builder },
    ]);
  });

  it('[UU-04] sub-ops whose needs the op declares give no item', () => {
    expect(
      itemsOf(
        lines(
          "export const same = op<{ errors: DbError; deps: { db: Db } }>('same')(async (ctx) => {",
          '  await ctx.use(failsDb);',
          '  await ctx.use(needsDb);',
          '  return 1;',
          '});',
          'export const wider = op<{',
          '  errors: DbError | NetError;',
          '  deps: { db: Db; cache: Cache };',
          "}>('wider')(async (ctx) => {",
          '  await ctx.use(failsBoth);',
          '  await ctx.use(needsCache);',
          '  return 1;',
          '});',
          "export const optional = op('optional')(async (ctx) => {",
          '  await ctx.use(optionalDb);',
          '  return 1;',
          '});',
          'export const generic = <E, R extends object>(sub: Op<number, E, R>) =>',
          "  op<{ errors: E; deps: R }>('generic')(async (ctx) => ctx.use(sub));",
        ),
      ),
    ).toStrictEqual([]);
  });

  it('[UU-05] a dep that the op declares with a type that does not fit, or as optional, is named', () => {
    expect(
      itemsOf(
        lines(
          "export const wrongType = op<{ deps: { db: Cache } }>('wrong-type')(async (ctx) => {",
          '  await ctx.use(needsDb);',
          '  return 1;',
          '});',
        ),
      ),
    ).toStrictEqual([
      {
        kind: 'dep',
        name: 'db',
        argument: 'needsDb',
        builder: "op<{ deps: { db: Cache } }>('wrong-type')",
      },
    ]);
    expect(
      itemsOf(
        lines(
          "export const optionalHere = op<{ deps: { db?: Db } }>('optional-here')(async (ctx) => {",
          '  await ctx.use(needsDb);',
          '  return 1;',
          '});',
        ),
      ),
    ).toStrictEqual([
      {
        kind: 'dep',
        name: 'db',
        argument: 'needsDb',
        builder: "op<{ deps: { db?: Db } }>('optional-here')",
      },
    ]);
  });

  it('[UU-06] every way to reach use() gives an item that points at the op owning the context', () => {
    const owner = "op<{ errors: NetError }>('owner')";
    const sources: readonly string[] = [
      lines(`export const a = ${owner}(async (ctx) => {`, '  await ctx.use(failsDb);', '});'),
      lines(`export const a = ${owner}(async ({ use }) => {`, '  await use(failsDb);', '});'),
      lines(
        `export const a = ${owner}(async ({ use: step }) => {`,
        '  await step(failsDb);',
        '});',
      ),
      lines(
        `export const a = ${owner}(async (ctx) => {`,
        '  const { use } = ctx;',
        '  await use(failsDb);',
        '});',
      ),
      lines(
        `export const a = ${owner}(async (ctx) => {`,
        '  await Promise.all([1, 2].map(async () => ctx.use(failsDb)));',
        '});',
      ),
    ];
    for (const source of sources) {
      expect(itemsOf(source), source).toStrictEqual([dbMissing(owner)]);
    }
    const inner = "op<{ errors: NetError }>('inner')";
    expect(
      itemsOf(
        lines(
          `export const outer = ${owner}(async (outerCtx) => {`,
          `  const nested = ${inner}(async (ctx) => {`,
          '    await ctx.use(failsDb);',
          '    return 1;',
          '  });',
          '  return outerCtx.use(nested);',
          '});',
        ),
      ),
    ).toStrictEqual([dbMissing(inner)]);
    expect(
      itemsOf(
        lines(
          "export const bare = op('bare')(async (ctx) => {",
          '  await ctx.use(failsDb);',
          '});',
        ),
      ),
    ).toStrictEqual([dbMissing("op('bare')")]);
  });

  it('[UU-07] a nested op that calls the use of the outer context points at the outer op, also when both specs are equal', () => {
    const outer = "op<{ errors: NetError }>('outer')";
    expect(
      itemsOf(
        lines(
          `export const a = ${outer}(async (outerCtx) => {`,
          "  const nested = op<{ errors: DbError }>('nested')(async () => outerCtx.use(failsDb));",
          '  return 1;',
          '});',
        ),
      ),
    ).toStrictEqual([dbMissing(outer)]);
    expect(
      itemsOf(
        lines(
          `export const a = ${outer}(async (outerCtx) => {`,
          "  const nested = op<{ errors: NetError }>('nested')(async () => outerCtx.use(failsDb));",
          '  return 1;',
          '});',
        ),
      ),
    ).toStrictEqual([dbMissing(outer)]);
  });

  it('[UU-08] a failure without a literal name, or a type parameter, is named by the type text of the checker', () => {
    const builder = "op('loose')";
    expect(
      itemsOf(
        lines(
          'declare const plainString: Op<number, string, {}>;',
          'declare const unknownFail: Op<number, unknown, {}>;',
          "export const a = op('loose')(async (ctx) => {",
          '  await ctx.use(plainString);',
          '  await ctx.use(unknownFail);',
          '});',
        ),
      ),
    ).toStrictEqual([
      { kind: 'error', name: 'string', argument: 'plainString', builder },
      { kind: 'error', name: 'unknown', argument: 'unknownFail', builder },
    ]);
    expect(
      itemsOf(
        lines(
          'export const generic = <E>(sub: Op<number, E, {}>) =>',
          "  op('loose')(async (ctx) => ctx.use(sub));",
        ),
      ),
    ).toStrictEqual([{ kind: 'error', name: 'E', argument: 'sub', builder }]);
    expect(
      itemsOf(
        lines(
          'export const generic = <R extends object>(sub: Op<number, never, R>) =>',
          "  op('loose')(async (ctx) => ctx.use(sub));",
        ),
      ),
    ).toStrictEqual([{ kind: 'dep', name: 'R', argument: 'sub', builder }]);
  });

  it('[UU-09] a use that @ts-expect-error or @ts-ignore covers gives no item', () => {
    expect(
      itemsOf(
        lines(
          "export const a = op('covered')(async (ctx) => {",
          '  // @ts-expect-error DbError is not declared on purpose',
          '  await ctx.use(failsDb);',
          '  // @ts-ignore the dep is missing on purpose',
          '  await ctx.use(needsDb);',
          '});',
        ),
      ),
    ).toStrictEqual([]);
  });

  it('[UU-09] only the covered use is dropped when a second use of the same op is rejected', () => {
    expect(
      itemsOf(
        lines(
          "export const a = op('half')(async (ctx) => {",
          '  // @ts-expect-error DbError is not declared on purpose',
          '  await ctx.use(failsDb);',
          '  await ctx.use(failsNet);',
          '});',
        ),
      ),
    ).toStrictEqual([
      { kind: 'error', name: 'NetError', argument: 'failsNet', builder: "op('half')" },
    ]);
  });

  it('[UU-10] the use member of another object, or a helper without an enclosing op, gives no item', () => {
    expect(
      itemsOf(
        lines(
          'const other = { use: (sub: Op<number, DbError, {}>): number => (sub.length > 0 ? 1 : 0) };',
          "export const a = op<{ errors: NetError }>('other')(async () => {",
          '  other.use(failsDb);',
          '  return 1;',
          '});',
        ),
      ),
    ).toStrictEqual([]);
    expect(
      itemsOf(
        lines(
          'export async function helper(ctx: OpContext<NetError, {}>): Promise<number> {',
          '  return ctx.use(failsDb);',
          '}',
        ),
      ),
    ).toStrictEqual([]);
  });

  it('[UU-11] incomplete or wrong code gives no item and does not throw', () => {
    const sources: readonly string[] = [
      lines("export const a = op('five')(async (ctx) => {", '  await ctx.use(5);', '});'),
      lines("export const a = op('empty')(async (ctx) => {", '  await ctx.use();', '});'),
      lines(
        'declare const loose: any;',
        "export const a = op('loose')(async (ctx) => {",
        '  await ctx.use(loose);',
        '});',
      ),
      lines(
        "import { ghost } from 'nowhere-at-all';",
        "export const a = op('ghost')(async (ctx) => {",
        '  await ctx.use(ghost);',
        '});',
      ),
    ];
    for (const source of sources) {
      expect(() => itemsOf(source), source).not.toThrow();
      expect(itemsOf(source), source).toStrictEqual([]);
    }
  });
});
