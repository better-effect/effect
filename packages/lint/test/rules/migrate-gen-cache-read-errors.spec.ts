/*
# T-1400: a generator that reads a cache states the failures of the lookup in its op spec

Why: `yield* Cache.get(c, key)` and `yield* Effect.flatMap(Cache.make(...), (cache) => Cache.get(cache, key))` were written as `await use(...)` in an op with no `errors` entry, so tsc reported `use: error not declared` as soon as the lookup could fail. `Cache.get` and `Effect.flatMap` are Effect members without a core counterpart, so the call query machinery gave them no entry. The read of a cache fails with what its lookup fails with, so the spec can say it from names the module already has.

Feature: the op spec of a generator lists the failures of a cache lookup it reads

  Background:
    Given a file that imports `Cache`, `Effect` (and `ManagedRuntime`) from 'effect'

  # valid
  Scenario: a read of a module cache built by a runner is typed from that cache
    Given `export const c = Effect.runSync(Cache.make(...))` (or `Cache.makeWith(...)`, `Cache.make(...).pipe(Effect.runSync)`, or `rt.runSync(...)` of a `ManagedRuntime.make(...)` the file declares)
    And a generator with `yield* Cache.get(c, 'a')`
    When migrate-gen runs with --fix
    Then the op spec has `errors: ErrorOf<ReturnType<typeof c>>` and `deps: Deps<ReturnType<typeof c>>`
    And the body reads `await use(Cache.get(c, 'a'))`, which migrate-cache rewrites afterwards

  # valid
  Scenario: reads of several caches give one entry per cache, repeated reads one entry
    Given two such caches `a` and `b`, a generator reading `a` twice and `b` once
    When migrate-gen runs with --fix
    Then the errors are `ErrorOf<ReturnType<typeof a>> | ErrorOf<ReturnType<typeof b>>`, each once

  # valid
  Scenario: flatMap over a construction that reads the cache is typed from the lookup
    Given `yield* Effect.flatMap(Cache.make({ lookup: (k) => fetchItem(k), capacity: 10 }), (cache) => Cache.get(cache, 'a'))`
    And the same with `Cache.makeWith(fetchItem, { capacity: 10 })`, with `lookup: fetchItem`, and with `lookup: (k) => svc.load(k)` for a module `svc`
    When migrate-gen runs with --fix
    Then the op spec has `errors: ErrorOf<ReturnType<typeof fetchItem>>` (resp. `svc.load`) and the matching `deps`

  # invalid
  Scenario: a cache the spec cannot name gets no entry
    Given a read of a cache parameter, of a cache the generator declares itself (`const c = Effect.runSync(Cache.make(...))` in its body),
      of a runner result the file does not show to be a memo (`Effect.runPromiseExit`, a runtime the file does not declare), of a name the file declares twice,
      and of a member path `caches.a`
    When migrate-gen runs with --fix
    Then the op has no spec for the read, as before, so tsc reports what is missing

  # invalid
  Scenario: a flatMap whose lookup or callback cannot be read gets no entry
    Given `lookup` with a block body, `lookup` calling an Effect combinator, `lookup` calling a local of the generator,
      a callback that does more than `Cache.get(cache, key)`, a callback with a second parameter, and `Effect.andThen` in place of `Effect.flatMap`
    When migrate-gen runs with --fix
    Then the op has no spec for the read, as before

  # exceptional
  Scenario: unrelated flatMap and get calls are not touched
    Given `Effect.flatMap(load(1), (x) => g(x))` and a `Cache.get(cache)` with one argument
    When migrate-gen runs with --fix
    Then they are written as before

Unit tests are generated from this BDD description.
*/
import type { InvalidCase } from '../harness.ts';
import { runRuleCases } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateGenRule } from '../../src/rules/migrate-gen.ts';

const lines = (...rows: string[]): string => rows.join('\n');

const IMPORTS = "import { Cache, Effect, ManagedRuntime } from 'effect';";
const MAKE = 'Cache.make({ lookup: (k: string) => fetchItem(k), capacity: 10 })';
const RUNTIME = 'const rt = ManagedRuntime.make(layer);';

const q = (name: string): string => `ReturnType<typeof ${name}>`;
const specOf = (errors: string, deps: string): string => `<{ errors: ${errors}; deps: ${deps} }>`;
const memoSpec = (...names: string[]): string =>
  specOf(
    names.map((name) => `ErrorOf<${q(name)}>`).join(' | '),
    names.map((name) => `Deps<${q(name)}>`).join(' & '),
  );

