import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { lines, withHeader } from '../support/migrate-cache.ts';
import { migrateCacheRule } from '../../src/rules/migrate-cache.ts';

const invalid: InvalidCase[] = [
  {
    name: "[migrate-cache] const v = Cache.get(cache, 'a');",
    code: withHeader("const v = Cache.get(cache, 'a');"),
    errors: [report('autoCacheGet')],
    output: withHeader("const v = cache('a');"),
  },
  {
    name: '[migrate-cache] const v = Cache.get(cache);',
    code: withHeader('const v = Cache.get(cache);'),
    errors: [report('fallbackCacheMember')],
    output: null,
  },
  {
    name: '[migrate-cache] const v = Cache.get(cache, ...keys);',
    code: withHeader('const v = Cache.get(cache, ...keys);'),
    errors: [report('fallbackCacheMember')],
    output: null,
  },
  {
    name: '[migrate-cache] const v = Cache.get(caches[0], key);',
    code: withHeader('const v = Cache.get(caches[0], key);'),
    errors: [report('autoCacheGet')],
    output: withHeader('const v = caches[0](key);'),
  },
  {
    name: '[migrate-cache] const v = Cache.get(makeCache(), key);',
    code: withHeader('const v = Cache.get(makeCache(), key);'),
    errors: [report('autoCacheGet')],
    output: withHeader('const v = makeCache()(key);'),
  },
  {
    name: '[migrate-cache] const v = Cache.get(a ?? b, key);',
    code: withHeader('const v = Cache.get(a ?? b, key);'),
    errors: [report('autoCacheGet')],
    output: withHeader('const v = (a ?? b)(key);'),
  },
  {
    name: "[migrate-cache] const v = Cache.invalidate(cache, 'a');",
    code: withHeader("const v = Cache.invalidate(cache, 'a');"),
    errors: [report('autoCacheMember')],
    output: withHeader("const v = cache.invalidate('a');"),
  },
  {
    name: '[migrate-cache] const v = Cache.invalidateAll(cache);',
    code: withHeader('const v = Cache.invalidateAll(cache);'),
    errors: [report('autoCacheMember')],
    output: withHeader('const v = cache.invalidateAll();'),
  },
  {
    name: '[migrate-cache] const v = Cache.invalidateAll(cache, 1);',
    code: withHeader('const v = Cache.invalidateAll(cache, 1);'),
    errors: [report('fallbackCacheMember')],
    output: null,
  },
  {
    name: "[migrate-cache] const v = Cache.refresh(cache, 'a');",
    code: withHeader("const v = Cache.refresh(cache, 'a');"),
    errors: [report('fallbackCacheMember')],
    output: null,
  },
  {
    name: '[migrate-cache] const v = Cache.size(cache);',
    code: withHeader('const v = Cache.size(cache);'),
    errors: [report('fallbackCacheMember')],
    output: null,
  },
  {
    name: "[migrate-cache] const cache = Cache.make({ lookup: () => fetchAll(), capacity: 1 }); / const v = Cache.get(cache, 'a');",
    code: withHeader(
      lines(
        'const cache = Cache.make({ lookup: () => fetchAll(), capacity: 1 });',
        "const v = Cache.get(cache, 'a');",
      ),
    ),
    errors: [report('autoMemo'), report('autoCacheGet')],
    output: withHeader(
      lines('const cache = memo(() => fetchAll(), { capacity: 1 });', 'const v = cache();'),
    ),
  },
  {
    name: '[migrate-cache] const cache = Cache.make({ lookup: () => fetchAll(), capacity: 1 }); / const v = Cache.invalidate(cache, key);',
    code: withHeader(
      lines(
        'const cache = Cache.make({ lookup: () => fetchAll(), capacity: 1 });',
        'const v = Cache.invalidate(cache, key);',
      ),
    ),
    errors: [report('autoMemo'), report('autoCacheMember')],
    output: withHeader(
      lines(
        'const cache = memo(() => fetchAll(), { capacity: 1 });',
        'const v = cache.invalidate();',
      ),
    ),
  },
  {
    name: '[migrate-cache] const cache = Cache.make({ lookup: () => fetchAll(), capacity: 1 }); / const v = Cache.get(cache, cfg.key);',
    code: withHeader(
      lines(
        'const cache = Cache.make({ lookup: () => fetchAll(), capacity: 1 });',
        'const v = Cache.get(cache, cfg.key);',
      ),
    ),
    errors: [report('autoMemo'), report('autoCacheGet')],
    output: withHeader(
      lines('const cache = memo(() => fetchAll(), { capacity: 1 });', 'const v = cache();'),
    ),
  },
  {
    name: '[migrate-cache] const cache = Cache.make({ lookup: () => fetchAll(), capacity: 1 }); / const v = Cache.get(cache, cfg[key]);',
    followUp: true,
    code: withHeader(
      lines(
        'const cache = Cache.make({ lookup: () => fetchAll(), capacity: 1 });',
        'const v = Cache.get(cache, cfg[key]);',
      ),
    ),
    errors: [report('autoMemo'), report('fallbackCacheMember')],
    output: withHeader(
      lines(
        'const cache = memo(() => fetchAll(), { capacity: 1 });',
        'const v = Cache.get(cache, cfg[key]);',
      ),
    ),
  },
  {
    name: '[migrate-cache] const cache = Cache.make({ lookup: () => fetchAll(), capacity: 1 }); / const v = Cache.get(cache, `k`);',
    code: withHeader(
      lines(
        'const cache = Cache.make({ lookup: () => fetchAll(), capacity: 1 });',
        'const v = Cache.get(cache, `k`);',
      ),
    ),
    errors: [report('autoMemo'), report('autoCacheGet')],
    output: withHeader(
      lines('const cache = memo(() => fetchAll(), { capacity: 1 });', 'const v = cache();'),
    ),
  },
  {
    name: '[migrate-cache] const cache = Cache.make({ lookup: () => fetchAll(), capacity: 1 }); / const v = Cache.get(cache, `k${x}`);',
    followUp: true,
    code: withHeader(
      lines(
        'const cache = Cache.make({ lookup: () => fetchAll(), capacity: 1 });',
        'const v = Cache.get(cache, `k${x}`);',
      ),
    ),
    errors: [report('autoMemo'), report('fallbackCacheMember')],
    output: withHeader(
      lines(
        'const cache = memo(() => fetchAll(), { capacity: 1 });',
        'const v = Cache.get(cache, `k${x}`);',
      ),
    ),
  },
  {
    name: '[migrate-cache] const cache = Cache.make({ lookup: () => fetchAll(), capacity: 1 }); / const v = Cache.get(cache, compute());',
    followUp: true,
    code: withHeader(
      lines(
        'const cache = Cache.make({ lookup: () => fetchAll(), capacity: 1 });',
        'const v = Cache.get(cache, compute());',
      ),
    ),
    errors: [report('autoMemo'), report('fallbackCacheMember')],
    output: withHeader(
      lines(
        'const cache = memo(() => fetchAll(), { capacity: 1 });',
        'const v = Cache.get(cache, compute());',
      ),
    ),
  },
  {
    name: '[migrate-cache] const cache = Cache.make({ lookup: () => fetchAll(), capacity: 1 }); / const v = Cache.invalidateAll(cache);',
    code: withHeader(
      lines(
        'const cache = Cache.make({ lookup: () => fetchAll(), capacity: 1 });',
        'const v = Cache.invalidateAll(cache);',
      ),
    ),
    errors: [report('autoMemo'), report('autoCacheMember')],
    output: withHeader(
      lines(
        'const cache = memo(() => fetchAll(), { capacity: 1 });',
        'const v = cache.invalidateAll();',
      ),
    ),
  },
  {
    name: "[migrate-cache] const cache = Cache.makeWith(() => fetchAll(), { capacity: 1 }); / const v = Cache.get(cache, 'a');",
    code: withHeader(
      lines(
        'const cache = Cache.makeWith(() => fetchAll(), { capacity: 1 });',
        "const v = Cache.get(cache, 'a');",
      ),
    ),
    errors: [report('autoMemo'), report('autoCacheGet')],
    output: withHeader(
      lines('const cache = memo(() => fetchAll(), { capacity: 1 });', 'const v = cache();'),
    ),
  },
  {
    name: "[migrate-cache] const cache = memo(() => fetchAll(), { capacity: 1 }); / const v = Cache.get(cache, 'a');",
    code: withHeader(
      lines(
        'const cache = memo(() => fetchAll(), { capacity: 1 });',
        "const v = Cache.get(cache, 'a');",
      ),
    ),
    errors: [report('autoCacheGet')],
    output: withHeader(
      lines('const cache = memo(() => fetchAll(), { capacity: 1 });', 'const v = cache();'),
    ),
  },
  {
    name: "[migrate-cache] const cache = Effect.runSync(Cache.make({ lookup: () => fetchAll(), capacity: 1 })); / const v = Cache.get(cache, 'a');",
    code: withHeader(
      lines(
        'const cache = Effect.runSync(Cache.make({ lookup: () => fetchAll(), capacity: 1 }));',
        "const v = Cache.get(cache, 'a');",
      ),
    ),
    errors: [report('autoMemo'), report('autoCacheGet')],
    output: withHeader(
      lines('const cache = memo(() => fetchAll(), { capacity: 1 });', 'const v = cache();'),
    ),
  },
  {
    name: "[migrate-cache] const cache = Cache.make({ lookup: (k) => fetch(k), capacity: 1 }); / const v = Cache.get(cache, 'a');",
    code: withHeader(
      lines(
        'const cache = Cache.make({ lookup: (k) => fetch(k), capacity: 1 });',
        "const v = Cache.get(cache, 'a');",
      ),
    ),
    errors: [report('autoMemo'), report('autoCacheGet')],
    output: withHeader(
      lines(
        'const cache = memo((k) => fetch(k), { key: (k) => k, capacity: 1 });',
        "const v = cache('a');",
      ),
    ),
  },
  {
    name: "[migrate-cache] const cache = Cache.make({ capacity: 1 }); / const v = Cache.get(cache, 'a');",
    followUp: true,
    code: withHeader(
      lines('const cache = Cache.make({ capacity: 1 });', "const v = Cache.get(cache, 'a');"),
    ),
    errors: [report('fallbackCacheShape'), report('autoCacheGet')],
    output: withHeader(
      lines('const cache = Cache.make({ capacity: 1 });', "const v = cache('a');"),
    ),
  },
  {
    name: "[migrate-cache] const cache = Cache.make(opts); / const v = Cache.get(cache, 'a');",
    followUp: true,
    code: withHeader(lines('const cache = Cache.make(opts);', "const v = Cache.get(cache, 'a');")),
    errors: [report('fallbackCacheShape'), report('autoCacheGet')],
    output: withHeader(lines('const cache = Cache.make(opts);', "const v = cache('a');")),
  },
  {
    name: "[migrate-cache] let cache; / const v = Cache.get(cache, 'a');",
    code: withHeader(lines('let cache;', "const v = Cache.get(cache, 'a');")),
    errors: [report('autoCacheGet')],
    output: withHeader(lines('let cache;', "const v = cache('a');")),
  },
  {
    name: '[migrate-cache] const cache = Cache.make({ lookup: fetchItem, capacity: 1 }); / const g = Effect.gen(function* () { const c = yield* cache; });',
    code: withHeader(
      lines(
        'const cache = Cache.make({ lookup: fetchItem, capacity: 1 });',
        'const g = Effect.gen(function* () { const c = yield* cache; });',
      ),
    ),
    errors: [report('autoMemo'), report('autoMemo')],
    output: withHeader(
      lines(
        'const cache = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, capacity: 1 });',
        'const g = Effect.gen(function* () { const c = cache; });',
      ),
    ),
  },
  {
    name: '[migrate-cache] const cache = Cache.makeWith(fetchItem, { capacity: 1 }); / const g = Effect.gen(function* () { const c = yield* cache; });',
    code: withHeader(
      lines(
        'const cache = Cache.makeWith(fetchItem, { capacity: 1 });',
        'const g = Effect.gen(function* () { const c = yield* cache; });',
      ),
    ),
    errors: [report('autoMemo'), report('autoMemo')],
    output: withHeader(
      lines(
        'const cache = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, capacity: 1 });',
        'const g = Effect.gen(function* () { const c = cache; });',
      ),
    ),
  },
  {
    name: '[migrate-cache] const cache = Cache.make({ lookup: fetchItem, capacity: 1 }); / const g = Effect.gen(function* () { const c = yield cache; });',
    code: withHeader(
      lines(
        'const cache = Cache.make({ lookup: fetchItem, capacity: 1 });',
        'const g = Effect.gen(function* () { const c = yield cache; });',
      ),
    ),
    errors: [report('autoMemo')],
    output: withHeader(
      lines(
        'const cache = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, capacity: 1 });',
        'const g = Effect.gen(function* () { const c = yield cache; });',
      ),
    ),
  },
  {
    name: '[migrate-cache] const cache = Cache.make({ lookup: fetchItem, capacity: 1 }); / const g = Effect.gen(function* () { const c = yield* other; });',
    code: withHeader(
      lines(
        'const cache = Cache.make({ lookup: fetchItem, capacity: 1 });',
        'const g = Effect.gen(function* () { const c = yield* other; });',
      ),
    ),
    errors: [report('autoMemo')],
    output: withHeader(
      lines(
        'const cache = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, capacity: 1 });',
        'const g = Effect.gen(function* () { const c = yield* other; });',
      ),
    ),
  },
  {
    name: '[migrate-cache] const g = Effect.gen(function* () { const c = yield* makeItemCache; }); (listed in memoExports)',
    code: withHeader('const g = Effect.gen(function* () { const c = yield* makeItemCache; });'),
    options: [{ memoExports: ['makeItemCache'] }],
    errors: [report('autoMemo')],
    output: withHeader('const g = Effect.gen(function* () { const c = makeItemCache; });'),
  },
  {
    name: '[migrate-cache] const g = async () => { const c = await use(makeItemCache); }; (listed in memoExports)',
    code: withHeader('const g = async () => { const c = await use(makeItemCache); };'),
    options: [{ memoExports: ['makeItemCache'] }],
    errors: [report('autoMemo')],
    output: withHeader('const g = async () => { const c = makeItemCache; };'),
  },
];

runRuleCases(
  'migrate-cache',
  migrateCacheRule,
  { valid: [], invalid },
  { hosts: ['eslint', 'oxlint'] },
);
