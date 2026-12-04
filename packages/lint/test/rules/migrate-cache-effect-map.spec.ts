import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateCacheRule } from '../../src/rules/migrate-cache.ts';

const HEADER = "import { Cache, Effect, Layer } from 'effect';\n";
const OP_IMPORT = "import { op } from '@better-effect/core';";
const RUN_IMPORT = "import { run } from '@better-effect/core';";
const MAKE = 'Cache.make({ lookup: fetchItem, capacity: 10 })';
const MEMO =
  'memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, capacity: 10 })';
const withHeader = (code: string): string => `${HEADER}${code}`;
const lines = (...rows: string[]): string => rows.join('\n');

/** A plain async function whose only statement is `statement`. */
const inAsync = (statement: string): string =>
  withHeader(`const main = async () => { ${statement} };`);

/** An `Effect.gen` generator whose body is `statement`. */
const inGen = (statement: string): string =>
  withHeader(`const main = Effect.gen(function* () { ${statement} });`);

/** An op body whose statements are `rows`. */
const inOp = (...rows: string[]): string =>
  withHeader(lines(OP_IMPORT, "const load = op('load')(async ({ use }) => {", ...rows, '});'));

/** A rewrite: one report and the given output. */
const rewrite = (
  name: string,
  code: string,
  output: string,
  messageId = 'autoMemo',
): InvalidCase => ({
  name,
  code,
  errors: [report(messageId)],
  output,
});

/** A fallback: one report and no fix. */
const fallback = (name: string, code: string, messageId = 'fallbackCacheShape'): InvalidCase => ({
  name,
  code,
  errors: [report(messageId)],
  output: null,
});

const mapped: InvalidCase[] = [
  rewrite(
    'Effect.runSync over Effect.map with a named function',
    withHeader(`const get = Effect.runSync(Effect.map(${MAKE}, wrap));`),
    withHeader(`const get = wrap(${MEMO});`),
  ),
  rewrite(
    'Effect.runSync over Effect.map with an arrow',
    withHeader(`const svc = Effect.runSync(Effect.map(${MAKE}, (cache) => ({ cache })));`),
    withHeader(`const svc = ((cache) => ({ cache }))(${MEMO});`),
  ),
  rewrite(
    'an awaited Effect.runPromise over Effect.map',
    inAsync(`const get = await Effect.runPromise(Effect.map(${MAKE}, wrap));`),
    inAsync(`const get = wrap(${MEMO});`),
  ),
  rewrite(
    'yield* of Effect.map in a generator',
    inGen(`const get = yield* Effect.map(${MAKE}, wrap); return get;`),
    inGen(`const get = wrap(${MEMO}); return get;`),
  ),
  rewrite(
    'await use of Effect.map in an op body moves to module level',
    inOp(`  const get = await use(Effect.map(${MAKE}, wrap));`, '  return get;'),
    withHeader(
      lines(
        OP_IMPORT,
        `const get = wrap(${MEMO});`,
        "const load = op('load')(async ({ use }) => {",
        '  return get;',
        '});',
      ),
    ),
    'autoMemoHoist',
  ),
  rewrite(
    'a returned await use of Effect.map in an op body stays in place',
    inOp(`  return await use(Effect.map(${MAKE}, wrap));`),
    inOp(`  return wrap(${MEMO});`),
  ),
];

const flatMapped: InvalidCase[] = [
  rewrite(
    'yield* of Effect.flatMap in a generator',
    inGen(`const v = yield* Effect.flatMap(${MAKE}, readA); return v;`),
    inGen(`const v = yield* readA(${MEMO}); return v;`),
  ),
  rewrite(
    'await use of Effect.flatMap in an op body',
    inOp(`  const v = await use(Effect.flatMap(${MAKE}, (cache) => readA(cache)));`, '  return v;'),
    inOp(`  const v = await use(((cache) => readA(cache))(${MEMO}));`, '  return v;'),
  ),
  rewrite(
    'Effect.runPromise over Effect.flatMap',
    withHeader(`const v = Effect.runPromise(Effect.flatMap(${MAKE}, readA));`),
    withHeader(`const v = Effect.runPromise(readA(${MEMO}));`),
  ),
  rewrite(
    'an Effect runner with options over Effect.flatMap',
    inAsync(`const v = await Effect.runPromise(Effect.flatMap(${MAKE}, readA), { signal });`),
    inAsync(`const v = await Effect.runPromise(readA(${MEMO}), { signal });`),
  ),
  rewrite(
    'core run over Effect.flatMap',
    withHeader(lines(RUN_IMPORT, `const v = run(Effect.flatMap(${MAKE}, readA), {});`)),
    withHeader(lines(RUN_IMPORT, `const v = run(readA(${MEMO}), {});`)),
  ),
];

