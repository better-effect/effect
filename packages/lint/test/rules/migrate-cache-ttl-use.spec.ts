/*
# Feature: migrate-cache ttl results and `use` wrappers (packages/lint, src/rules/migrate-cache.ts, src/rules/migrate-cache/*.ts)

Task T-1376 (GAP, found by the T-1253 differential check). `memo`'s `ttl` returns milliseconds, and a memoised
function is neither an op nor an object to destructure. The rule rewrites only the shapes whose meaning it knows and
reports the existing fallback (no fix, guide link `#cache-memo`) for the rest.

```gherkin
Feature: migrate-cache writes a correct memo or falls back

  Background:
    Given a file that imports `Cache`, `Duration`, `Effect` and `Exit` from 'effect'

  # valid
  Scenario: duration text a ttl callback returns is still converted, and compared text is kept
    Given a time-to-live callback that returns `'1 minute'` from a block body, or compares `exit.cause.error._tag` with
      a string, or holds a nested function that returns a string
    When the rule runs with --fix
    Then it reports `autoMemo` and the ttl returns milliseconds, with the compared and nested strings unchanged

  # valid
  Scenario: a `use` read through a static string key is the use wrapper
    Given `const cache = await ctx['use'](Cache.make(...))` in an op body, or in a plain async function
    When the rule runs with --fix
    Then it rewrites it like `ctx.use(...)`: hoisted with `autoMemoHoist` from the op body, else `memo(...)` in place

  # invalid
  Scenario: a ttl callback that returns text which is not a duration is a fallback
    Given a time-to-live callback that returns `'soon'`, from a concise body, a `return`, a `?:` branch, `??`, or
      as a template literal
    When the rule runs with --fix
    Then it reports `fallbackTtl` on the callback and changes nothing

  # invalid
  Scenario: a `use` read through a computed key from a variable is a fallback
    Given `ctx[use](Cache.make(...))`, awaited or not
    When the rule runs with --fix
    Then it reports `fallbackCacheShape` on the construction and the `ctx[use](...)` call stays as written

  # exceptional
  Scenario: a destructured cache is a fallback
    Given `const { cache } = await use(Cache.make(...))`, `const [c] = yield* Cache.make(...)` or
      `({ cache } = await use(Cache.make(...)))`
    When the rule runs with --fix
    Then it reports `fallbackCacheShape` on the construction and `use` / `yield*` stays as written
```

Unit tests are generated from this BDD description.
*/

import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateCacheRule } from '../../src/rules/migrate-cache.ts';

const HEADER = "import { Cache, Duration, Effect, Exit } from 'effect';\n";
const OP_IMPORT = "import { op } from '@better-effect/core';";
const withHeader = (code: string): string => `${HEADER}${code}`;
const lines = (...rows: string[]): string => rows.join('\n');

/** A construction whose time-to-live callback is `ttl`. */
const ttlCase = (ttl: string): string =>
  withHeader(`const c = Cache.make({ lookup: fetchItem, timeToLive: ${ttl} });`);

/** A fallback: one report and no fix. */
const fallback = (name: string, code: string, messageId: string): InvalidCase => ({
  name,
  code,
  errors: [report(messageId)],
  output: null,
});

