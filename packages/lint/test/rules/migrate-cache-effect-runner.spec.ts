import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateCacheRule } from '../../src/rules/migrate-cache.ts';

const HEADER = "import { Cache, Duration, Effect, Exit } from 'effect';\n";
const OP_IMPORT = "import { op } from '@better-effect/core';";
const MAKE = 'Cache.make({ lookup: fetchItem, capacity: 10 })';
const MEMO =
  'memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, capacity: 10 })';
const withHeader = (code: string): string => `${HEADER}${code}`;
const lines = (...rows: string[]): string => rows.join('\n');

/** A plain async function whose only statement is `statement`. */
const inAsync = (statement: string): string =>
  withHeader(`const main = async () => { ${statement} };`);

/** A rewrite: one `autoMemo` report and the given output. */
const rewrite = (name: string, code: string, output: string): InvalidCase => ({
  name,
  code,
  errors: [report('autoMemo')],
  output,
});

/** A fallback: one report and no fix. */
const fallback = (name: string, code: string, messageId: string): InvalidCase => ({
  name,
  code,
  errors: [report(messageId)],
  output: null,
});

const dropped: InvalidCase[] = [
  rewrite(
    'Effect.runSync around a construction',
    withHeader(`const cache = Effect.runSync(${MAKE});`),
    withHeader(`const cache = ${MEMO};`),
  ),
  rewrite(
    'an awaited Effect.runPromise in a plain async function',
    inAsync(`const cache = await Effect.runPromise(${MAKE});`),
    inAsync(`const cache = ${MEMO};`),
  ),
  rewrite(
    'Effect.runSync around Cache.makeWith',
    withHeader('const cache = Effect.runSync(Cache.makeWith(fetchItem, { capacity: 10 }));'),
    withHeader(`const cache = ${MEMO};`),
  ),
  rewrite(
    'an awaited Effect.runPromise in an op body stays in place',
    withHeader(
      lines(
        OP_IMPORT,
        "const load = op('load')(async ({ use }) => {",
        `  const cache = await Effect.runPromise(${MAKE});`,
        "  return cache('a');",
        '});',
      ),
    ),
    withHeader(
      lines(
        OP_IMPORT,
        "const load = op('load')(async ({ use }) => {",
        `  const cache = ${MEMO};`,
        "  return cache('a');",
        '});',
      ),
    ),
  ),
];

const spellings: InvalidCase[] = [
  rewrite(
    'Effect imported under another name',
    lines("import { Cache, Effect as E } from 'effect';", `const cache = E.runSync(${MAKE});`),
    lines("import { Cache, Effect as E } from 'effect';", `const cache = ${MEMO};`),
  ),
  rewrite(
    'runSync imported from effect/Effect',
    lines(
      "import { Cache } from 'effect';",
      "import { runSync } from 'effect/Effect';",
      `const cache = runSync(${MAKE});`,
    ),
    lines(
      "import { Cache } from 'effect';",
      "import { runSync } from 'effect/Effect';",
      `const cache = ${MEMO};`,
    ),
  ),
  rewrite(
    'a namespace import of effect/Effect',
    lines(
      "import { Cache } from 'effect';",
      "import * as Eff from 'effect/Effect';",
      `const cache = Eff.runSync(${MAKE});`,
    ),
    lines(
      "import { Cache } from 'effect';",
      "import * as Eff from 'effect/Effect';",
      `const cache = ${MEMO};`,
    ),
  ),
  rewrite(
    'Effect.runSync as the only pipe step',
    withHeader(`const cache = ${MAKE}.pipe(Effect.runSync);`),
    withHeader(`const cache = ${MEMO};`),
  ),
  rewrite(
    'an awaited Effect.runPromise as the only pipe step',
    inAsync(`const cache = await ${MAKE}.pipe(Effect.runPromise);`),
    inAsync(`const cache = ${MEMO};`),
  ),
];

const readAfter: InvalidCase[] = [
  {
    name: 'a read of the dropped runner result becomes a memo call',
    code: withHeader(
      lines(`const cache = Effect.runSync(${MAKE});`, "const v = Cache.get(cache, 'a');"),
    ),
    errors: [report('autoMemo'), report('autoCacheGet')],
    output: withHeader(lines(`const cache = ${MEMO};`, "const v = cache('a');")),
  },
];

const notTheCache: InvalidCase[] = [
  fallback(
    'Effect.runSyncExit',
    withHeader(`const exit = Effect.runSyncExit(${MAKE});`),
    'fallbackCacheShape',
  ),
  fallback(
    'an awaited Effect.runPromiseExit',
    inAsync(`const exit = await Effect.runPromiseExit(${MAKE});`),
    'fallbackCacheShape',
  ),
  fallback(
    'Effect.runPromise without await',
    withHeader(`const pending = Effect.runPromise(${MAKE});`),
    'fallbackCacheShape',
  ),
  fallback(
    'a returned Effect.runPromise',
    inAsync(`return Effect.runPromise(${MAKE});`),
    'fallbackCacheShape',
  ),
  fallback(
    'Effect.runPromise chained with then',
    withHeader(`Effect.runPromise(${MAKE}).then(start);`),
    'fallbackCacheShape',
  ),
  fallback(
    'Effect.runFork',
    withHeader(`const fiber = Effect.runFork(${MAKE});`),
    'fallbackCacheShape',
  ),
  fallback('Effect.runCallback', withHeader(`Effect.runCallback(${MAKE});`), 'fallbackCacheShape'),
  fallback(
    'Effect.runSyncExit as the only pipe step',
    withHeader(`const exit = ${MAKE}.pipe(Effect.runSyncExit);`),
    'fallbackCacheShape',
  ),
];

const optionsOrPattern: InvalidCase[] = [
  fallback(
    'an awaited Effect.runPromise with options',
    inAsync(`const cache = await Effect.runPromise(${MAKE}, { signal });`),
    'fallbackCacheShape',
  ),
  fallback(
    'a destructured Effect.runSync result',
    withHeader(`const { size } = Effect.runSync(${MAKE});`),
    'fallbackCacheShape',
  ),
];

const ownFallbacks: InvalidCase[] = [
  fallback(
    'an unreadable time to live inside Effect.runSync',
    withHeader(
      'const cache = Effect.runSync(Cache.make({ lookup: fetchItem, timeToLive: ttlOf() }));',
    ),
    'fallbackTtl',
  ),
  fallback(
    'an unreadable time to live inside Effect.runSyncExit',
    withHeader(
      'const exit = Effect.runSyncExit(Cache.make({ lookup: fetchItem, timeToLive: ttlOf() }));',
    ),
    'fallbackTtl',
  ),
  fallback(
    'a call lookup inside Effect.runSync',
    withHeader('const cache = Effect.runSync(Cache.make({ lookup: makeLookup(), capacity: 10 }));'),
    'fallbackCacheShape',
  ),
];

runRuleCases(
  'migrate-cache drops an Effect runner around a construction (T-1394)',
  migrateCacheRule,
  {
    valid: [],
    invalid: [
      ...dropped,
      ...spellings,
      ...readAfter,
      ...notTheCache,
      ...optionsOrPattern,
      ...ownFallbacks,
    ],
  },
  { hosts: ['eslint', 'oxlint'] },
);
