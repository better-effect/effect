import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { migrateCacheRule } from '../../src/rules/migrate-cache.ts';
import { IMPORT_MEMO, LISTED, importedRead, lines, withHeader } from '../support/migrate-cache.ts';

const invalid: InvalidCase[] = [
  {
    name: '[migrate-cache] a construction effect read with yield star becomes the memoised function itself',
    code: withHeader(
      lines(
        "const makeItemCache = Cache.makeWith((id: string) => load(id), { capacity: 16, timeToLive: (exit) => (exit._tag === 'Success' ? '1 minute' : '0 seconds') });",
        'const program = Effect.gen(function* () {',
        '  const cache = yield* makeItemCache;',
        '  return cache;',
        '});',
      ),
    ),
    errors: [reportAt('autoMemo', 2, 23), reportAt('autoMemo', 4, 17)],
    output: withHeader(
      lines(
        "const makeItemCache = memo((id: string) => load(id), { key: (id) => id, capacity: 16, ttl: (result) => (result.kind === 'ok' ? 60_000 : 0) });",
        'const program = Effect.gen(function* () {',
        '  const cache = makeItemCache;',
        '  return cache;',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-cache] a listed construction from another module read with yield star becomes the memoised function itself',
    options: LISTED,
    code: importedRead,
    errors: [reportAt('autoMemo', 4, 17)],
    output: withHeader(
      lines(
        IMPORT_MEMO,
        'const program = Effect.gen(function* () {',
        '  const cache = makeItemCache;',
        "  return yield* cache('a');",
        '});',
      ),
    ),
  },
  {
    name: '[migrate-cache] a listed construction already read through use after migrate-gen becomes the memoised function itself',
    options: LISTED,
    code: withHeader(
      lines(
        IMPORT_MEMO,
        'const program = op()(async ({ use }) => {',
        '  const cache = await use(makeItemCache);',
        "  return await use(cache('a'));",
        '});',
      ),
    ),
    errors: [reportAt('autoMemo', 4, 17)],
    output: withHeader(
      lines(
        IMPORT_MEMO,
        'const program = op()(async ({ use }) => {',
        '  const cache = makeItemCache;',
        "  return await use(cache('a'));",
        '});',
      ),
    ),
  },
  {
    name: '[migrate-cache][T-1317] a cache that reads only module names moves to module level',
    code: withHeader(
      lines(
        'const load = (id: string) => fetchOne(id);',
        'const program = op()(async ({ use }) => {',
        '  const cache = await use(Cache.makeWith((id: string) => load(id), { capacity: 4, timeToLive: Duration.minutes(1) }));',
        "  return await use(cache('a'));",
        '});',
      ),
    ),
    errors: [reportAt('autoMemoHoist', 4, 27)],
    output: withHeader(
      lines(
        'const load = (id: string) => fetchOne(id);',
        'const cache = memo((id: string) => load(id), { key: (id) => id, capacity: 4, ttl: 60_000 });',
        'const program = op()(async ({ use }) => {',
        "  return await use(cache('a'));",
        '});',
      ),
    ),
  },
  {
    name: '[migrate-cache][T-1317] the memo of an op inside an exported object goes before the whole statement with that indent',
    code: withHeader(
      lines(
        'export const wiring = {',
        '  items: () =>',
        '    op()(async ({ use }) => {',
        '      const cache = await use(Cache.make({',
        '        lookup: load,',
        '        capacity: 8,',
        '      }));',
        "      return await use(cache('a'));",
        '    }),',
        '};',
      ),
    ),
    errors: [reportAt('autoMemoHoist', 5, 31)],
    output: withHeader(
      lines(
        'const cache = memo((k: Parameters<typeof load>[0]) => load(k), {',
        '  key: (k) => k,',
        '  capacity: 8,',
        '});',
        'export const wiring = {',
        '  items: () =>',
        '    op()(async ({ use }) => {',
        "      return await use(cache('a'));",
        '    }),',
        '};',
      ),
    ),
  },
  {
    name: '[migrate-cache][T-1317] a lookup that reads a local of the op stays in the op without the wrapper',
    code: withHeader(
      lines(
        'const program = op()(async ({ use, deps }) => {',
        '  const store = deps.store;',
        '  const cache = await use(Cache.makeWith((id: string) => store.read(id), { capacity: 1 }));',
        "  return await use(cache('a'));",
        '});',
      ),
    ),
    errors: [reportAt('autoMemo', 4, 27)],
    output: withHeader(
      lines(
        'const program = op()(async ({ use, deps }) => {',
        '  const store = deps.store;',
        '  const cache = memo((id: string) => store.read(id), { key: (id) => id, capacity: 1 });',
        "  return await use(cache('a'));",
        '});',
      ),
    ),
  },
  {
    name: '[migrate-cache][T-1317] a lookup that reads the deps parameter itself stays in the op',
    code: withHeader(
      lines(
        'const program = op()(async ({ use, deps }) => {',
        '  const cache = await use(Cache.makeWith((id: string) => deps.store.read(id), { capacity: 1 }));',
        "  return await use(cache('a'));",
        '});',
      ),
    ),
    errors: [reportAt('autoMemo', 3, 27)],
    output: withHeader(
      lines(
        'const program = op()(async ({ use, deps }) => {',
        '  const cache = memo((id: string) => deps.store.read(id), { key: (id) => id, capacity: 1 });',
        "  return await use(cache('a'));",
        '});',
      ),
    ),
  },
  {
    name: '[migrate-cache][T-1317] a name taken at module level or a let declaration is not moved',
    code: withHeader(
      lines(
        'const cache = new Map<string, string>();',
        'const first = op()(async ({ use }) => {',
        '  const cache = await use(Cache.make({ lookup: load, capacity: 2 }));',
        "  return await use(cache('a'));",
        '});',
        'const second = op()(async ({ use }) => {',
        '  let table = await use(Cache.make({ lookup: load, capacity: 2 }));',
        "  return await use(table('a'));",
        '});',
      ),
    ),
    errors: [reportAt('autoMemo', 4, 27), reportAt('autoMemo', 8, 25)],
    output: withHeader(
      lines(
        'const cache = new Map<string, string>();',
        'const first = op()(async ({ use }) => {',
        '  const cache = memo((k: Parameters<typeof load>[0]) => load(k), { key: (k) => k, capacity: 2 });',
        "  return await use(cache('a'));",
        '});',
        'const second = op()(async ({ use }) => {',
        '  let table = memo((k: Parameters<typeof load>[0]) => load(k), { key: (k) => k, capacity: 2 });',
        "  return await use(table('a'));",
        '});',
      ),
    ),
  },
  {
    name: '[migrate-cache][T-1317] a cache used as an expression inside an op loses the wrapper',
    code: withHeader(
      lines(
        'const program = op()(async ({ use }) => {',
        '  return await use(Cache.make({ lookup: load }));',
        '});',
      ),
    ),
    errors: [reportAt('autoMemo', 3, 20)],
    output: withHeader(
      lines(
        'const program = op()(async ({ use }) => {',
        '  return memo((k: Parameters<typeof load>[0]) => load(k), { key: (k) => k });',
        '});',
      ),
    ),
  },
];

runRuleCases(
  'migrate-cache',
  migrateCacheRule,
  { valid: [], invalid },
  { hosts: ['eslint', 'oxlint'] },
);
