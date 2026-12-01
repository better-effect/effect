/*
# T-1398: migrate-cache drops a ManagedRuntime runner that only yields the cache; migrate-services leaves such a run to it

Task T-1398 (GAP, found by T-1394). `rt.runPromise(Cache.make(...))` / `rt.runSync(Cache.make(...))` on a `ManagedRuntime` ended as `run(op(...)(... provide(memo(...), ...)))`, which does not type-check. The scenarios are also in the headers of `packages/lint/test/rules/migrate-cache-runtime-runner.spec.ts` (rules `migrate-cache` and `migrate-services`).

Why dropping the runner keeps the meaning: building a cache only allocates it, so the runtime yields the cache and nothing else. `memo(lookup)` takes no dependencies at construction: its lookup runs when a read `cache(key)` is run, and that run supplies the lookup's dependencies. The runtime's layers reach the lookup through the read (`rt.runPromise(Cache.get(c, k))` becomes a run that provides `rt.deps` to `c(k)`), never through the construction. The only runtime that can be dropped is one the file declares as `ManagedRuntime.make(...)`: any other receiver of a runner method is not known to be a runtime, so the construction is reported.

```gherkin
Feature: a runtime run around a cache construction is dropped or reported

  Background:
    Given a file that imports `Cache`, `Effect`, `Layer` and `ManagedRuntime` from 'effect'
    And `const rt = ManagedRuntime.make(layer)` at module level

  # valid
  Scenario: a runtime run that only yields the cache is dropped
    Given `rt.runSync(Cache.make(...))`, `rt.runSync(Cache.makeWith(...))`, or `await rt.runPromise(Cache.make(...))` in a plain async function
    When migrate-cache runs with --fix
    Then it reports `autoMemo` and writes `memo(...)` in place of the whole runner call (and of its `await`)

  # valid
  Scenario: a lookup that reads a service is dropped the same way
    Given `rt.runSync(Cache.make({ lookup: (k) => Effect.flatMap(Db, (db) => db.get(k)), capacity: 10 }))`
    When migrate-cache runs with --fix
    Then the lookup text is kept in the memo, because the read supplies its dependencies

  # valid
  Scenario: a runtime run in an op body is dropped in place, not hoisted
    Given `const cache = await rt.runPromise(Cache.make(...))` in an op body
    When migrate-cache runs with --fix
    Then the op body holds `const cache = memo(...)`, so every call still builds its own cache

  # valid
  Scenario: every spelling of the runtime declaration is recognised
    Given the runtime declared with `ManagedRuntime` imported as `MR`, or as a namespace import of 'effect/ManagedRuntime'
    When migrate-cache runs with --fix
    Then `MR.make(layer)` counts as a runtime and the run is dropped

  # valid
  Scenario: a read of the dropped runner's result becomes a memo call
    Given `const cache = rt.runSync(Cache.make(...))` and `Cache.get(cache, 'a')`
    When migrate-cache runs with --fix
    Then the construction becomes `memo(...)` and the read becomes `cache('a')`

  # invalid
  Scenario: a runtime run whose result is not the cache is a fallback
    Given `rt.runSyncExit(...)`, an awaited `rt.runPromiseExit(...)`, `rt.runFork(...)`, `rt.runCallback(...)`, a `rt.runPromise(...)` that is not awaited, `rt.runPromise(..., { signal })`, or a destructured `rt.runSync(...)`
    When migrate-cache runs with --fix
    Then it reports `fallbackCacheShape` on the construction and changes nothing

  # invalid
  Scenario: a runner method of an object that is not known to be a runtime is a fallback
    Given `rt.runSync(Cache.make(...))` where `rt` is a parameter, a `declare const`, an import, a property (`app.runtime`), the result of a call, or a name the file declares twice, or a variable whose initialiser is not `ManagedRuntime.make(...)`
    When migrate-cache runs with --fix
    Then it reports `fallbackCacheShape` on the construction and changes nothing

  # exceptional
  Scenario: a construction that cannot become memo keeps its own fallback inside a runtime run
    Given `rt.runSync(Cache.make(...))` whose time to live cannot be read, or whose lookup is a call
    When migrate-cache runs with --fix
    Then it reports only `fallbackTtl` on the value, or only `fallbackCacheShape`, once, and changes nothing

  # invalid
  Scenario: migrate-services does not wrap a runtime run whose operand is a construction
    Given `const rt = ManagedRuntime.make(layer)` and `await rt.runPromise(Cache.make(...))` (or `Cache.makeWith`, or `Cache` imported as `C`)
    When migrate-services runs with --fix
    Then it reports `fallbackLayer` on the `ManagedRuntime.make` call and changes nothing, so migrate-cache owns the construction

  # valid
  Scenario: migrate-services still wraps any other runtime run
    Given `const rt = ManagedRuntime.make(layer)` and `rt.runPromise(handler(ids))`
    When migrate-services runs with --fix
    Then it reports `autoManagedRuntime` and writes the run over `rt.deps`
```

Unit tests are generated from this BDD description.
*/

