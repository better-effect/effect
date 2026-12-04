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

/** An op body whose only statement is `statement`. */
const inOp = (statement: string): string =>
  withHeader(
    lines(OP_IMPORT, "const load = op('load')(async ({ use }) => {", `  ${statement}`, '});'),
  );

/** A plain async function whose only statement is `statement`. */
const inAsync = (statement: string): string =>
  withHeader(`const main = async () => { ${statement} };`);

/** A fallback: one report and no fix. */
const fallback = (name: string, code: string, messageId: string): InvalidCase => ({
  name,
  code,
  errors: [report(messageId)],
  output: null,
});

const rewritten: InvalidCase[] = [
  {
    name: 'a construction passed to register becomes memo in place',
    code: withHeader(`register(${MAKE});`),
    errors: [report('autoMemo')],
    output: withHeader(`register(${MEMO});`),
  },
  {
    name: 'a construction passed to a call that only starts with run becomes memo in place',
    code: inAsync(`const cache = await runAll(${MAKE});`),
    errors: [report('autoMemo')],
    output: inAsync(`const cache = await runAll(${MEMO});`),
  },
  {
    name: 'the one argument of an awaited use in an op body is still hoisted',
    code: withHeader(
      lines(
        OP_IMPORT,
        "const load = op('load')(async ({ use }) => {",
        `  const cache = await use(${MAKE});`,
        "  return cache('a');",
        '});',
      ),
    ),
    errors: [report('autoMemoHoist')],
    output: withHeader(
      lines(
        OP_IMPORT,
        `const cache = ${MEMO};`,
        "const load = op('load')(async ({ use }) => {",
        "  return cache('a');",
        '});',
      ),
    ),
  },
];

const handedToRun: InvalidCase[] = [
  fallback(
    'awaited run in an op body',
    inOp(`const cache = await run(${MAKE});`),
    'fallbackCacheShape',
  ),
  fallback(
    'awaited run in a plain async function',
    inAsync(`const result = await run(${MAKE});`),
    'fallbackCacheShape',
  ),
  fallback('run without await', withHeader(`const pending = run(${MAKE});`), 'fallbackCacheShape'),
  fallback('a returned run', inOp(`return run(${MAKE});`), 'fallbackCacheShape'),
  fallback(
    'run with deps and a run context',
    inAsync(`const result = await run(${MAKE}, {}, { signal });`),
    'fallbackCacheShape',
  ),
];

const spellings: InvalidCase[] = [
  fallback(
    'run imported from core under another name',
    withHeader(
      lines(
        "import { run as start } from '@better-effect/core';",
        `const main = async () => { const result = await start(${MAKE}); };`,
      ),
    ),
    'fallbackCacheShape',
  ),
  fallback(
    'the runOp alias written when the file declares its own run',
    withHeader(
      lines(
        'function run() {}',
        `const main = async () => { const result = await runOp(${MAKE}); };`,
      ),
    ),
    'fallbackCacheShape',
  ),
  fallback(
    'the construction as the second argument of run',
    inAsync(`const result = await run(other, ${MAKE});`),
    'fallbackCacheShape',
  ),
];

const ownFallbacks: InvalidCase[] = [
  fallback(
    'an unreadable time to live inside run',
    inAsync('const result = await run(Cache.make({ lookup: fetchItem, timeToLive: ttlOf() }));'),
    'fallbackTtl',
  ),
  fallback(
    'a call lookup inside run',
    inAsync('const result = await run(Cache.make({ lookup: makeLookup(), capacity: 10 }));'),
    'fallbackCacheShape',
  ),
  fallback(
    'a destructured run result',
    inAsync(`const { value } = await run(${MAKE});`),
    'fallbackCacheShape',
  ),
];

runRuleCases(
  'migrate-cache never hands a memo to run (T-1386)',
  migrateCacheRule,
  { valid: [], invalid: [...rewritten, ...handedToRun, ...spellings, ...ownFallbacks] },
  { hosts: ['eslint', 'oxlint'] },
);
