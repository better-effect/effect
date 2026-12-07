import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { lines, withHeader } from '../support/migrate-cache.ts';
import { migrateCacheRule } from '../../src/rules/migrate-cache.ts';

const invalid: InvalidCase[] = [
  {
    name: "[migrate-cache] import { op } from '@better-effect/core'; / const load = op('load')(async ({ use }) => { /   const cache = await use(Cache.make({ lookup: (k) => fetchItem(k, use), capacity: 10 })); / });",
    code: withHeader(
      lines(
        "import { op } from '@better-effect/core';",
        "const load = op('load')(async ({ use }) => {",
        '  const cache = await use(Cache.make({ lookup: (k) => fetchItem(k, use), capacity: 10 }));',
        '});',
      ),
    ),
    errors: [report('autoMemo')],
    output: withHeader(
      lines(
        "import { op } from '@better-effect/core';",
        "const load = op('load')(async ({ use }) => {",
        '  const cache = memo((k) => fetchItem(k, use), { key: (k) => k, capacity: 10 });',
        '});',
      ),
    ),
  },
  {
    name: "[migrate-cache] import { op } from '@better-effect/core'; / const load = op('load')(async ({ use }) => { /   const limit = 5; /   const cache = await use(Cache.make({ lookup: fetchItem, capacity: limit })); / });",
    code: withHeader(
      lines(
        "import { op } from '@better-effect/core';",
        "const load = op('load')(async ({ use }) => {",
        '  const limit = 5;',
        '  const cache = await use(Cache.make({ lookup: fetchItem, capacity: limit }));',
        '});',
      ),
    ),
    errors: [report('autoMemo')],
    output: withHeader(
      lines(
        "import { op } from '@better-effect/core';",
        "const load = op('load')(async ({ use }) => {",
        '  const limit = 5;',
        '  const cache = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, capacity: limit });',
        '});',
      ),
    ),
  },
  {
    name: "[migrate-cache] import { op } from '@better-effect/core'; / const load = op('load')(async ({ use }) => { /   const cache = await use(Cache.make({ lookup: (k) => this.fetch(k), capacity: 10 })); / });",
    code: withHeader(
      lines(
        "import { op } from '@better-effect/core';",
        "const load = op('load')(async ({ use }) => {",
        '  const cache = await use(Cache.make({ lookup: (k) => this.fetch(k), capacity: 10 }));',
        '});',
      ),
    ),
    errors: [report('autoMemo')],
    output: withHeader(
      lines(
        "import { op } from '@better-effect/core';",
        "const load = op('load')(async ({ use }) => {",
        '  const cache = memo((k) => this.fetch(k), { key: (k) => k, capacity: 10 });',
        '});',
      ),
    ),
  },
  {
    name: "[migrate-cache] import { op } from '@better-effect/core'; / const load = op('load')(async ({ use }) => { /   const cache = await use(Cache.make({ lookup: function (k) { return arguments[0]; }, capacity: 10 })); / });",
    code: withHeader(
      lines(
        "import { op } from '@better-effect/core';",
        "const load = op('load')(async ({ use }) => {",
        '  const cache = await use(Cache.make({ lookup: function (k) { return arguments[0]; }, capacity: 10 }));',
        '});',
      ),
    ),
    errors: [report('autoMemo')],
    output: withHeader(
      lines(
        "import { op } from '@better-effect/core';",
        "const load = op('load')(async ({ use }) => {",
        '  const cache = memo(function (k) { return arguments[0]; }, { key: (k) => k, capacity: 10 });',
        '});',
      ),
    ),
  },
  {
    name: "[migrate-cache] import { op } from '@better-effect/core'; / const load = op('load')(async ({ use }) => { /   const cache = await use(Cache.make({ lookup: fetchItem, capacity: LIMIT })); / }); / const LIMIT = 5;",
    code: withHeader(
      lines(
        "import { op } from '@better-effect/core';",
        "const load = op('load')(async ({ use }) => {",
        '  const cache = await use(Cache.make({ lookup: fetchItem, capacity: LIMIT }));',
        '});',
        'const LIMIT = 5;',
      ),
    ),
    errors: [report('autoMemo')],
    output: withHeader(
      lines(
        "import { op } from '@better-effect/core';",
        "const load = op('load')(async ({ use }) => {",
        '  const cache = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, capacity: LIMIT });',
        '});',
        'const LIMIT = 5;',
      ),
    ),
  },
  {
    name: "[migrate-cache] import { op } from '@better-effect/core'; / const load = op('load')(async ({ use }) => { /   const cache = await use(Cache.make({ lookup: fetchItem, capacity: 10 })); / }); / export class Holder {} / const cache = 1;",
    code: withHeader(
      lines(
        "import { op } from '@better-effect/core';",
        "const load = op('load')(async ({ use }) => {",
        '  const cache = await use(Cache.make({ lookup: fetchItem, capacity: 10 }));',
        '});',
        'export class Holder {}',
        'const cache = 1;',
      ),
    ),
    errors: [report('autoMemo')],
    output: withHeader(
      lines(
        "import { op } from '@better-effect/core';",
        "const load = op('load')(async ({ use }) => {",
        '  const cache = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, capacity: 10 });',
        '});',
        'export class Holder {}',
        'const cache = 1;',
      ),
    ),
  },
  {
    name: "[migrate-cache] import { op } from '@better-effect/core'; / const load = op('load')(async ({ use }) => { /   const cache = await use(Cache.make({ lookup: (k) => { const v = k; try { return v; } catch (e) { return e; } }, capacity: 10 })); / });",
    code: withHeader(
      lines(
        "import { op } from '@better-effect/core';",
        "const load = op('load')(async ({ use }) => {",
        '  const cache = await use(Cache.make({ lookup: (k) => { const v = k; try { return v; } catch (e) { return e; } }, capacity: 10 }));',
        '});',
      ),
    ),
    errors: [report('autoMemoHoist')],
    output: withHeader(
      lines(
        "import { op } from '@better-effect/core';",
        'const cache = memo((k) => { const v = k; try { return v; } catch (e) { return e; } }, { key: (k) => k, capacity: 10 });',
        "const load = op('load')(async ({ use }) => {",
        '});',
      ),
    ),
  },
  {
    name: "[migrate-cache] import { op } from '@better-effect/core'; / const load = op('load')(async ({ use }) => { /   const cache = await use(Cache.make({ lookup: ([a, ...b] = [], { c: { d } } = {}) => a, capacity: 10 })); / });",
    code: withHeader(
      lines(
        "import { op } from '@better-effect/core';",
        "const load = op('load')(async ({ use }) => {",
        '  const cache = await use(Cache.make({ lookup: ([a, ...b] = [], { c: { d } } = {}) => a, capacity: 10 }));',
        '});',
      ),
    ),
    errors: [report('fallbackCacheShape')],
    output: null,
  },
  {
    name: "[migrate-cache] import { op } from '@better-effect/core'; / export const load = op('load')(async ({ use }) => { /   const cache = await use(Cache.make({ lookup: Helper.fetch, capacity: 10 })); / }); / export class Helper {}",
    code: withHeader(
      lines(
        "import { op } from '@better-effect/core';",
        "export const load = op('load')(async ({ use }) => {",
        '  const cache = await use(Cache.make({ lookup: Helper.fetch, capacity: 10 }));',
        '});',
        'export class Helper {}',
      ),
    ),
    errors: [report('autoMemo')],
    output: withHeader(
      lines(
        "import { op } from '@better-effect/core';",
        "export const load = op('load')(async ({ use }) => {",
        '  const cache = memo((k: Parameters<typeof Helper.fetch>[0]) => Helper.fetch(k), { key: (k) => k, capacity: 10 });',
        '});',
        'export class Helper {}',
      ),
    ),
  },
  {
    name: "[migrate-cache] import * as Core from '@better-effect/core'; / const load = op('load')(async ({ use }) => { /   const cache = await use(Cache.make({ lookup: fetchItem, capacity: 10 })); / });",
    code: withHeader(
      lines(
        "import * as Core from '@better-effect/core';",
        "const load = op('load')(async ({ use }) => {",
        '  const cache = await use(Cache.make({ lookup: fetchItem, capacity: 10 }));',
        '});',
      ),
    ),
    errors: [report('autoMemoHoist')],
    output: withHeader(
      lines(
        "import * as Core from '@better-effect/core';",
        'const cache = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, capacity: 10 });',
        "const load = op('load')(async ({ use }) => {",
        '});',
      ),
    ),
  },
  {
    name: "[migrate-cache] import { op } from '@better-effect/core'; / const x = { load: op('load')(async ({ use }) => { /   const cache = await use(Cache.make({ lookup: fetchItem, capacity: 10 })); / }) };",
    code: withHeader(
      lines(
        "import { op } from '@better-effect/core';",
        "const x = { load: op('load')(async ({ use }) => {",
        '  const cache = await use(Cache.make({ lookup: fetchItem, capacity: 10 }));',
        '}) };',
      ),
    ),
    errors: [report('autoMemoHoist')],
    output: withHeader(
      lines(
        "import { op } from '@better-effect/core';",
        'const cache = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, capacity: 10 });',
        "const x = { load: op('load')(async ({ use }) => {",
        '}) };',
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