import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateCacheRule } from '../../src/rules/migrate-cache.ts';
import { migrateServicesRule } from '../../src/rules/migrate-services.ts';

const HEADER =
  "import { Cache, Effect, Layer, ManagedRuntime } from 'effect';\nconst rt = ManagedRuntime.make(layer);\n";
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
    'rt.runSync around a construction',
    withHeader(`const cache = rt.runSync(${MAKE});`),
    withHeader(`const cache = ${MEMO};`),
  ),
  rewrite(
    'an awaited rt.runPromise in a plain async function',
    inAsync(`const cache = await rt.runPromise(${MAKE});`),
    inAsync(`const cache = ${MEMO};`),
  ),
  rewrite(
    'rt.runSync around Cache.makeWith',
    withHeader('const cache = rt.runSync(Cache.makeWith(fetchItem, { capacity: 10 }));'),
    withHeader(`const cache = ${MEMO};`),
  ),
  rewrite(
    'a lookup that reads a service keeps its text in the memo',
    withHeader(
      'const cache = rt.runSync(Cache.make({ lookup: (k: string) => Effect.flatMap(Db, (db) => db.get(k)), capacity: 10 }));',
    ),
    withHeader(
      'const cache = memo((k: string) => Effect.flatMap(Db, (db) => db.get(k)), { key: (k) => k, capacity: 10 });',
    ),
  ),
  rewrite(
    'an awaited rt.runPromise in an op body stays in place',
    withHeader(
      lines(
        OP_IMPORT,
        "const load = op('load')(async ({ use }) => {",
        `  const cache = await rt.runPromise(${MAKE});`,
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
    'ManagedRuntime imported under another name',
    lines(
      "import { Cache, ManagedRuntime as MR } from 'effect';",
      'const rt = MR.make(layer);',
      `const cache = rt.runSync(${MAKE});`,
    ),
    lines(
      "import { Cache, ManagedRuntime as MR } from 'effect';",
      'const rt = MR.make(layer);',
      `const cache = ${MEMO};`,
    ),
  ),
  rewrite(
    'a namespace import of effect/ManagedRuntime',
    lines(
      "import { Cache } from 'effect';",
      "import * as MR from 'effect/ManagedRuntime';",
      'const rt = MR.make(layer);',
      `const cache = rt.runSync(${MAKE});`,
    ),
    lines(
      "import { Cache } from 'effect';",
      "import * as MR from 'effect/ManagedRuntime';",
      'const rt = MR.make(layer);',
      `const cache = ${MEMO};`,
    ),
  ),
];

const readAfter: InvalidCase[] = [
  {
    name: 'a read of the dropped runner result becomes a memo call',
    code: withHeader(
      lines(`const cache = rt.runSync(${MAKE});`, "const v = Cache.get(cache, 'a');"),
    ),
    errors: [report('autoMemo'), report('autoCacheGet')],
    output: withHeader(lines(`const cache = ${MEMO};`, "const v = cache('a');")),
  },
];

const notTheCache: InvalidCase[] = [
  fallback(
    'rt.runSyncExit',
    withHeader(`const exit = rt.runSyncExit(${MAKE});`),
    'fallbackCacheShape',
  ),
  fallback(
    'an awaited rt.runPromiseExit',
    inAsync(`const exit = await rt.runPromiseExit(${MAKE});`),
    'fallbackCacheShape',
  ),
  fallback(
    'rt.runPromise without await',
    withHeader(`const pending = rt.runPromise(${MAKE});`),
    'fallbackCacheShape',
  ),
  fallback('rt.runFork', withHeader(`const fiber = rt.runFork(${MAKE});`), 'fallbackCacheShape'),
  fallback('rt.runCallback', withHeader(`rt.runCallback(${MAKE});`), 'fallbackCacheShape'),
  fallback(
    'an awaited rt.runPromise with options',
    inAsync(`const cache = await rt.runPromise(${MAKE}, { signal });`),
    'fallbackCacheShape',
  ),
  fallback(
    'a destructured rt.runSync result',
    withHeader(`const { size } = rt.runSync(${MAKE});`),
    'fallbackCacheShape',
  ),
];

const unknownReceiver: InvalidCase[] = [
  fallback(
    'a runtime that is a parameter',
    lines(
      "import { Cache, ManagedRuntime } from 'effect';",
      `const build = (rt: ManagedRuntime.ManagedRuntime<never, never>) => rt.runSync(${MAKE});`,
    ),
    'fallbackCacheShape',
  ),
  fallback(
    'a declared runtime without an initialiser',
    lines(
      "import { Cache, ManagedRuntime } from 'effect';",
      'declare const rt: ManagedRuntime.ManagedRuntime<never, never>;',
      `const cache = rt.runSync(${MAKE});`,
    ),
    'fallbackCacheShape',
  ),
  fallback(
    'a runtime imported from another file',
    lines(
      "import { Cache } from 'effect';",
      "import { rt } from './runtime.ts';",
      `const cache = rt.runSync(${MAKE});`,
    ),
    'fallbackCacheShape',
  ),
  fallback(
    'a runtime held in a property',
    lines("import { Cache } from 'effect';", `const cache = app.runtime.runSync(${MAKE});`),
    'fallbackCacheShape',
  ),
  fallback(
    'a runtime returned by a call',
    lines("import { Cache } from 'effect';", `const cache = getRuntime().runSync(${MAKE});`),
    'fallbackCacheShape',
  ),
  fallback(
    'a variable whose initialiser is not ManagedRuntime.make',
    lines(
      "import { Cache } from 'effect';",
      'const rt = makeRuntime();',
      `const cache = rt.runSync(${MAKE});`,
    ),
    'fallbackCacheShape',
  ),
  fallback(
    'a runtime name the file declares twice',
    withHeader(
      lines('const rtOf = () => {', '  const rt = other();', `  return rt.runSync(${MAKE});`, '};'),
    ),
    'fallbackCacheShape',
  ),
];

const ownFallbacks: InvalidCase[] = [
  fallback(
    'an unreadable time to live inside rt.runSync',
    withHeader('const cache = rt.runSync(Cache.make({ lookup: fetchItem, timeToLive: ttlOf() }));'),
    'fallbackTtl',
  ),
  fallback(
    'a call lookup inside rt.runSync',
    withHeader('const cache = rt.runSync(Cache.make({ lookup: makeLookup(), capacity: 10 }));'),
    'fallbackCacheShape',
  ),
];

runRuleCases(
  'migrate-cache drops a ManagedRuntime run around a construction (T-1398)',
  migrateCacheRule,
  {
    valid: [],
    invalid: [
      ...dropped,
      ...spellings,
      ...readAfter,
      ...notTheCache,
      ...unknownReceiver,
      ...ownFallbacks,
    ],
  },
  { hosts: ['eslint', 'oxlint'] },
);

const SERVICES_HEADER =
  "import { Cache, Layer, ManagedRuntime } from 'effect';\nconst rt = ManagedRuntime.make(layer);\n";

const servicesValid: ValidCase[] = [];

const servicesInvalid: InvalidCase[] = [
  fallback(
    'an awaited rt.runPromise of Cache.make is left to migrate-cache',
    `${SERVICES_HEADER}const main = async () => { const cache = await rt.runPromise(${MAKE}); return cache; };`,
    'fallbackLayer',
  ),
  fallback(
    'rt.runPromise of Cache.makeWith that is not awaited is left to migrate-cache',
    `${SERVICES_HEADER}const pending = rt.runPromise(Cache.makeWith(fetchItem, { capacity: 10 }));`,
    'fallbackLayer',
  ),
  fallback(
    'Cache imported under another name',
    lines(
      "import { Cache as C, Layer, ManagedRuntime } from 'effect';",
      'const rt = ManagedRuntime.make(layer);',
      `const main = async () => { const cache = await rt.runPromise(C.make({ lookup: fetchItem, capacity: 10 })); return cache; };`,
    ),
    'fallbackLayer',
  ),
  {
    name: 'any other rt.runPromise operand is still wrapped',
    filename: 'src/sample.ts',
    code: `${SERVICES_HEADER}export const out = rt.runPromise(handler(ids));`,
    errors: [report('autoManagedRuntime')],
    output: lines(
      "import { Cache, Layer, ManagedRuntime } from 'effect';",
      'const rt = wire(layer, { retryFailedBuild: false });',
      "export const out = run(op('sample_L3')(async ({ use }) => use(provide(handler(ids), await use(rt.deps)))), {}).then(unwrap);",
    ),
  },
];

runRuleCases(
  'migrate-services leaves a runtime run around a construction to migrate-cache (T-1398)',
  migrateServicesRule,
  { valid: servicesValid, invalid: servicesInvalid },
  { hosts: ['eslint', 'oxlint'] },
);
