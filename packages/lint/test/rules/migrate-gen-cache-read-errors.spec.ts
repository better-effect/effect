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
