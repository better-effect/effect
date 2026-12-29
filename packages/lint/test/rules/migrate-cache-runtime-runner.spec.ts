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

const inAsync = (statement: string): string =>
  withHeader(`const main = async () => { ${statement} };`);

const rewrite = (name: string, code: string, output: string): InvalidCase => ({
  name,
  code,
  errors: [report('autoMemo')],
  output,
});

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

const MAKE_WITH = 'Cache.makeWith(fetchItem, { capacity: 10 })';

const onParameter = (name: string, run: string): InvalidCase =>
  fallback(
    name,
    withHeader(`export const other = async (rt: Client) => ${run};`),
    'fallbackCacheShape',
  );

const boundReceiver: InvalidCase[] = [
  onParameter(
    '[RTC-260] a runSync over Cache.make on a parameter that hides the runtime @DL-294',
    `rt.runSync(${MAKE})`,
  ),
  onParameter(
    '[RTC-261] a runSync over Cache.makeWith on a parameter that hides the runtime @DL-294',
    `rt.runSync(${MAKE_WITH})`,
  ),
  onParameter(
    '[RTC-262] a runSync over a mapped Cache.make on a parameter that hides the runtime @DL-294',
    `rt.runSync(Effect.map(${MAKE}, (cache) => cache))`,
  ),
  onParameter(
    '[RTC-263] a runSync over a mapped Cache.makeWith on a parameter that hides the runtime @DL-294',
    `rt.runSync(Effect.map(${MAKE_WITH}, (cache) => cache))`,
  ),
  onParameter(
    '[RTC-264] an awaited runPromise on a parameter that hides the runtime @DL-294',
    `await rt.runPromise(${MAKE})`,
  ),
  onParameter(
    '[RTC-265] a construction that is piped to a parameter that hides the runtime @DL-294',
    `${MAKE}.pipe(rt.runSync)`,
  ),
  fallback(
    '[RTC-266] a runtime that is assigned again @DL-294',
    lines(
      "import { Cache, ManagedRuntime } from 'effect';",
      'let rt = ManagedRuntime.make(layer);',
      'rt = other;',
      `const cache = rt.runSync(${MAKE});`,
    ),
    'fallbackCacheShape',
  ),
  rewrite(
    '[RTC-267] a runtime of a function that hides the runtime of the module @DL-294',
    withHeader(
      lines(
        'const inner = () => {',
        '  const rt = ManagedRuntime.make(other);',
        `  return rt.runSync(${MAKE});`,
        '};',
      ),
    ),
    withHeader(
      lines(
        'const inner = () => {',
        '  const rt = ManagedRuntime.make(other);',
        `  return ${MEMO};`,
        '};',
      ),
    ),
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
      ...boundReceiver,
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
      "const rt = wire(layer, { onBuildFailure: 'keep' });",
      "export const out = run(((effect) => op('sample_L3')(async ({ use }) => use(provide(effect, await use(rt)))))(handler(ids)), {}).then(unwrap);",
    ),
  },
  {
    name: '[RTC-268] the result of a runSync on a parameter is not a memo @DL-294',
    filename: 'src/sample.ts',
    code: lines(
      "import { Cache, Layer, ManagedRuntime } from 'effect';",
      'const rt = ManagedRuntime.make(layer);',
      'const app = ManagedRuntime.make(layer);',
      `export const seed = (rt: Client) => { const c = rt.runSync(${MAKE}); return app.runPromise(Cache.get(c, 'a')); };`,
    ),
    errors: [report('autoManagedRuntime'), report('autoManagedRuntime')],
    output: lines(
      "import { Cache, Layer, ManagedRuntime } from 'effect';",
      "const rt = wire(layer, { onBuildFailure: 'keep' });",
      "const app = wire(layer, { onBuildFailure: 'keep' });",
      `export const seed = (rt: Client) => { const c = rt.runSync(${MAKE}); return run(((effect) => op('sample_L4')(async ({ use }) => use(provide(effect, await use(app)))))(Cache.get(c, 'a')), {}).then(unwrap); };`,
    ),
  },
];

runRuleCases(
  'migrate-services leaves a runtime run around a construction to migrate-cache (T-1398)',
  migrateServicesRule,
  { valid: servicesValid, invalid: servicesInvalid },
  { hosts: ['eslint', 'oxlint'] },
);
