import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { lines, withHeader } from '../support/migrate-cache.ts';
import { migrateCacheRule } from '../../src/rules/migrate-cache.ts';

const invalid: InvalidCase[] = [
  {
    name: '[migrate-cache] const c = Cache.make({ /   lookup: (k: string) => fetchItem(k), /   capacity: 10, /   timeToLive: Duration.minutes(1), / });',
    code: withHeader(
      lines(
        'const c = Cache.make({',
        '  lookup: (k: string) => fetchItem(k),',
        '  capacity: 10,',
        '  timeToLive: Duration.minutes(1),',
        '});',
      ),
    ),
    errors: [report('autoMemo')],
    output: withHeader(
      lines(
        'const c = memo((k: string) => fetchItem(k), {',
        '  key: (k) => k,',
        '  capacity: 10,',
        '  ttl: 60_000,',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-cache] function f() { /   const c = Cache.make({ /     lookup: fetchItem, /     capacity: 10, /   }); / }',
    code: withHeader(
      lines(
        'function f() {',
        '  const c = Cache.make({',
        '    lookup: fetchItem,',
        '    capacity: 10,',
        '  });',
        '}',
      ),
    ),
    errors: [report('autoMemo')],
    output: withHeader(
      lines(
        'function f() {',
        '  const c = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), {',
        '    key: (k) => k,',
        '    capacity: 10,',
        '  });',
        '}',
      ),
    ),
  },
  {
    name: "[migrate-cache] const program = Effect.gen(function* () { /   const cache = yield* Cache.make({ lookup: fetchItem, capacity: 10 }); /   return yield* Cache.get(cache, 'a'); / });",
    code: withHeader(
      lines(
        'const program = Effect.gen(function* () {',
        '  const cache = yield* Cache.make({ lookup: fetchItem, capacity: 10 });',
        "  return yield* Cache.get(cache, 'a');",
        '});',
      ),
    ),
    errors: [report('autoMemo'), report('autoCacheGet')],
    output: withHeader(
      lines(
        'const program = Effect.gen(function* () {',
        '  const cache = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, capacity: 10 });',
        "  return yield* cache('a');",
        '});',
      ),
    ),
  },
  {
    name: "[migrate-cache] import { op } from '@better-effect/core'; / const load = op('load')(async ({ use }) => { /   const cache = await use(Cache.make({ lookup: fetchItem, capacity: 10 })); /   return cache('a'); / });",
    code: withHeader(
      lines(
        "import { op } from '@better-effect/core';",
        "const load = op('load')(async ({ use }) => {",
        '  const cache = await use(Cache.make({ lookup: fetchItem, capacity: 10 }));',
        "  return cache('a');",
        '});',
      ),
    ),
    errors: [report('autoMemoHoist')],
    output: withHeader(
      lines(
        "import { op } from '@better-effect/core';",
        'const cache = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, capacity: 10 });',
        "const load = op('load')(async ({ use }) => {",
        "  return cache('a');",
        '});',
      ),
    ),
  },
  {
    name: "[migrate-cache] import { op } from '@better-effect/core'; / export const load = op('load')(async ({ use }) => { /   // the cache /   const cache = await use(Cache.make({ /     lookup: fetchItem, /     capacity: 10, /   })); /   return cache('a'); / });",
    code: withHeader(
      lines(
        "import { op } from '@better-effect/core';",
        "export const load = op('load')(async ({ use }) => {",
        '  // the cache',
        '  const cache = await use(Cache.make({',
        '    lookup: fetchItem,',
        '    capacity: 10,',
        '  }));',
        "  return cache('a');",
        '});',
      ),
    ),
    errors: [report('autoMemoHoist')],
    output: withHeader(
      lines(
        "import { op } from '@better-effect/core';",
        'const cache = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), {',
        '  key: (k) => k,',
        '  capacity: 10,',
        '});',
        "export const load = op('load')(async ({ use }) => {",
        '  // the cache',
        "  return cache('a');",
        '});',
      ),
    ),
  },
  {
    name: "[migrate-cache] import { op } from '@better-effect/core'; / const load = op('load')(async (ctx) => { /   const cache = await ctx.use(Cache.make({ lookup: fetchItem, capacity: 10 })); /   return cache('a'); / });",
    code: withHeader(
      lines(
        "import { op } from '@better-effect/core';",
        "const load = op('load')(async (ctx) => {",
        '  const cache = await ctx.use(Cache.make({ lookup: fetchItem, capacity: 10 }));',
        "  return cache('a');",
        '});',
      ),
    ),
    errors: [report('autoMemoHoist')],
    output: withHeader(
      lines(
        "import { op } from '@better-effect/core';",
        'const cache = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, capacity: 10 });',
        "const load = op('load')(async (ctx) => {",
        "  return cache('a');",
        '});',
      ),
    ),
  },
  {
    name: "[migrate-cache] import { op } from '@better-effect/core'; / const load = op('load')(async ({ use }) => { /   const cache = await run(Cache.make({ lookup: fetchItem, capacity: 10 })); / });",
    code: withHeader(
      lines(
        "import { op } from '@better-effect/core';",
        "const load = op('load')(async ({ use }) => {",
        '  const cache = await run(Cache.make({ lookup: fetchItem, capacity: 10 }));',
        '});',
      ),
    ),
    errors: [report('fallbackCacheShape')],
    output: null,
  },
  {
    name: "[migrate-cache] import { op } from '@better-effect/core'; / const load = op('load')(async ({ use }) => { /   const cache = use(Cache.make({ lookup: fetchItem, capacity: 10 })); / });",
    code: withHeader(
      lines(
        "import { op } from '@better-effect/core';",
        "const load = op('load')(async ({ use }) => {",
        '  const cache = use(Cache.make({ lookup: fetchItem, capacity: 10 }));',
        '});',
      ),
    ),
    errors: [report('fallbackCacheShape')],
    output: null,
  },
  {
    name: "[migrate-cache] import { op } from '@better-effect/core'; / const load = op('load')(async ({ use }) => { /   const cache = await use(Cache.make({ lookup: fetchItem, capacity: 10 }), 2); / });",
    code: withHeader(
      lines(
        "import { op } from '@better-effect/core';",
        "const load = op('load')(async ({ use }) => {",
        '  const cache = await use(Cache.make({ lookup: fetchItem, capacity: 10 }), 2);',
        '});',
      ),
    ),
    errors: [report('fallbackCacheShape')],
    output: null,
  },
  {
    name: "[migrate-cache] import { op } from '@better-effect/core'; / const load = op('load')(async ({ use }) => { /   let cache = await use(Cache.make({ lookup: fetchItem, capacity: 10 })); / });",
    code: withHeader(
      lines(
        "import { op } from '@better-effect/core';",
        "const load = op('load')(async ({ use }) => {",
        '  let cache = await use(Cache.make({ lookup: fetchItem, capacity: 10 }));',
        '});',
      ),
    ),
    errors: [report('autoMemo')],
    output: withHeader(
      lines(
        "import { op } from '@better-effect/core';",
        "const load = op('load')(async ({ use }) => {",
        '  let cache = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, capacity: 10 });',
        '});',
      ),
    ),
  },
  {
    name: "[migrate-cache] import { op } from '@better-effect/core'; / const load = op('load')(async ({ use }) => { /   const a = 1, cache = await use(Cache.make({ lookup: fetchItem, capacity: 10 })); / });",
    code: withHeader(
      lines(
        "import { op } from '@better-effect/core';",
        "const load = op('load')(async ({ use }) => {",
        '  const a = 1, cache = await use(Cache.make({ lookup: fetchItem, capacity: 10 }));',
        '});',
      ),
    ),
    errors: [report('autoMemo')],
    output: withHeader(
      lines(
        "import { op } from '@better-effect/core';",
        "const load = op('load')(async ({ use }) => {",
        '  const a = 1, cache = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, capacity: 10 });',
        '});',
      ),
    ),
  },
  {
    name: "[migrate-cache] import { op } from '@better-effect/core'; / const load = op('load')(async ({ use }) => { /   await use(Cache.make({ lookup: fetchItem, capacity: 10 })); / });",
    code: withHeader(
      lines(
        "import { op } from '@better-effect/core';",
        "const load = op('load')(async ({ use }) => {",
        '  await use(Cache.make({ lookup: fetchItem, capacity: 10 }));',
        '});',
      ),
    ),
    errors: [report('autoMemo')],
    output: withHeader(
      lines(
        "import { op } from '@better-effect/core';",
        "const load = op('load')(async ({ use }) => {",
        '  memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, capacity: 10 });',
        '});',
      ),
    ),
  },
  {
    name: "[migrate-cache] import { op } from '@better-effect/core'; / const load = op('load')(async ({ use }) => { /   if (x) { /     const cache = await use(Cache.make({ lookup: fetchItem, capacity: 10 })); /   } / });",
    code: withHeader(
      lines(
        "import { op } from '@better-effect/core';",
        "const load = op('load')(async ({ use }) => {",
        '  if (x) {',
        '    const cache = await use(Cache.make({ lookup: fetchItem, capacity: 10 }));',
        '  }',
        '});',
      ),
    ),
    errors: [report('autoMemo')],
    output: withHeader(
      lines(
        "import { op } from '@better-effect/core';",
        "const load = op('load')(async ({ use }) => {",
        '  if (x) {',
        '    const cache = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, capacity: 10 });',
        '  }',
        '});',
      ),
    ),
  },
  {
    name: "[migrate-cache] const load = other('load')(async ({ use }) => { /   const cache = await use(Cache.make({ lookup: fetchItem, capacity: 10 })); / });",
    code: withHeader(
      lines(
        "const load = other('load')(async ({ use }) => {",
        '  const cache = await use(Cache.make({ lookup: fetchItem, capacity: 10 }));',
        '});',
      ),
    ),
    errors: [report('autoMemo')],
    output: withHeader(
      lines(
        "const load = other('load')(async ({ use }) => {",
        '  const cache = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, capacity: 10 });',
        '});',
      ),
    ),
  },
  {
    name: "[migrate-cache] const load = op('load')(async ({ use }) => { /   const cache = await use(Cache.make({ lookup: fetchItem, capacity: 10 })); / });",
    code: withHeader(
      lines(
        "const load = op('load')(async ({ use }) => {",
        '  const cache = await use(Cache.make({ lookup: fetchItem, capacity: 10 }));',
        '});',
      ),
    ),
    errors: [report('autoMemoHoist')],
    output: withHeader(
      lines(
        'const cache = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, capacity: 10 });',
        "const load = op('load')(async ({ use }) => {",
        '});',
      ),
    ),
  },
  {
    name: "[migrate-cache] import { op as mk } from '@better-effect/core'; / const load = mk('load')(async ({ use }) => { /   const cache = await use(Cache.make({ lookup: fetchItem, capacity: 10 })); / });",
    code: withHeader(
      lines(
        "import { op as mk } from '@better-effect/core';",
        "const load = mk('load')(async ({ use }) => {",
        '  const cache = await use(Cache.make({ lookup: fetchItem, capacity: 10 }));',
        '});',
      ),
    ),
    errors: [report('autoMemoHoist')],
    output: withHeader(
      lines(
        "import { op as mk } from '@better-effect/core';",
        'const cache = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, capacity: 10 });',
        "const load = mk('load')(async ({ use }) => {",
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
