import { describe, expect, it } from '@rstest/core';
import type { NodeRecord } from '../../src/kit/ast.ts';
import { isRecord } from '../../src/kit/ast.ts';
import type { CoreCallee } from '../../src/kit/core-callee.ts';
import { callSpecOf, queryOf } from '../../src/rules/migrate-combinators/suggest.ts';
import { depReadsOf } from '../../src/rules/no-unused-deps/reads.ts';
import type { DepReads } from '../../src/rules/no-unused-deps/reads.ts';
import { typedEntry } from '../../src/rules/migrate-services/layers.ts';
import { noUnsafeTransientRule } from '../../src/rules/no-unsafe-transient.ts';
import { lintWith, nodeOf, parse } from '../support/parse.ts';

const CORE: ReadonlySet<string> = new Set([
  'map',
  'tap',
  'shield',
  'settle',
  'timeout',
  'provide',
  'all',
  'race',
  'any',
  'mapError',
  'orElse',
  'recover',
]);

const coreOf: CoreCallee = (callee) =>
  isRecord(callee) && callee['type'] === 'Identifier' && CORE.has(String(callee['name']))
    ? String(callee['name'])
    : undefined;

function expressionOf(code: string): {
  readonly node: NodeRecord;
  readonly text: (node: NodeRecord) => string;
} {
  const parsed = parse(code);
  const statement = nodeOf(parsed, 'ExpressionStatement') as unknown as NodeRecord;
  return {
    node: statement['expression'] as NodeRecord,
    text: (node) => parsed.sourceCode.getText(node as never),
  };
}

const query = (code: string): string | undefined => queryOf(expressionOf(code).node, coreOf);

const R = 'ReturnType<typeof f>';

describe('queryOf (characterization)', () => {
  it('[T-1365] builds the op type of each core combinator from its op arguments', () => {
    expect(query('f(x)')).toBe(R);
    expect(query('a.b')).toBe('typeof a.b');
    expect(query('map(f(x), g)')).toBe(R);
    expect(query('tap(f(), g)')).toBe(R);
    expect(query('shield(f())')).toBe(R);
    expect(query('settle(f())')).toBe(`Op<unknown, never, Deps<${R}>>`);
    expect(query('timeout(f(), 10)')).toBe(
      `Op<unknown, ErrorOf<${R}> | TimeoutLimitError, Deps<${R}>>`,
    );
    expect(query("provide(f(), { a: 1, 'b': 2 })")).toBe(
      `Op<unknown, ErrorOf<${R}>, Omit<Deps<${R}>, 'a' | 'b'>>`,
    );
    expect(query('provide(f(), {})')).toBe(`Op<unknown, ErrorOf<${R}>, Omit<Deps<${R}>, never>>`);
    expect(query('provide(f(), deps.extra)')).toBe(
      `Op<unknown, ErrorOf<${R}>, Omit<Deps<${R}>, keyof typeof deps.extra>>`,
    );
    expect(query('all([f(), g])')).toBe(
      `Op<unknown, ErrorOf<${R}> | ErrorOf<typeof g>, Deps<${R}> & Deps<typeof g>>`,
    );
    expect(query('all({ a: f() })')).toBe(`Op<unknown, ErrorOf<${R}>, Deps<${R}>>`);
    expect(query('race([f()])')).toBe(`Op<unknown, ErrorOf<${R}>, Deps<${R}>>`);
    expect(query('any(xs.map((x) => f(x)))')).toBe(`Op<unknown, ErrorOf<${R}>, Deps<${R}>>`);
    expect(query('all(xs.map((x) => f(x)), { concurrency: 2 })')).toBe(
      `Op<unknown, ErrorOf<${R}>, Deps<${R}>>`,
    );
    expect(query('all(xs.map(f))')).toBe(`Op<unknown, ErrorOf<${R}>, Deps<${R}>>`);
  });

  it('[T-1365] has no query when the syntax cannot state the result (invalid input)', () => {
    for (const code of [
      'timeout(f())',
      'provide(f(), { [k]: 1 })',
      `provide(f(), { "it's": 1 })`,
      'provide(f(), { ...x })',
      'provide(f(), make())',
      'provide(f())',
      'race({ a: f() })',
      'race([f()], 1)',
      'all([])',
      'all([...xs])',
      'all([1])',
      'all()',
      'all(xs.map((x) => { return f(x); }))',
      "all(xs['map']((x) => f(x)))",
      'all(xs.map((x) => f(x), y))',
      'all(xs.map(...fs))',
      'settle(...xs)',
      'mapError(f(), g)',
      'all({ a: f(), ...rest })',
    ]) {
      expect([code, query(code)]).toStrictEqual([code, undefined]);
    }
  });

  it('[T-1365] reads a migrated op spec and falls back in callSpecOf (exceptional)', () => {
    const migrated = expressionOf("op<{ errors: E }>('n')(async () => 1)");
    expect(queryOf(migrated.node, coreOf, migrated.text)).toBe(
      'ReturnType<ReturnType<typeof op<{ errors: E }>>>',
    );
    expect(queryOf(migrated.node, coreOf)).toBeUndefined();
    const plain = expressionOf("op('n')(async () => 1)");
    expect(queryOf(plain.node, coreOf, plain.text)).toBe('ReturnType<ReturnType<typeof op<{}>>>');
    expect(callSpecOf(expressionOf('recover(f(), h)').node, coreOf)).toStrictEqual({
      error: '',
      deps: `Deps<${R}>`,
    });
    expect(callSpecOf(expressionOf('mapError(f(), g)').node, coreOf)).toStrictEqual({
      error: '',
      deps: undefined,
    });
    expect(callSpecOf(expressionOf('make()()').node, coreOf)).toBeUndefined();
    expect(callSpecOf(expressionOf('settle(f())').node, coreOf)).toStrictEqual({
      error: `ErrorOf<Op<unknown, never, Deps<${R}>>>`,
      deps: `Deps<Op<unknown, never, Deps<${R}>>>`,
    });
  });
});

