/*
# Feature: migrate-cache never hands a memo to `use` (packages/lint, src/rules/migrate-cache.ts, src/rules/migrate-cache/hoist.ts)

Task T-1381 (GAP, found by T-1376). `memo` returns the memoised function itself, not an op. The rule drops the
`await use(...)` around a construction only when the construction is the one argument of an awaited `use` call. Any
other `use` call around it would keep the call and pass it a plain function, so the rule reports the existing fallback
(no fix, guide link `#cache-memo`).

```gherkin
Feature: migrate-cache rewrites a construction inside `use` only when it can drop the `use` call

  Background:
    Given a file that imports `Cache`, `Duration`, `Effect` and `Exit` from 'effect'

  # valid
  Scenario: the single awaited `use` argument is still rewritten
    Given `const cache = await use(Cache.make(...))` in an op body, or `await ctx.use(Cache.make(...))` in a plain
      async function, or `Cache.make(...)` passed to a call that is not named `use`
    When the rule runs with --fix
    Then it reports `autoMemoHoist` (op body) or `autoMemo` and no `use(memo(` remains

  # invalid
  Scenario: a `use` call that is not awaited is a fallback
    Given `use(Cache.make(...))`, `ctx.use(Cache.make(...))`, `ctx['use'](Cache.make(...))` or
      `return use(Cache.make(...))` without `await`
    When the rule runs with --fix
    Then it reports `fallbackCacheShape` on the construction and changes nothing

  # invalid
  Scenario: a `use` call with more than one argument is a fallback
    Given `await use(Cache.make(...), 2)`, `await ctx.use(Cache.make(...), 2)` or `await use(other, Cache.make(...))`
    When the rule runs with --fix
    Then it reports `fallbackCacheShape` on the construction and changes nothing

  # exceptional
  Scenario: a construction that cannot become memo keeps its own fallback inside `use`
    Given `use(Cache.make(...))` without `await` whose time to live cannot be read, or whose lookup is a call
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

/** A fallback: one report and no fix. */
const fallback = (name: string, code: string, messageId: string): InvalidCase => ({
  name,
  code,
  errors: [report(messageId)],
  output: null,
});

const rewritten: InvalidCase[] = [
  {
    name: 'the one argument of an awaited use in an op body is hoisted',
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
  {
    name: 'the one argument of an awaited ctx.use in a plain async function becomes memo in place',
    code: withHeader(`const g = async (ctx) => { const cache = await ctx.use(${MAKE}); };`),
    errors: [report('autoMemo')],
    output: withHeader(`const g = async (ctx) => { const cache = ${MEMO}; };`),
  },
  {
    name: 'a construction passed to a call not named use becomes memo in place',
    code: withHeader(`register(${MAKE});`),
    errors: [report('autoMemo')],
    output: withHeader(`register(${MEMO});`),
  },
];

const notAwaited: InvalidCase[] = [
  fallback(
    'use without await in an op body',
    inOp(`const cache = use(${MAKE});`),
    'fallbackCacheShape',
  ),
  fallback(
    'ctx.use without await',
    withHeader(`const g = (ctx) => { const cache = ctx.use(${MAKE}); };`),
    'fallbackCacheShape',
  ),
  fallback(
    "ctx['use'] without await",
    withHeader(`const g = (ctx) => { const cache = ctx['use'](${MAKE}); };`),
    'fallbackCacheShape',
  ),
  fallback('a returned use without await', inOp(`return use(${MAKE});`), 'fallbackCacheShape'),
];

const extraArguments: InvalidCase[] = [
  fallback(
    'awaited use with a second argument',
    inOp(`const cache = await use(${MAKE}, 2);`),
    'fallbackCacheShape',
  ),
  fallback(
    'awaited ctx.use with a second argument',
    withHeader(`const g = async (ctx) => { const cache = await ctx.use(${MAKE}, 2); };`),
    'fallbackCacheShape',
  ),
  fallback(
    'the construction as the second argument of an awaited use',
    inOp(`const cache = await use(other, ${MAKE});`),
    'fallbackCacheShape',
  ),
];

const ownFallbacks: InvalidCase[] = [
  fallback(
    'an unreadable time to live inside use without await',
    inOp('const cache = use(Cache.make({ lookup: fetchItem, timeToLive: ttlOf() }));'),
    'fallbackTtl',
  ),
  fallback(
    'a call lookup inside use without await',
    inOp('const cache = use(Cache.make({ lookup: makeLookup(), capacity: 10 }));'),
    'fallbackCacheShape',
  ),
];

runRuleCases(
  'migrate-cache never hands a memo to use (T-1381)',
  migrateCacheRule,
  { valid: [], invalid: [...rewritten, ...notAwaited, ...extraArguments, ...ownFallbacks] },
  { hosts: ['eslint', 'oxlint'] },
);