const spellings: InvalidCase[] = [
  rewrite(
    'Effect imported under another name',
    lines(
      "import { Cache, Effect as E } from 'effect';",
      `const get = E.runSync(E.map(${MAKE}, wrap));`,
    ),
    lines("import { Cache, Effect as E } from 'effect';", `const get = wrap(${MEMO});`),
  ),
  rewrite(
    'map imported from effect/Effect',
    lines(
      "import { Cache, Effect } from 'effect';",
      "import { map } from 'effect/Effect';",
      `const get = Effect.runSync(map(${MAKE}, wrap));`,
    ),
    lines(
      "import { Cache, Effect } from 'effect';",
      "import { map } from 'effect/Effect';",
      `const get = wrap(${MEMO});`,
    ),
  ),
];

const notReadOnce: InvalidCase[] = [
  fallback(
    'an Effect.map kept as an effect',
    withHeader(`const made = Effect.map(${MAKE}, wrap);`),
  ),
  fallback(
    'an Effect.map handed to Layer.effect',
    withHeader(`const live = Layer.effect(Svc, Effect.map(${MAKE}, wrap));`),
  ),
  fallback(
    'Effect.runSyncExit over Effect.map',
    withHeader(`const exit = Effect.runSyncExit(Effect.map(${MAKE}, wrap));`),
  ),
  fallback(
    'Effect.runPromise over Effect.map without await',
    withHeader(`const pending = Effect.runPromise(Effect.map(${MAKE}, wrap));`),
  ),
  fallback(
    'an Effect.flatMap kept for later',
    withHeader(`const program = Effect.flatMap(${MAKE}, readA);`),
  ),
];

const otherShapes: InvalidCase[] = [
  fallback('yield* of Effect.andThen', inGen(`return yield* Effect.andThen(${MAKE}, readA);`)),
  fallback('yield* of Effect.tap', inGen(`return yield* Effect.tap(${MAKE}, logIt);`)),
  fallback(
    'yield* of a pipe method with Effect.map',
    inGen(`return yield* ${MAKE}.pipe(Effect.map(wrap));`),
  ),
  fallback(
    'Effect.runSync over a pipe method with Effect.map',
    withHeader(`const get = Effect.runSync(${MAKE}.pipe(Effect.map(wrap)));`),
  ),
  fallback(
    'a pipe method with a runner and Effect.map',
    withHeader(`const get = ${MAKE}.pipe(Effect.runSync, Effect.map(wrap));`),
  ),
  fallback(
    'Effect.map with spread operands',
    withHeader(`const get = Effect.runSync(Effect.map(${MAKE}, ...fns));`),
  ),
];

const ownFallbacks: InvalidCase[] = [
  fallback(
    'an unreadable time to live inside Effect.map',
    withHeader(
      'const get = Effect.runSync(Effect.map(Cache.make({ lookup: fetchItem, timeToLive: ttlOf() }), wrap));',
    ),
    'fallbackTtl',
  ),
  fallback(
    'a call lookup inside Effect.map',
    withHeader(
      'const get = Effect.runSync(Effect.map(Cache.make({ lookup: makeLookup(), capacity: 10 }), wrap));',
    ),
  ),
];

const staysInOp: InvalidCase[] = [
  rewrite(
    'a mapped memo that reads a name of the op body stays in place',
    inOp(
      "  const prefix = 'p';",
      `  const get = await use(Effect.map(${MAKE}, (cache) => [prefix, cache]));`,
      '  return get;',
    ),
    inOp(
      "  const prefix = 'p';",
      `  const get = ((cache) => [prefix, cache])(${MEMO});`,
      '  return get;',
    ),
  ),
];

runRuleCases(
  'migrate-cache applies Effect.map / Effect.flatMap to the memo (T-1399)',
  migrateCacheRule,
  {
    valid: [],
    invalid: [
      ...mapped,
      ...flatMapped,
      ...spellings,
      ...notReadOnce,
      ...otherShapes,
      ...ownFallbacks,
      ...staysInOp,
    ],
  },
  { hosts: ['eslint', 'oxlint'] },
);
