import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { lines, withHeader } from '../support/migrate-cache.ts';
import { migrateCacheRule } from '../../src/rules/migrate-cache.ts';

const valid: ValidCase[] = [
  {
    name: '[migrate-cache] const cache = other(); / const g = Effect.gen(function* () { const c = yield* cache; });',
    code: withHeader(
      lines(
        'const cache = other();',
        'const g = Effect.gen(function* () { const c = yield* cache; });',
      ),
    ),
  },
  {
    name: '[migrate-cache] const g = Effect.gen(function* () { const c = yield* makeItemCache; });',
    code: withHeader('const g = Effect.gen(function* () { const c = yield* makeItemCache; });'),
  },
  {
    name: '[migrate-cache] const g = async () => { const c = await use(makeItemCache); };',
    code: withHeader('const g = async () => { const c = await use(makeItemCache); };'),
  },
  {
    name: '[migrate-cache] const g = async () => { const c = await use(other); };',
    code: withHeader('const g = async () => { const c = await use(other); };'),
  },
  {
    name: '[migrate-cache] const g = async () => { const c = await use(makeItemCache, 1); };',
    code: withHeader('const g = async () => { const c = await use(makeItemCache, 1); };'),
  },
  {
    name: '[migrate-cache] const g = async () => { const c = await ctx.use(makeItemCache); };',
    code: withHeader('const g = async () => { const c = await ctx.use(makeItemCache); };'),
  },
  {
    name: '[migrate-cache] const g = async () => { const c = await run(makeItemCache); };',
    code: withHeader('const g = async () => { const c = await run(makeItemCache); };'),
  },
  {
    name: '[migrate-cache] const g = async () => { const c = await makeItemCache; };',
    code: withHeader('const g = async () => { const c = await makeItemCache; };'),
  },
  {
    name: '[migrate-cache] const g = async () => { const c = await use(makeItemCache.x); };',
    code: withHeader('const g = async () => { const c = await use(makeItemCache.x); };'),
  },
  {
    name: '[migrate-cache] const g = async () => { const c = await use(makeItemCache, 1); }; (listed in memoExports)',
    code: withHeader('const g = async () => { const c = await use(makeItemCache, 1); };'),
    options: [{ memoExports: ['makeItemCache'] }],
  },
  {
    name: '[migrate-cache] const g = async () => { const c = await ctx.use(makeItemCache); }; (listed in memoExports)',
    code: withHeader('const g = async () => { const c = await ctx.use(makeItemCache); };'),
    options: [{ memoExports: ['makeItemCache'] }],
  },
  {
    name: '[migrate-cache] const g = async () => { const c = await run(makeItemCache); }; (listed in memoExports)',
    code: withHeader('const g = async () => { const c = await run(makeItemCache); };'),
    options: [{ memoExports: ['makeItemCache'] }],
  },
  {
    name: '[migrate-cache] const g = async () => { const c = await makeItemCache; }; (listed in memoExports)',
    code: withHeader('const g = async () => { const c = await makeItemCache; };'),
    options: [{ memoExports: ['makeItemCache'] }],
  },
  {
    name: '[migrate-cache] const g = async () => { const c = await use(makeItemCache.x); }; (listed in memoExports)',
    code: withHeader('const g = async () => { const c = await use(makeItemCache.x); };'),
    options: [{ memoExports: ['makeItemCache'] }],
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[migrate-cache] const c = Cache.make({ lookup: (k: string) => fetchItem(k), capacity: 10, timeToLive: Duration.minutes(1) });',
    code: withHeader(
      'const c = Cache.make({ lookup: (k: string) => fetchItem(k), capacity: 10, timeToLive: Duration.minutes(1) });',
    ),
    errors: [report('autoMemo')],
    output: withHeader(
      'const c = memo((k: string) => fetchItem(k), { key: (k) => k, capacity: 10, ttl: 60_000 });',
    ),
  },
  {
    name: '[migrate-cache] const c = Cache.make({ lookup: fetchItem, capacity: 10 });',
    code: withHeader('const c = Cache.make({ lookup: fetchItem, capacity: 10 });'),
    errors: [report('autoMemo')],
    output: withHeader(
      'const c = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, capacity: 10 });',
    ),
  },
  {
    name: '[migrate-cache] const c = Cache.make({ lookup: api.fetchItem, capacity: 10 });',
    code: withHeader('const c = Cache.make({ lookup: api.fetchItem, capacity: 10 });'),
    errors: [report('autoMemo')],
    output: withHeader(
      'const c = memo((k: Parameters<typeof api.fetchItem>[0]) => api.fetchItem(k), { key: (k) => k, capacity: 10 });',
    ),
  },
  {
    name: '[migrate-cache] const c = Cache.make({ lookup: makeLookup(), capacity: 10 });',
    code: withHeader('const c = Cache.make({ lookup: makeLookup(), capacity: 10 });'),
    errors: [report('fallbackCacheShape')],
    output: null,
  },
  {
    name: '[migrate-cache] const c = Cache.make({ lookup: () => fetchAll(), capacity: 1 });',
    code: withHeader('const c = Cache.make({ lookup: () => fetchAll(), capacity: 1 });'),
    errors: [report('autoMemo')],
    output: withHeader('const c = memo(() => fetchAll(), { capacity: 1 });'),
  },
  {
    name: '[migrate-cache] const c = Cache.make({ lookup: ({ id }) => fetchItem(id), capacity: 1 });',
    code: withHeader('const c = Cache.make({ lookup: ({ id }) => fetchItem(id), capacity: 1 });'),
    errors: [report('fallbackCacheShape')],
    output: null,
  },
  {
    name: '[migrate-cache] const c = Cache.make({ lookup: (a, b) => fetchItem(a), capacity: 1 });',
    code: withHeader('const c = Cache.make({ lookup: (a, b) => fetchItem(a), capacity: 1 });'),
    errors: [report('fallbackCacheShape')],
    output: null,
  },
  {
    name: '[migrate-cache] const c = Cache.make({ lookup: function (k) { return fetchItem(k); }, capacity: 1 });',
    code: withHeader(
      'const c = Cache.make({ lookup: function (k) { return fetchItem(k); }, capacity: 1 });',
    ),
    errors: [report('autoMemo')],
    output: withHeader(
      'const c = memo(function (k) { return fetchItem(k); }, { key: (k) => k, capacity: 1 });',
    ),
  },
  {
    name: '[migrate-cache] const c = Cache.make({ capacity: 10 });',
    code: withHeader('const c = Cache.make({ capacity: 10 });'),
    errors: [report('fallbackCacheShape')],
    output: null,
  },
  {
    name: "[migrate-cache] const c = Cache.make({ lookup: fetchItem, capacity: 10, requireServicesAt: 'lookup' });",
    code: withHeader(
      "const c = Cache.make({ lookup: fetchItem, capacity: 10, requireServicesAt: 'lookup' });",
    ),
    errors: [report('autoMemo')],
    output: withHeader(
      'const c = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, capacity: 10 });',
    ),
  },
  {
    name: "[migrate-cache] const c = Cache.make({ lookup: fetchItem, ['capacity']: 10 });",
    code: withHeader("const c = Cache.make({ lookup: fetchItem, ['capacity']: 10 });"),
    errors: [report('fallbackCacheShape')],
    output: null,
  },
  {
    name: '[migrate-cache] const c = Cache.make({ lookup: fetchItem, ...rest });',
    code: withHeader('const c = Cache.make({ lookup: fetchItem, ...rest });'),
    errors: [report('fallbackCacheShape')],
    output: null,
  },
  {
    name: '[migrate-cache] const c = Cache.make({ lookup: fetchItem, size: 3 });',
    code: withHeader('const c = Cache.make({ lookup: fetchItem, size: 3 });'),
    errors: [report('fallbackCacheShape')],
    output: null,
  },
  {
    name: '[migrate-cache] const c = Cache.make({ lookup: fetchItem, capacity });',
    code: withHeader('const c = Cache.make({ lookup: fetchItem, capacity });'),
    errors: [report('autoMemo')],
    output: withHeader(
      'const c = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, capacity });',
    ),
  },
  {
    name: "[migrate-cache] const c = Cache.make({ lookup: fetchItem, 'capacity': 10 });",
    code: withHeader("const c = Cache.make({ lookup: fetchItem, 'capacity': 10 });"),
    errors: [report('fallbackCacheShape')],
    output: null,
  },
  {
    name: '[migrate-cache] const c = Cache.make(options);',
    code: withHeader('const c = Cache.make(options);'),
    errors: [report('fallbackCacheShape')],
    output: null,
  },
  {
    name: '[migrate-cache] const c = Cache.make(...opts);',
    code: withHeader('const c = Cache.make(...opts);'),
    errors: [report('fallbackCacheShape')],
    output: null,
  },
  {
    name: '[migrate-cache] const c = Cache.make({ lookup: fetchItem }, extra);',
    code: withHeader('const c = Cache.make({ lookup: fetchItem }, extra);'),
    errors: [report('fallbackCacheShape')],
    output: null,
  },
  {
    name: '[migrate-cache] const c = Cache.make();',
    code: withHeader('const c = Cache.make();'),
    errors: [report('fallbackCacheShape')],
    output: null,
  },
];

runRuleCases(
  'migrate-cache',
  migrateCacheRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