/** A generator `main` with the given body rows, over the given module rows. */
const generator = (module: string[], ...body: string[]): string =>
  lines(IMPORTS, ...module, 'const main = Effect.gen(function* () {', ...body, '});');

/** The same generator after the rewrite: the op with `spec`, the body rows already as `await use(...)`. */
const rewritten = (module: string[], spec: string, ...body: string[]): string =>
  lines(IMPORTS, ...module, `const main = op${spec}('main')(async ({ use }) => {`, ...body, '});');

function readCase(
  name: string,
  module: string[],
  spec: string,
  before: string[],
  after: string[],
): InvalidCase {
  return {
    name: `[migrate-gen] ${name}`,
    filename: 'src/sample.ts',
    code: generator(module, ...before),
    errors: [report('autoGen')],
    output: rewritten(module, spec, ...after),
  };
}

const READ_A = ["  const v = yield* Cache.get(c, 'a');", '  return v;'];
const READ_A_OUT = ["  const v = await use(Cache.get(c, 'a'));", '  return v;'];

const memoReads: InvalidCase[] = [
  readCase(
    'a read of a cache built by Effect.runSync is typed from that cache',
    [`export const c = Effect.runSync(${MAKE});`],
    memoSpec('c'),
    READ_A,
    READ_A_OUT,
  ),
  readCase(
    'a read of a cache built by Cache.makeWith is typed from that cache',
    ['export const c = Effect.runSync(Cache.makeWith(fetchItem, { capacity: 10 }));'],
    memoSpec('c'),
    READ_A,
    READ_A_OUT,
  ),
  readCase(
    'a read of a cache built by the piped runner is typed from that cache',
    [`export const c = ${MAKE}.pipe(Effect.runSync);`],
    memoSpec('c'),
    READ_A,
    READ_A_OUT,
  ),
  readCase(
    'a read of a cache built by a runtime the file declares is typed from that cache',
    [RUNTIME, `export const c = rt.runSync(${MAKE});`],
    memoSpec('c'),
    READ_A,
    READ_A_OUT,
  ),
  readCase(
    'repeated reads of one cache give one entry',
    [`export const c = Effect.runSync(${MAKE});`],
    memoSpec('c'),
    [
      "  const a = yield* Cache.get(c, 'a');",
      "  const b = yield* Cache.get(c, 'b');",
      '  return a + b;',
    ],
    [
      "  const a = await use(Cache.get(c, 'a'));",
      "  const b = await use(Cache.get(c, 'b'));",
      '  return a + b;',
    ],
  ),
  readCase(
    'reads of two caches give one entry per cache',
    [`export const a = Effect.runSync(${MAKE});`, `export const b = Effect.runSync(${MAKE});`],
    memoSpec('a', 'b'),
    [
      "  const x = yield* Cache.get(a, 'a');",
      "  const y = yield* Cache.get(b, 'b');",
      '  return x + y;',
    ],
    [
      "  const x = await use(Cache.get(a, 'a'));",
      "  const y = await use(Cache.get(b, 'b'));",
      '  return x + y;',
    ],
  ),
];

const flatMapOf = (construction: string, ...extra: string[]): string[] => [
  `  return yield* Effect.flatMap(${construction}, (cache) => Cache.get(cache, 'a'));`,
  ...extra,
];
const flatMapOut = (construction: string): string[] => [
  `  return await use(Effect.flatMap(${construction}, (cache) => Cache.get(cache, 'a')));`,
];
const lookupSpec = (query: string): string => specOf(`ErrorOf<${query}>`, `Deps<${query}>`);

function flatMapCase(name: string, construction: string, query: string): InvalidCase {
  return readCase(name, [], lookupSpec(query), flatMapOf(construction), flatMapOut(construction));
}

const flatMaps: InvalidCase[] = [
  flatMapCase(
    'flatMap over Cache.make with an arrow lookup is typed from the lookup call',
    MAKE,
    q('fetchItem'),
  ),
  flatMapCase(
    'flatMap over Cache.makeWith with a path lookup is typed from that function',
    'Cache.makeWith(fetchItem, { capacity: 10 })',
    q('fetchItem'),
  ),
  flatMapCase(
    'flatMap over Cache.make with a path lookup is typed from that function',
    'Cache.make({ lookup: fetchItem, capacity: 10 })',
    q('fetchItem'),
  ),
  flatMapCase(
    'flatMap over a lookup that calls a member of a module name is typed from that member',
    'Cache.make({ lookup: (k: string) => svc.load(k), capacity: 10 })',
    q('svc.load'),
  ),
];