const converted: InvalidCase[] = [
  {
    name: 'duration text returned from a block body is converted to milliseconds',
    code: ttlCase("(exit) => { if (Exit.isSuccess(exit)) return '1 minute'; return 0; }"),
    errors: [report('autoMemo')],
    output: withHeader(
      "const c = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, ttl: (result) => { if (result.kind === 'ok') return 60_000; return 0; } });",
    ),
  },
  {
    name: 'compared text is kept while the returned duration text is converted',
    code: ttlCase("(exit) => exit.cause.error._tag === 'NotFound' ? 0 : '5 seconds'"),
    errors: [report('autoMemo')],
    output: withHeader(
      "const c = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, ttl: (result) => result.error.name === 'NotFound' ? 0 : 5_000 });",
    ),
  },
  {
    name: 'text returned by a nested function is not the ttl result and is kept',
    code: ttlCase("(exit) => { const label = () => 'soon'; return Duration.seconds(5); }"),
    errors: [report('autoMemo')],
    output: withHeader(
      "const c = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, ttl: (result) => { const label = () => 'soon'; return 5_000; } });",
    ),
  },
  {
    name: "ctx['use'] in an op body is hoisted like ctx.use",
    code: withHeader(
      lines(
        OP_IMPORT,
        "const load = op('load')(async (ctx) => {",
        "  const cache = await ctx['use'](Cache.make({ lookup: fetchItem, capacity: 10 }));",
        "  return cache('a');",
        '});',
      ),
    ),
    errors: [report('autoMemoHoist')],
    output: withHeader(
      lines(
        OP_IMPORT,
        'const cache = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, capacity: 10 });',
        "const load = op('load')(async (ctx) => {",
        "  return cache('a');",
        '});',
      ),
    ),
  },
  {
    name: "ctx['use'] outside an op body becomes memo in place",
    code: withHeader(
      "const g = async (ctx) => { const cache = await ctx['use'](Cache.make({ lookup: fetchItem, capacity: 10 })); };",
    ),
    errors: [report('autoMemo')],
    output: withHeader(
      'const g = async (ctx) => { const cache = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, capacity: 10 }); };',
    ),
  },
];

const ttlFallbacks: InvalidCase[] = [
  fallback('text from a concise body', ttlCase("(exit) => 'soon'"), 'fallbackTtl'),
  fallback('text from a return', ttlCase("(exit) => { return 'soon'; }"), 'fallbackTtl'),
  fallback(
    'text from a conditional branch',
    ttlCase("(exit) => Exit.isSuccess(exit) ? '1 minute' : 'soon'"),
    'fallbackTtl',
  ),
  fallback('text after ??', ttlCase("(exit) => exit.value.ttl ?? 'soon'"), 'fallbackTtl'),
  fallback('a template literal', ttlCase('(exit) => `soon`'), 'fallbackTtl'),
  fallback('text cast with as', ttlCase("(exit) => 'soon' as string"), 'fallbackTtl'),
  fallback(
    'text returned from a nested block of a function expression',
    withHeader(
      "const c = Cache.makeWith(fetchItem, { timeToLive: function (exit) { if (Exit.isSuccess(exit)) { return 'later'; } return 0; } });",
    ),
    'fallbackTtl',
  ),
];

const useFallbacks: InvalidCase[] = [
  fallback(
    'awaited ctx[use] in an op body',
    withHeader(
      lines(
        OP_IMPORT,
        "const load = op('load')(async ({ use }) => {",
        '  const cache = await ctx[use](Cache.make({ lookup: fetchItem, capacity: 10 }));',
        '});',
      ),
    ),
    'fallbackCacheShape',
  ),
  fallback(
    'ctx[use] without await',
    withHeader(
      'const g = (ctx, use) => { const cache = ctx[use](Cache.make({ lookup: fetchItem, capacity: 10 })); };',
    ),
    'fallbackCacheShape',
  ),
];

const destructured: InvalidCase[] = [
  fallback(
    'an object pattern over await use in an op body',
    withHeader(
      lines(
        OP_IMPORT,
        "const load = op('load')(async ({ use }) => {",
        '  const { cache } = await use(Cache.make({ lookup: fetchItem, capacity: 10 }));',
        '});',
      ),
    ),
    'fallbackCacheShape',
  ),
  fallback(
    'an array pattern over yield*',
    withHeader(
      'const g = Effect.gen(function* () { const [c] = yield* Cache.make({ lookup: fetchItem, capacity: 10 }); });',
    ),
    'fallbackCacheShape',
  ),
  fallback(
    'a destructuring assignment over await use',
    withHeader(
      'const g = async ({ use }) => { let cache; ({ cache } = await use(Cache.make({ lookup: fetchItem, capacity: 10 }))); };',
    ),
    'fallbackCacheShape',
  ),
];

runRuleCases(
  'migrate-cache ttl result and use wrapper (T-1376)',
  migrateCacheRule,
  { valid: [], invalid: [...converted, ...ttlFallbacks, ...useFallbacks, ...destructured] },
  { hosts: ['eslint', 'oxlint'] },
);