function readsOf(fn: string): readonly string[] | 'whole' {
  const node = nodeOf(
    parse(`const f = ${fn};`),
    'ArrowFunctionExpression',
  ) as unknown as NodeRecord;
  const reads: DepReads = depReadsOf(node);
  return reads === 'whole' ? reads : [...reads].sort();
}

describe('depReadsOf (characterization)', () => {
  it('[T-1365] lists the dep names a body reads', () => {
    expect(readsOf('({ deps: { a, b } }) => 0')).toStrictEqual(['a', 'b']);
    expect(readsOf("({ deps }) => deps.a + deps['b']")).toStrictEqual(['a', 'b']);
    expect(readsOf('({ deps: d = {} }) => d.c')).toStrictEqual(['c']);
    expect(readsOf('({ deps: { "q": x } }) => x')).toStrictEqual(['q']);
    expect(readsOf('(ctx) => ctx.deps.a')).toStrictEqual(['a']);
    expect(readsOf('(ctx) => { const { a } = ctx.deps; return a; }')).toStrictEqual(['a']);
    expect(readsOf('(ctx = {}) => ctx.deps.a')).toStrictEqual(['a']);
    expect(readsOf('({ deps, fail }) => fail(deps.z)')).toStrictEqual(['z']);
  });

  it('[T-1365] is whole when deps escape (invalid input)', () => {
    for (const fn of [
      '({ deps: { ...rest } }) => rest',
      '({ deps: [a] }) => a',
      '({ use }) => use',
      '({ ...ctx }) => ctx',
      '({ [k]: v }) => v',
      '(ctx) => ctx.use(x)',
      '(ctx) => f(ctx)',
      '(ctx) => { const d = ctx.deps; return d; }',
      '({ deps }) => deps[k]',
      '({ deps }) => ({ deps })',
      '([a]) => a',
      '({ deps: d }) => g(d)',
    ]) {
      expect([fn, readsOf(fn)]).toStrictEqual([fn, 'whole']);
    }
  });

  it('[T-1365] does not count names that are not references (exceptional)', () => {
    expect(readsOf('() => 0')).toStrictEqual([]);
    expect(readsOf('(ctx) => ctx.fail')).toStrictEqual([]);
    expect(readsOf('({ deps }) => ({ deps: 1 })')).toStrictEqual([]);
    expect(readsOf('({ deps }) => class { deps = 1; }')).toStrictEqual([]);
    expect(readsOf('({ deps }) => x.deps')).toStrictEqual([]);
    expect(readsOf('({ fail }) => fail')).toStrictEqual([]);
  });
});