/** A source whose read gets no entry: the op stays `op('main')` and the body is only rewritten to `await use(...)`. */
function plainCase(name: string, module: string[], before: string[], after: string[]): InvalidCase {
  return readCase(name, module, '', before, after);
}

const BLOCK = 'Cache.make({ lookup: (k: string) => { return fetchItem(k); }, capacity: 10 })';
const COMBINATOR =
  'Cache.make({ lookup: (k: string) => Effect.tryPromise(() => load(k)), capacity: 10 })';
const LOCAL_LOOKUP = 'Cache.make({ lookup: (k: string) => loader(k), capacity: 10 })';
const CALLBACK_DOES_MORE = (construction: string): string[] => [
  `  return yield* Effect.flatMap(${construction}, (cache) => Effect.map(Cache.get(cache, 'a'), (n) => n + 1));`,
];

const unnamed: InvalidCase[] = [
  plainCase(
    'a cache the generator declares itself gets no entry',
    [],
    [`  const c = Effect.runSync(${MAKE});`, "  return yield* Cache.get(c, 'a');"],
    [`  const c = Effect.runSync(${MAKE});`, "  return await use(Cache.get(c, 'a'));"],
  ),
  plainCase(
    'a runner that does not yield the cache gets no entry',
    [`export const c = Effect.runPromiseExit(${MAKE});`],
    READ_A,
    READ_A_OUT,
  ),
  plainCase(
    'a runtime the file does not declare gets no entry',
    ['declare const rt: Runtime;', `export const c = rt.runSync(${MAKE});`],
    READ_A,
    READ_A_OUT,
  ),
  plainCase(
    'a cache name the file declares twice gets no entry',
    [
      `export const c = Effect.runSync(${MAKE});`,
      'export const other = () => { const c = 1; return c; };',
    ],
    READ_A,
    READ_A_OUT,
  ),
  plainCase(
    'a member path cache gets no entry',
    [],
    ["  return yield* Cache.get(caches.a, 'k');"],
    ["  return await use(Cache.get(caches.a, 'k'));"],
  ),
  plainCase(
    'a flatMap with a block body lookup gets no entry',
    [],
    flatMapOf(BLOCK),
    flatMapOut(BLOCK),
  ),
  plainCase(
    'a flatMap whose lookup calls an Effect combinator gets no entry',
    [],
    flatMapOf(COMBINATOR),
    flatMapOut(COMBINATOR),
  ),
  plainCase(
    'a flatMap whose lookup calls a local of the generator gets no entry',
    [],
    ['  const loader = makeLoader();', ...flatMapOf(LOCAL_LOOKUP)],
    ['  const loader = makeLoader();', ...flatMapOut(LOCAL_LOOKUP)],
  ),
  plainCase(
    'a flatMap whose callback does more than read the cache gets no entry',
    [],
    CALLBACK_DOES_MORE(MAKE),
    [
      `  return await use(Effect.flatMap(${MAKE}, (cache) => Effect.map(Cache.get(cache, 'a'), (n) => n + 1)));`,
    ],
  ),
  plainCase(
    'a flatMap whose callback has a second parameter gets no entry',
    [],
    [`  return yield* Effect.flatMap(${MAKE}, (cache, extra) => Cache.get(cache, 'a'));`],
    [`  return await use(Effect.flatMap(${MAKE}, (cache, extra) => Cache.get(cache, 'a')));`],
  ),
  plainCase(
    'andThen in place of flatMap gets no entry',
    [],
    [`  return yield* Effect.andThen(${MAKE}, (cache) => Cache.get(cache, 'a'));`],
    [`  return await use(Effect.andThen(${MAKE}, (cache) => Cache.get(cache, 'a')));`],
  ),
];

const unrelated: InvalidCase[] = [
  plainCase(
    'a flatMap over an ordinary op and a one-argument Cache.get are written as before',
    [],
    [
      '  const a = yield* Effect.flatMap(load(1), (x) => g(x));',
      '  return a + (yield* Cache.get(c));',
    ],
    [
      '  const a = await use(Effect.flatMap(load(1), (x) => g(x)));',
      '  return a + (await use(Cache.get(c)));',
    ],
  ),
];

runRuleCases(
  'migrate-gen states the failures of a cache lookup it reads (T-1400)',
  migrateGenRule,
  { valid: [], invalid: [...memoReads, ...flatMaps, ...unnamed, ...unrelated] },
  { hosts: ['eslint', 'oxlint'] },
);
