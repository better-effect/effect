/*
# Feature: rule helpers keep their answers while they are split into smaller functions (T-1365)

Characterization of the helpers that gap PRs grew past complexity 10 (`queryOf`/`callSpecOf` of
migrate-combinators/suggest.ts, `depReadsOf` of no-unused-deps/reads.ts, `typedEntry` of migrate-services/layers.ts,
and the class lookup of no-unsafe-transient), pinned before the refactor.

  Scenario: the query of a core combinator call is built from its op arguments
    Given a fake core resolver that names the identifier callees map, tap, shield, settle, timeout, provide, all, race,
      any, mapError, orElse and recover
    Then map/tap/shield keep the query of their op, settle drops the errors, timeout adds TimeoutLimitError, provide omits the
      provided keys (literal keys, `never` for `{}`, `keyof typeof` for a path), all/race/any join their members (all
      also over an object) or read one member of `xs.map((x) => op(x))` or of `xs.map(f)` (T-1382)
    And a call of a non-core function is `ReturnType<typeof f>` and a path is `typeof path`

  Scenario: a combinator call whose result the syntax cannot state has no query (invalid input)
    Given timeout with one argument, provide with a computed, quoted-apostrophe, spread or call key source, race over
      an object or with two arguments, all over an empty list, a spread, a literal or a block-bodied mapper, settle
      over a spread, and mapError
    Then each has no query

  Scenario: a migrated op call reads its spec, and callSpecOf falls back for recover and other combinators (exceptional)
    Given `op<{ errors: E }>('n')(async () => 1)` with a text reader, and without one
    Then the query is `ReturnType<ReturnType<typeof op<{ errors: E }>>>`, `op<{}>` without type arguments, none without
      a text reader
    And callSpecOf of recover keeps the deps of its op, of mapError states nothing, of an unknown callee is undefined

  Scenario: dep reads follow destructuring, aliases and the context parameter
    Given op bodies that destructure deps, alias deps (also with a default), read `ctx.deps.x`, destructure
      `ctx.deps` and use a default context parameter
    Then the read names are listed

  Scenario: deps that escape as a whole are `whole` (invalid input)
    Given a rest element, an array pattern, a `use` key, a computed key, `ctx.use`, the context passed whole, `ctx.deps`
      bound to a name, a computed member read and a shorthand object property
    Then each is `whole`

  Scenario: names that are not references are not reads (exceptional)
    Given a body without parameters, an unrelated context member, an object key, a class field key and a member name
    Then the read set is empty

  Scenario: a sync thunk gets the service return type, other values stay plain
    Given Layer.sync values: a block arrow, an object-bodied arrow, a function expression, an async arrow, a generator,
      a thunk with a return type, a thunk with a parameter, a call-bodied arrow and a name
    Then the first three gain `: Svc` and the rest keep their text; succeed over an object literal is a typed thunk and
      plain entries are untouched

  Scenario: airlock entries resolve exported, default-exported and declarator classes
    Given airlock transient lists naming an exported class, a default-exported class, a class expression after another
      declarator, a const bound to a call, a class with only a method named transient, classes that extend each other,
      and classes over a default import, a namespace import and a member base
    Then only the unflagged same-file classes are reported

Unit tests are generated from this BDD description.
*/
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
      expect([code, query(code)]).toEqual([code, undefined]);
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
    expect(callSpecOf(expressionOf('recover(f(), h)').node, coreOf)).toEqual({
      error: '',
      deps: `Deps<${R}>`,
    });
    expect(callSpecOf(expressionOf('mapError(f(), g)').node, coreOf)).toEqual({
      error: '',
      deps: undefined,
    });
    expect(callSpecOf(expressionOf('make()()').node, coreOf)).toBeUndefined();
    expect(callSpecOf(expressionOf('settle(f())').node, coreOf)).toEqual({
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
    expect(readsOf('({ deps: { a, b } }) => 0')).toEqual(['a', 'b']);
    expect(readsOf("({ deps }) => deps.a + deps['b']")).toEqual(['a', 'b']);
    expect(readsOf('({ deps: d = {} }) => d.c')).toEqual(['c']);
    expect(readsOf('({ deps: { "q": x } }) => x')).toEqual(['q']);
    expect(readsOf('(ctx) => ctx.deps.a')).toEqual(['a']);
    expect(readsOf('(ctx) => { const { a } = ctx.deps; return a; }')).toEqual(['a']);
    expect(readsOf('(ctx = {}) => ctx.deps.a')).toEqual(['a']);
    expect(readsOf('({ deps, fail }) => fail(deps.z)')).toEqual(['z']);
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
      expect([fn, readsOf(fn)]).toEqual([fn, 'whole']);
    }
  });

  it('[T-1365] does not count names that are not references (exceptional)', () => {
    expect(readsOf('() => 0')).toEqual([]);
    expect(readsOf('(ctx) => ctx.fail')).toEqual([]);
    expect(readsOf('({ deps }) => ({ deps: 1 })')).toEqual([]);
    expect(readsOf('({ deps }) => class { deps = 1; }')).toEqual([]);
    expect(readsOf('({ deps }) => x.deps')).toEqual([]);
    expect(readsOf('({ fail }) => fail')).toEqual([]);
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
      expect([value, entry('sync', value)]).toEqual([value, `k: ${value}`]);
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
    ).toEqual(['5:transientUnjustified', '5:transientUnjustified', '5:transientUnjustified']);
    expect(
      airlockReports('export default class D extends Error {}', 'airlock({ transient: [D] });'),
    ).toEqual(['3:transientUnjustified']);
    expect(
      airlockReports(
        'class M extends Error { transient() { return true; } }',
        'airlock({ transient: [M] });',
      ),
    ).toEqual(['3:transientUnjustified']);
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
    ).toEqual([]);
  });

  it('[T-1365] a side-effect import and a statement-free file are handled (exceptional)', () => {
    expect(
      airlockReports(
        "import './side.ts';",
        'class P extends Error {}',
        'airlock({ transient: [P] });',
      ),
    ).toEqual(['4:transientUnjustified']);
    expect(lintWith(noUnsafeTransientRule, '')).toEqual([]);
  });
});
