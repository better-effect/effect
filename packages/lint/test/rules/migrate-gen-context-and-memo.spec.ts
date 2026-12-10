import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import { describe, expect, it } from '@rstest/core';
import { report, reportAt } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { migrateGenRule } from '../../src/rules/migrate-gen.ts';

const HEADER = "import { Clock, Duration, Effect } from 'effect';\n";

const withHeader = (code: string): string => `${HEADER}${code}`;

const lines = (...rows: string[]): string => rows.join('\n');

const invalid: InvalidCase[] = [
  {
    name: '[migrate-gen] a local named now keeps its name and the context member is aliased',
    code: withHeader(
      lines(
        'const stamp = (label: string) => Effect.gen(function* () {',
        '  const now: number = yield* Clock.currentTimeMillis;',
        '  return `${label}@${now}`;',
        '});',
      ),
    ),
    errors: [reportAt('autoGen', 2, 34)],
    output: withHeader(
      lines(
        "const stamp = (label: string) => op('stamp')(async ({ now: ctxNow }) => {",
        '  const now: number = ctxNow();',
        '  return `${label}@${now}`;',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-gen] every context member whose name is taken by a body-level local is aliased',
    filename: 'src/sample.ts',
    code: withHeader(
      lines(
        'Effect.gen(function* () {',
        '  const use = yield* load(id);',
        '  const t = yield* Clock.currentTimeMillis;',
        '  return [use, t];',
        '});',
      ),
    ),
    errors: [reportAt('autoGen', 2, 1)],
    output: withHeader(
      lines(
        "op<{ errors: ErrorOf<ReturnType<typeof load>>; deps: Deps<ReturnType<typeof load>> }>('sample_L2')(async ({ use: ctxUse, now }) => {",
        '  const use = await ctxUse(load(id));',
        '  const t = now();',
        '  return [use, t];',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-gen] a nested function parameter named now does not trigger an alias',
    filename: 'src/sample.ts',
    code: withHeader(
      lines(
        'Effect.gen(function* () {',
        '  const t = yield* Clock.currentTimeMillis;',
        '  return [1].map((now) => now + t);',
        '});',
      ),
    ),
    errors: [reportAt('autoGen', 2, 1)],
    output: withHeader(
      lines(
        "op('sample_L2')(async ({ now }) => {",
        '  const t = now();',
        '  return [1].map((now) => now + t);',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-gen] a service local with a member call types its spec from the service class only',
    code: withHeader(
      lines(
        'const load = (id: string) => Effect.gen(function* () {',
        '  const store = yield* Store;',
        '  return yield* store.load(id);',
        '});',
      ),
    ),
    errors: [reportAt('autoGen', 2, 30)],
    output: withHeader(
      lines(
        "const load = (id: string) => op<{ errors: ErrorOf<ReturnType<Store['load']>>; deps: { store: Store } }>('load')(async ({ use, deps }) => {",
        '  const store = deps.store;',
        '  return await use(store.load(id));',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-gen] [T-888] an imported service whose last value use disappears becomes a type-only import',
    code: withHeader(
      lines(
        "import { Store } from './store.ts';",
        'const load = (id: string) => Effect.gen(function* () {',
        '  const store = yield* Store;',
        '  return yield* store.load(id);',
        '});',
      ),
    ),
    errors: [reportAt('autoGen', 3, 30)],
    output: withHeader(
      lines(
        "import type { Store } from './store.ts';",
        "const load = (id: string) => op<{ errors: ErrorOf<ReturnType<Store['load']>>; deps: { store: Store } }>('load')(async ({ use, deps }) => {",
        '  const store = deps.store;',
        '  return await use(store.load(id));',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-gen] [T-888] an imported service still read as a value elsewhere keeps its value import',
    code: withHeader(
      lines(
        "import { Store } from './store.ts';",
        'export const tag = Store;',
        'const load = (id: string) => Effect.gen(function* () {',
        '  const store = yield* Store;',
        '  return yield* store.load(id);',
        '});',
      ),
    ),
    errors: [reportAt('autoGen', 4, 30)],
    output: withHeader(
      lines(
        "import { Store } from './store.ts';",
        'export const tag = Store;',
        "const load = (id: string) => op<{ errors: ErrorOf<ReturnType<Store['load']>>; deps: { store: Store } }>('load')(async ({ use, deps }) => {",
        '  const store = deps.store;',
        '  return await use(store.load(id));',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-gen] an operand that is a call on an effect namespace adds no type query',
    filename: 'src/sample.ts',
    code: withHeader(
      lines(
        'Effect.gen(function* () {',
        '  const name = yield* loadOrDefault(id);',
        '  yield* Effect.logInfo(`loaded ${name}`);',
        '  return name;',
        '});',
      ),
    ),
    errors: [reportAt('autoGen', 2, 1)],
    output: withHeader(
      lines(
        "op<{ errors: ErrorOf<ReturnType<typeof loadOrDefault>>; deps: Deps<ReturnType<typeof loadOrDefault>> }>('sample_L2')(async ({ use }) => {",
        '  const name = await use(loadOrDefault(id));',
        '  await use(Effect.logInfo(`loaded ${name}`));',
        '  return name;',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-gen] a Cache.get operand adds no type query and the other operands keep theirs',
    filename: 'src/sample.ts',
    code: withHeader(
      lines(
        'Effect.gen(function* () {',
        '  const cache = yield* makeItemCache;',
        "  const first = yield* Cache.get(cache, 'a');",
        '  return first.name;',
        '});',
      ),
    ),
    errors: [reportAt('autoGen', 2, 1)],
    output: withHeader(
      lines(
        "op<{ errors: ErrorOf<typeof makeItemCache>; deps: Deps<typeof makeItemCache> }>('sample_L2')(async ({ use }) => {",
        '  const cache = await use(makeItemCache);',
        "  const first = await use(Cache.get(cache, 'a'));",
        '  return first.name;',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-gen] SP-15 an op that is a property value is named by its key',
    filename: 'src/sample.ts',
    code: withHeader('const api = { run: Effect.gen(function* () { return 1; }) };'),
    errors: [report('autoGen')],
    output: withHeader("const api = { run: op('run')(async () => { return 1; }) };"),
  },
  {
    name: "[migrate-gen] SP-15 an op returned by a named arrow takes the arrow's name",
    filename: 'src/sample.ts',
    code: withHeader('const boot = () => Effect.gen(function* () { return 1; });'),
    errors: [report('autoGen')],
    output: withHeader("const boot = () => op('boot')(async () => { return 1; });"),
  },
  {
    name: '[migrate-gen] SP-15 an op with no binding gets the fallback site name',
    filename: 'src/sample.ts',
    code: withHeader('Effect.retry(Effect.gen(function* () { return 1; }), policy);'),
    errors: [report('autoGen')],
    output: withHeader("Effect.retry(op('sample_L2')(async () => { return 1; }), policy);"),
  },
  {
    name: '[migrate-gen] SP-15 a binding the body mentions gets the suffix Op',
    filename: 'src/sample.ts',
    code: withHeader('const loop = Effect.gen(function* () { return loop; });'),
    errors: [report('autoGen')],
    output: withHeader("const loop = op('loopOp')(async () => { return loop; });"),
  },
];

const memoProgram = (local: string): string =>
  lines(
    'const program = Effect.gen(function* () {',
    `  const cache = yield* ${local};`,
    "  return yield* cache('a');",
    '});',
  );
const memoOutput = (local: string): string =>
  lines(
    `const program = op<{ errors: ErrorOf<ReturnType<typeof ${local}>>; deps: Deps<ReturnType<typeof ${local}>> }>('program')(async ({ use }) => {`,
    `  const cache = ${local};`,
    "  return await use(cache('a'));",
    '});',
  );
const SAME_FILE_MEMO = lines(
  "import { Cache, Effect } from 'effect';",
  'const makeItemCache = Cache.makeWith((id: string) => Effect.succeed(id.length), { capacity: 16 });',
);
const RENAMED_IMPORT = "import { makeItemCache as itemCache } from './lookup.ts';";
const memoInvalid: InvalidCase[] = [
  {
    name: '[migrate-gen] T-1261 a same-file cache construction read with yield star becomes the plain name and types the later call from the memo',
    filename: 'src/sample.ts',
    code: lines(SAME_FILE_MEMO, memoProgram('makeItemCache')),
    errors: [report('autoGen')],
    output: lines(SAME_FILE_MEMO, memoOutput('makeItemCache')),
  },
  ...[
    { imported: "import { makeItemCache } from './lookup.ts';", local: 'makeItemCache' },
    { imported: RENAMED_IMPORT, local: 'itemCache' },
  ].map(({ imported, local }): InvalidCase => ({
    name: `[migrate-gen] T-1261 a listed cross-file memo read (${local}) becomes the plain name and types the later call from the memo`,
    filename: 'src/sample.ts',
    options: [{ memoExports: [local] }],
    code: withHeader(lines(imported, memoProgram(local))),
    errors: [report('autoGen')],
    output: withHeader(lines(imported, memoOutput(local))),
  })),
  ...[
    { label: 'no option', options: undefined },
    { label: 'an empty list', options: [{ memoExports: [] }] },
    { label: 'an unrelated list', options: [{ memoExports: ['otherCache'] }] },
  ].map(({ label, options }): InvalidCase => ({
    name: `[migrate-gen] T-1261 with ${label} an imported read stays an ordinary operand`,
    filename: 'src/sample.ts',
    ...(options === undefined ? {} : { options }),
    code: withHeader(lines(RENAMED_IMPORT, memoProgram('itemCache'))),
    errors: [report('autoGen')],
    output: withHeader(
      lines(
        RENAMED_IMPORT,
        "const program = op<{ errors: ErrorOf<typeof itemCache>; deps: Deps<typeof itemCache> }>('program')(async ({ use }) => {",
        '  const cache = await use(itemCache);',
        "  return await use(cache('a'));",
        '});',
      ),
    ),
  })),
];

const cacheGetProgram = (local: string): string =>
  lines(
    'const program = Effect.gen(function* () {',
    `  const cache = yield* ${local};`,
    "  const first = yield* Cache.get(cache, 'a');",
    "  const second = yield* Cache.get(cache, 'a');",
    '  return first + second;',
    '});',
  );
const cacheGetOutput = (local: string): string =>
  lines(
    `const program = op<{ errors: ErrorOf<ReturnType<typeof ${local}>>; deps: Deps<ReturnType<typeof ${local}>> }>('program')(async ({ use }) => {`,
    `  const cache = ${local};`,
    "  const first = await use(Cache.get(cache, 'a'));",
    "  const second = await use(Cache.get(cache, 'a'));",
    '  return first + second;',
    '});',
  );
const CACHE_HEADER = "import { Cache, Effect } from 'effect';";
const cacheGetInvalid: InvalidCase[] = [
  {
    name: '[migrate-gen] T-1275 a Cache.get on a same-file memo local is typed from the memo',
    filename: 'src/sample.ts',
    code: lines(SAME_FILE_MEMO, cacheGetProgram('makeItemCache')),
    errors: [report('autoGen')],
    output: lines(SAME_FILE_MEMO, cacheGetOutput('makeItemCache')),
  },
  ...[
    { imported: "import { makeItemCache } from './lookup.ts';", local: 'makeItemCache' },
    { imported: RENAMED_IMPORT, local: 'itemCache' },
  ].map(({ imported, local }): InvalidCase => ({
    name: `[migrate-gen] T-1275 a Cache.get on a listed cross-file memo local (${local}) is typed from the memo`,
    filename: 'src/sample.ts',
    options: [{ memoExports: [local] }],
    code: lines(CACHE_HEADER, imported, cacheGetProgram(local)),
    errors: [report('autoGen')],
    output: lines(CACHE_HEADER, imported, cacheGetOutput(local)),
  })),
  {
    name: '[migrate-gen] T-1275 a Cache.get on a local that no memo read bound adds no spec ref',
    filename: 'src/sample.ts',
    options: [{ memoExports: ['makeItemCache'] }],
    code: lines(
      CACHE_HEADER,
      'const program = (store: Store) => Effect.gen(function* () {',
      "  const first = yield* Cache.get(store, 'a');",
      '  return first;',
      '});',
    ),
    errors: [report('autoGen')],
    output: lines(
      CACHE_HEADER,
      "const program = (store: Store) => op('program')(async ({ use }) => {",
      "  const first = await use(Cache.get(store, 'a'));",
      '  return first;',
      '});',
    ),
  },
];

runRuleCases(
  'migrate-gen',
  migrateGenRule,
  { valid: [], invalid: [...invalid, ...memoInvalid, ...cacheGetInvalid] },
  { hosts: ['eslint', 'oxlint'] },
);

describe('migrate-gen options', () => {
  const NAME = 'migrate-gen';
  it('[T-1261] accepts no option, an empty object and a list of memo names', () => {
    expect(acceptsOptions(NAME, migrateGenRule, [])).toBe(true);
    expect(acceptsOptions(NAME, migrateGenRule, [{}])).toBe(true);
    expect(acceptsOptions(NAME, migrateGenRule, [{ memoExports: [] }])).toBe(true);
    expect(acceptsOptions(NAME, migrateGenRule, [{ memoExports: ['makeItemCache'] }])).toBe(true);
  });
  it('[T-1261] rejects a string, a non-string entry and an unknown key', () => {
    expect(acceptsOptions(NAME, migrateGenRule, [{ memoExports: 'makeItemCache' }])).toBe(false);
    expect(acceptsOptions(NAME, migrateGenRule, [{ memoExports: [1] }])).toBe(false);
    expect(acceptsOptions(NAME, migrateGenRule, [{ memos: [] }])).toBe(false);
  });
});
