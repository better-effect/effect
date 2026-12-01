/*
# Feature: migrate-cache never hands a memo to the op runner `run` (packages/lint, src/rules/migrate-cache.ts, src/rules/migrate-cache/hoist.ts)

Task T-1386 (GAP, found by T-1381). `memo` returns the memoised function itself, not an op, and core `run` is the only
runner (`runOrThrow` was dropped, DL-26). A construction handed to `run` would give `run` a plain function, and dropping
`run` would hand the code a function where it reads a `Result`. No rewrite is known to be right, so the rule reports the
existing fallback (no fix, guide link `#cache-memo`).

```gherkin
Feature: migrate-cache does not rewrite a construction that core `run` receives

  Background:
    Given a file that imports `Cache`, `Duration`, `Effect` and `Exit` from 'effect'

  # valid
  Scenario: calls that are not the core runner keep the rewrite
    Given `Cache.make(...)` passed to `register(...)` or to `runAll(...)`, or the one argument of an awaited `use`
    When the rule runs with --fix
    Then it reports `autoMemo` (or `autoMemoHoist` in an op body) and writes `memo(...)` as before

  # invalid
  Scenario: a construction handed to `run` is a fallback
    Given `await run(Cache.make(...))` in an op body or in a plain async function, `run(Cache.make(...))` without
      `await`, `return run(Cache.make(...))`, or `run` with deps and a run context after the construction
    When the rule runs with --fix
    Then it reports `fallbackCacheShape` on the construction and changes nothing

  # invalid
  Scenario: every spelling of the core runner is recognised
    Given `run` imported from '@better-effect/core' under another local name, the alias `runOp` that the codemod
      writes when the file declares its own `run`, or the construction as a later argument of `run`
    When the rule runs with --fix
    Then it reports `fallbackCacheShape` on the construction and changes nothing

  # exceptional
  Scenario: a construction that cannot become memo keeps its own fallback inside `run`
    Given `await run(Cache.make(...))` whose time to live cannot be read, or whose lookup is a call, or whose result is
      destructured
    When the rule runs with --fix
    Then it reports only `fallbackTtl` on the value, or only `fallbackCacheShape`, once, and changes nothing
```

Unit tests are generated from this BDD description.
*/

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