function entry(member: string, value: string, plain = false): string | undefined {
  const parsed = parse(`const v = ${value};`);
  const declarator = nodeOf(parsed, 'VariableDeclarator') as unknown as NodeRecord;
  return typedEntry(parsed.sourceCode, member, 'k', declarator['init'] as NodeRecord, 'Svc', plain);
}

describe('typedEntry (characterization)', () => {
  it('[T-1365] types a sync thunk that returns a block or an object literal', () => {
    expect(entry('sync', '() => { return 1; }')).toBe('k: (): Svc => { return 1; }');
    expect(entry('sync', '() => ({ a: 1 })')).toBe('k: (): Svc => ({ a: 1 })');
    expect(entry('sync', 'function () { return 1; }')).toBe('k: function (): Svc { return 1; }');
    expect(entry('succeed', '{ a: 1 }')).toBe('k: (): Svc => ({ a: 1 })');
  });

  it('[T-1365] keeps any other value plain (invalid input)', () => {
    for (const value of [
      'async () => {}',
      'function* () {}',
      '(): X => ({})',
      '(a) => ({})',
      '() => make()',
      'make',
    ]) {
      expect([value, entry('sync', value)]).toStrictEqual([value, `k: ${value}`]);
    }
  });

  it('[T-1365] plain entries and unknown members are untouched (exceptional)', () => {
    expect(entry('sync', '() => { return 1; }', true)).toBe('k: () => { return 1; }');
    expect(entry('succeed', '{ a: 1 }', true)).toBe('k: { a: 1 }');
    expect(entry('effect', 'make()')).toBe('k: () => make()');
    expect(entry('scoped', 'make()')).toBeUndefined();
  });
});

const AIRLOCK = "import { airlock } from '@better-effect/core';";

function airlockReports(...lines: readonly string[]): readonly string[] {
  return lintWith(noUnsafeTransientRule, [AIRLOCK, ...lines].join('\n')).map(
    (message) => `${String(message.line)}:${message.messageId ?? message.message}`,
  );
}

describe('no-unsafe-transient class lookup (characterization)', () => {
  it('[T-1365] reports unflagged exported, default-exported and declarator classes', () => {
    expect(
      airlockReports(
        'export class A extends Error {}',
        'export const B = class extends Error {};',
        'let n = 1, C = class extends Error {};',
        'airlock({ transient: [A, B, C] });',
      ),
    ).toStrictEqual(['5:transientUnjustified', '5:transientUnjustified', '5:transientUnjustified']);
    expect(
      airlockReports('export default class D extends Error {}', 'airlock({ transient: [D] });'),
    ).toStrictEqual(['3:transientUnjustified']);
    expect(
      airlockReports(
        'class M extends Error { transient() { return true; } }',
        'airlock({ transient: [M] });',
      ),
    ).toStrictEqual(['3:transientUnjustified']);
  });

  it('[T-1365] is silent for non-classes, cycles and imported or member bases (invalid input)', () => {
    expect(
      airlockReports(
        "import Base from './base.ts';",
        "import * as ns from './ns.ts';",
        "import { type T, other as Alias } from './more.ts';",
        'const E = make();',
        'class I extends J {}',
        'class J extends I {}',
        'class K extends Base {}',
        'class L extends ns {}',
        'class N extends ns.Base {}',
        'class O extends Alias {}',
        'airlock({ transient: [E, I, K, L, N, O] });',
      ),
    ).toStrictEqual([]);
  });

  it('[T-1365] a side-effect import and a statement-free file are handled (exceptional)', () => {
    expect(
      airlockReports(
        "import './side.ts';",
        'class P extends Error {}',
        'airlock({ transient: [P] });',
      ),
    ).toStrictEqual(['4:transientUnjustified']);
    expect(lintWith(noUnsafeTransientRule, '')).toStrictEqual([]);
  });
});
