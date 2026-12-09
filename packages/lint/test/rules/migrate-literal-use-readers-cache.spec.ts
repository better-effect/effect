import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateCacheRule } from '../../src/rules/migrate-cache.ts';

const lines = (...rows: string[]): string => rows.join('\n');

const header = (head: string) => (code: string) => `${head}\n${code}`;

const cache = header(
  "import { Cache, Duration, Effect, Exit } from 'effect';\nimport { op } from '@better-effect/core';",
);

const MAKE = 'Cache.make({ lookup: fetchItem, capacity: 10 })';

const MEMO =
  'memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, capacity: 10 })';

const both = { hosts: ['eslint', 'oxlint'] } as const;

const cacheCases: InvalidCase[] = [
  {
    name: '[migrate-cache][T-1413] a cache construction awaited through an aliased use is hoisted',
    code: cache(
      lines(
        "const load = op('load')(async ({ use: step }) => {",
        `  const cache = await step(${MAKE});`,
        "  return cache('a');",
        '});',
      ),
    ),
    errors: [report('autoMemoHoist')],
    output: cache(
      lines(
        `const cache = ${MEMO};`,
        "const load = op('load')(async ({ use: step }) => {",
        "  return cache('a');",
        '});',
      ),
    ),
  },
  {
    name: '[migrate-cache][T-1413] a cache construction in a nested op that renamed use to use2 is hoisted',
    code: cache(
      lines(
        "const outer = op('outer')(async ({ use }) => {",
        "  return await use(op('inner')(async ({ use: use2 }) => {",
        `    const cache = await use2(${MAKE});`,
        "    return cache('a');",
        '  }));',
        '});',
      ),
    ),
    errors: [report('autoMemoHoist')],
    output: cache(
      lines(
        "const outer = op('outer')(async ({ use }) => {",
        `  const cache = ${MEMO};`,
        "  return await use(op('inner')(async ({ use: use2 }) => {",
        "    return cache('a');",
        '  }));',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-cache][T-1413] a listed memo awaited through an aliased use is the memo itself',
    code: cache(
      'const g = op()(async ({ use: step }) => { const c = await step(makeItemCache); });',
    ),
    options: [{ memoExports: ['makeItemCache'] }],
    errors: [report('autoMemo')],
    output: cache('const g = op()(async ({ use: step }) => { const c = makeItemCache; });'),
  },
  {
    name: '[migrate-cache][T-1413] a construction handed to the outer use inside a nested op is not rewritten in place',
    code: cache(
      lines(
        "const outer = op('outer')(async ({ use }) => {",
        "  return await use(op('inner')(async ({ use: use2 }) => {",
        `    const cache = await use(${MAKE});`,
        "    return cache('a');",
        '  }));',
        '});',
      ),
    ),
    errors: [report('fallbackCacheShape')],
    output: null,
  },
  {
    name: '[migrate-cache][T-1413] an unaliased use is hoisted as before',
    code: cache(
      lines(
        "const load = op('load')(async ({ use }) => {",
        `  const cache = await use(${MAKE});`,
        "  return cache('a');",
        '});',
      ),
    ),
    errors: [report('autoMemoHoist')],
    output: cache(
      lines(
        `const cache = ${MEMO};`,
        "const load = op('load')(async ({ use }) => {",
        "  return cache('a');",
        '});',
      ),
    ),
  },
];

runRuleCases('migrate-cache', migrateCacheRule, { valid: [], invalid: cacheCases }, both);
