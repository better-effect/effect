/*
# Feature: migrate-cache characterization (packages/lint, src/rules/migrate-cache.ts, src/rules/migrate-cache/*.ts)

Task T-1253 (REFACTOR, complexity <= 10 and max-depth 3). These scenarios pin what the rule does today for the
construction options, time-to-live callbacks, hoisting, member calls and memo reads that the main spec covers thinly,
so the refactor cannot change them. Expectations were recorded from the rule before the refactor; no behaviour is new.
Each case name is the scenario input.

```gherkin
Feature: migrate-cache keeps its reports and rewrites through the refactor

  Background:
    Given a file that imports `Cache`, `Duration`, `Effect` and `Exit` from 'effect'

  # valid
  Scenario: reads that are not memo reads stay silent
    Given `yield*` or `await use(...)` of a name that is neither a cache construction of the file nor listed in
      `memoExports`, or a listed name read through another shape (extra argument, member callee, plain await)
    When the rule runs with --fix
    Then it reports nothing

  # valid
  Scenario: convertible constructions become memo exactly as before
    Given `Cache.make` / `Cache.makeWith` with a function or reference lookup, capacity, `requireServicesAt`, a constant or
      numeric-constant time to live, or a time-to-live callback over `Exit.isSuccess`, `_tag`, `cause._tag`,
      `cause.error._tag`, `value` and duration constructors, on one line or several
    When the rule runs with --fix
    Then it reports `autoMemo` and writes the same `memo(...)` text as before

  # valid
  Scenario: a construction awaited in an op body is hoisted exactly as before
    Given `const name = await use(Cache.make(...))` as the only declarator of a block statement in an op body
    When the rule runs with --fix
    Then it reports `autoMemoHoist` when nothing the lookup reads is bound in the host or later, else `autoMemo` in place

  # invalid
  Scenario: unsupported constructions and members are fallbacks
    Given a lookup that is a call, destructures or takes two parameters, a computed, string, spread or unknown option,
      options that are not an object literal, a spread or missing argument, or a member other than get, invalidate and
      invalidateAll with their arities
    When the rule runs with --fix
    Then it reports `fallbackCacheShape` or `fallbackCacheMember` and changes nothing

  # exceptional
  Scenario: a time to live that cannot be read is a fallback on the value
    Given a non-constant identifier, a member, a call or a callback that reads the exit in an unsupported way
    When the rule runs with --fix
    Then it reports `fallbackTtl` on the value and changes nothing
```

Unit tests are generated from this BDD description.
*/

import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateCacheRule } from '../../src/rules/migrate-cache.ts';

const HEADER = "import { Cache, Duration, Effect, Exit } from 'effect';\n";
const withHeader = (code: string): string => `${HEADER}${code}`;
const lines = (...rows: string[]): string => rows.join('\n');

const valid: ValidCase[] = [
  {
    name: '[migrate-cache] const cache = other(); / const g = Effect.gen(function* () { const c = yield* cache; });',
    code: withHeader(
      lines(
        'const cache = other();',
        'const g = Effect.gen(function* () { const c = yield* cache; });',
      ),
    ),
  },
  {
    name: '[migrate-cache] const g = Effect.gen(function* () { const c = yield* makeItemCache; });',
    code: withHeader('const g = Effect.gen(function* () { const c = yield* makeItemCache; });'),
  },
  {
    name: '[migrate-cache] const g = async () => { const c = await use(makeItemCache); };',
    code: withHeader('const g = async () => { const c = await use(makeItemCache); };'),
  },
  {
    name: '[migrate-cache] const g = async () => { const c = await use(other); };',
    code: withHeader('const g = async () => { const c = await use(other); };'),
  },
  {
    name: '[migrate-cache] const g = async () => { const c = await use(makeItemCache, 1); };',
    code: withHeader('const g = async () => { const c = await use(makeItemCache, 1); };'),
  },
  {
    name: '[migrate-cache] const g = async () => { const c = await ctx.use(makeItemCache); };',
    code: withHeader('const g = async () => { const c = await ctx.use(makeItemCache); };'),
  },
  {
    name: '[migrate-cache] const g = async () => { const c = await run(makeItemCache); };',
    code: withHeader('const g = async () => { const c = await run(makeItemCache); };'),
  },
  {
    name: '[migrate-cache] const g = async () => { const c = await makeItemCache; };',
    code: withHeader('const g = async () => { const c = await makeItemCache; };'),
  },
  {
    name: '[migrate-cache] const g = async () => { const c = await use(makeItemCache.x); };',
    code: withHeader('const g = async () => { const c = await use(makeItemCache.x); };'),
  },
  {
    name: '[migrate-cache] const g = async () => { const c = await use(makeItemCache, 1); }; (listed in memoExports)',
    code: withHeader('const g = async () => { const c = await use(makeItemCache, 1); };'),
    options: [{ memoExports: ['makeItemCache'] }],
  },
  {
    name: '[migrate-cache] const g = async () => { const c = await ctx.use(makeItemCache); }; (listed in memoExports)',
    code: withHeader('const g = async () => { const c = await ctx.use(makeItemCache); };'),
    options: [{ memoExports: ['makeItemCache'] }],
  },
  {
    name: '[migrate-cache] const g = async () => { const c = await run(makeItemCache); }; (listed in memoExports)',
    code: withHeader('const g = async () => { const c = await run(makeItemCache); };'),
    options: [{ memoExports: ['makeItemCache'] }],
  },
  {
    name: '[migrate-cache] const g = async () => { const c = await makeItemCache; }; (listed in memoExports)',
    code: withHeader('const g = async () => { const c = await makeItemCache; };'),
    options: [{ memoExports: ['makeItemCache'] }],
  },
  {
    name: '[migrate-cache] const g = async () => { const c = await use(makeItemCache.x); }; (listed in memoExports)',
    code: withHeader('const g = async () => { const c = await use(makeItemCache.x); };'),
    options: [{ memoExports: ['makeItemCache'] }],
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[migrate-cache] const c = Cache.make({ lookup: (k: string) => fetchItem(k), capacity: 10, timeToLive: Duration.minutes(1) });',
    code: withHeader(
      'const c = Cache.make({ lookup: (k: string) => fetchItem(k), capacity: 10, timeToLive: Duration.minutes(1) });',
    ),
    errors: [report('autoMemo')],
    output: withHeader(
      'const c = memo((k: string) => fetchItem(k), { key: (k) => k, capacity: 10, ttl: 60_000 });',
    ),
  },
  {
    name: '[migrate-cache] const c = Cache.make({ lookup: fetchItem, capacity: 10 });',
    code: withHeader('const c = Cache.make({ lookup: fetchItem, capacity: 10 });'),
    errors: [report('autoMemo')],
    output: withHeader(
      'const c = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, capacity: 10 });',
    ),
  },
  {
    name: '[migrate-cache] const c = Cache.make({ lookup: api.fetchItem, capacity: 10 });',
    code: withHeader('const c = Cache.make({ lookup: api.fetchItem, capacity: 10 });'),
    errors: [report('autoMemo')],
    output: withHeader(
      'const c = memo((k: Parameters<typeof api.fetchItem>[0]) => api.fetchItem(k), { key: (k) => k, capacity: 10 });',
    ),
  },
  {
    name: '[migrate-cache] const c = Cache.make({ lookup: makeLookup(), capacity: 10 });',
    code: withHeader('const c = Cache.make({ lookup: makeLookup(), capacity: 10 });'),
    errors: [report('fallbackCacheShape')],
    output: null,
  },
  {
    name: '[migrate-cache] const c = Cache.make({ lookup: () => fetchAll(), capacity: 1 });',
    code: withHeader('const c = Cache.make({ lookup: () => fetchAll(), capacity: 1 });'),
    errors: [report('autoMemo')],
    output: withHeader('const c = memo(() => fetchAll(), { capacity: 1 });'),
  },
  {
    name: '[migrate-cache] const c = Cache.make({ lookup: ({ id }) => fetchItem(id), capacity: 1 });',
    code: withHeader('const c = Cache.make({ lookup: ({ id }) => fetchItem(id), capacity: 1 });'),
    errors: [report('fallbackCacheShape')],
    output: null,
  },
  {
    name: '[migrate-cache] const c = Cache.make({ lookup: (a, b) => fetchItem(a), capacity: 1 });',
    code: withHeader('const c = Cache.make({ lookup: (a, b) => fetchItem(a), capacity: 1 });'),
    errors: [report('fallbackCacheShape')],
    output: null,
  },
  {
    name: '[migrate-cache] const c = Cache.make({ lookup: function (k) { return fetchItem(k); }, capacity: 1 });',
    code: withHeader(
      'const c = Cache.make({ lookup: function (k) { return fetchItem(k); }, capacity: 1 });',
    ),
    errors: [report('autoMemo')],
    output: withHeader(
      'const c = memo(function (k) { return fetchItem(k); }, { key: (k) => k, capacity: 1 });',
    ),
  },
  {
    name: '[migrate-cache] const c = Cache.make({ capacity: 10 });',
    code: withHeader('const c = Cache.make({ capacity: 10 });'),
    errors: [report('fallbackCacheShape')],
    output: null,
  },
  {
    name: "[migrate-cache] const c = Cache.make({ lookup: fetchItem, capacity: 10, requireServicesAt: 'lookup' });",
    code: withHeader(
      "const c = Cache.make({ lookup: fetchItem, capacity: 10, requireServicesAt: 'lookup' });",
    ),
    errors: [report('autoMemo')],
    output: withHeader(
      'const c = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, capacity: 10 });',
    ),
  },
  {
    name: "[migrate-cache] const c = Cache.make({ lookup: fetchItem, ['capacity']: 10 });",
    code: withHeader("const c = Cache.make({ lookup: fetchItem, ['capacity']: 10 });"),
    errors: [report('fallbackCacheShape')],
    output: null,
  },
  {
    name: '[migrate-cache] const c = Cache.make({ lookup: fetchItem, ...rest });',
    code: withHeader('const c = Cache.make({ lookup: fetchItem, ...rest });'),
    errors: [report('fallbackCacheShape')],
    output: null,
  },
  {
    name: '[migrate-cache] const c = Cache.make({ lookup: fetchItem, size: 3 });',
    code: withHeader('const c = Cache.make({ lookup: fetchItem, size: 3 });'),
    errors: [report('fallbackCacheShape')],
    output: null,
  },
  {
    name: '[migrate-cache] const c = Cache.make({ lookup: fetchItem, capacity });',
    code: withHeader('const c = Cache.make({ lookup: fetchItem, capacity });'),
    errors: [report('autoMemo')],
    output: withHeader(
      'const c = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, capacity });',
    ),
  },
  {
    name: "[migrate-cache] const c = Cache.make({ lookup: fetchItem, 'capacity': 10 });",
    code: withHeader("const c = Cache.make({ lookup: fetchItem, 'capacity': 10 });"),
    errors: [report('fallbackCacheShape')],
    output: null,
  },
  {
    name: '[migrate-cache] const c = Cache.make(options);',
    code: withHeader('const c = Cache.make(options);'),
    errors: [report('fallbackCacheShape')],
    output: null,
  },
  {
    name: '[migrate-cache] const c = Cache.make(...opts);',
    code: withHeader('const c = Cache.make(...opts);'),
    errors: [report('fallbackCacheShape')],
    output: null,
  },
  {
    name: '[migrate-cache] const c = Cache.make({ lookup: fetchItem }, extra);',
    code: withHeader('const c = Cache.make({ lookup: fetchItem }, extra);'),
    errors: [report('fallbackCacheShape')],
    output: null,
  },
  {
    name: '[migrate-cache] const c = Cache.make();',
    code: withHeader('const c = Cache.make();'),
    errors: [report('fallbackCacheShape')],
    output: null,
  },
  {
    name: "[migrate-cache] const c = Cache.make({ lookup: fetchItem, timeToLive: '5 minutes' });",
    code: withHeader("const c = Cache.make({ lookup: fetchItem, timeToLive: '5 minutes' });"),
    errors: [report('autoMemo')],
    output: withHeader(
      'const c = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, ttl: 300_000 });',
    ),
  },
  {
    name: '[migrate-cache] const c = Cache.make({ lookup: fetchItem, timeToLive: 5000 });',
    code: withHeader('const c = Cache.make({ lookup: fetchItem, timeToLive: 5000 });'),
    errors: [report('autoMemo')],
    output: withHeader(
      'const c = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, ttl: 5000 });',
    ),
  },
  {
    name: '[migrate-cache] const c = Cache.make({ lookup: fetchItem, timeToLive: TTL });',
    code: withHeader('const c = Cache.make({ lookup: fetchItem, timeToLive: TTL });'),
    errors: [report('fallbackTtl')],
    output: null,
  },
  {
    name: '[migrate-cache] const TTL = 60 * 1000; / const c = Cache.make({ lookup: fetchItem, timeToLive: TTL });',
    code: withHeader(
      lines(
        'const TTL = 60 * 1000;',
        'const c = Cache.make({ lookup: fetchItem, timeToLive: TTL });',
      ),
    ),
    errors: [report('autoMemo')],
    output: withHeader(
      lines(
        'const TTL = 60 * 1000;',
        'const c = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, ttl: TTL });',
      ),
    ),
  },
  {
    name: '[migrate-cache] const TTL = -5; / const c = Cache.make({ lookup: fetchItem, timeToLive: TTL });',
    code: withHeader(
      lines('const TTL = -5;', 'const c = Cache.make({ lookup: fetchItem, timeToLive: TTL });'),
    ),
    errors: [report('autoMemo')],
    output: withHeader(
      lines(
        'const TTL = -5;',
        'const c = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, ttl: TTL });',
      ),
    ),
  },
  {
    name: '[migrate-cache] let TTL = 5; / const c = Cache.make({ lookup: fetchItem, timeToLive: TTL });',
    code: withHeader(
      lines('let TTL = 5;', 'const c = Cache.make({ lookup: fetchItem, timeToLive: TTL });'),
    ),
    errors: [report('autoMemo')],
    output: withHeader(
      lines(
        'let TTL = 5;',
        'const c = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, ttl: TTL });',
      ),
    ),
  },
  {
    name: '[migrate-cache] const TTL = compute(); / const c = Cache.make({ lookup: fetchItem, timeToLive: TTL });',
    code: withHeader(
      lines(
        'const TTL = compute();',
        'const c = Cache.make({ lookup: fetchItem, timeToLive: TTL });',
      ),
    ),
    errors: [report('fallbackTtl')],
    output: null,
  },
  {
    name: '[migrate-cache] function f(TTL) { return Cache.make({ lookup: fetchItem, timeToLive: TTL }); }',
    code: withHeader(
      'function f(TTL) { return Cache.make({ lookup: fetchItem, timeToLive: TTL }); }',
    ),
    errors: [report('fallbackTtl')],
    output: null,
  },
  {
    name: '[migrate-cache] const c = Cache.make({ lookup: fetchItem, timeToLive: config.ttl });',
    code: withHeader('const c = Cache.make({ lookup: fetchItem, timeToLive: config.ttl });'),
    errors: [report('fallbackTtl')],
    output: null,
  },
  {
    name: '[migrate-cache] const c = Cache.make({ lookup: fetchItem, timeToLive: (exit) => Exit.isSuccess(exit) ? Duration.minutes(1) : Duration.zero });',
    code: withHeader(
      'const c = Cache.make({ lookup: fetchItem, timeToLive: (exit) => Exit.isSuccess(exit) ? Duration.minutes(1) : Duration.zero });',
    ),
    errors: [report('autoMemo')],
    output: withHeader(
      "const c = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, ttl: (result) => result.kind === 'ok' ? 60_000 : 0 });",
    ),
  },
  {
    name: '[migrate-cache] const c = Cache.make({ lookup: fetchItem, timeToLive: (exit) => !Exit.isSuccess(exit) ? 0 : Duration.seconds(5) });',
    code: withHeader(
      'const c = Cache.make({ lookup: fetchItem, timeToLive: (exit) => !Exit.isSuccess(exit) ? 0 : Duration.seconds(5) });',
    ),
    errors: [report('autoMemo')],
    output: withHeader(
      "const c = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, ttl: (result) => result.kind !== 'ok' ? 0 : 5_000 });",
    ),
  },
  {
    name: "[migrate-cache] const c = Cache.make({ lookup: fetchItem, timeToLive: (exit) => exit._tag === 'Success' ? '1 minute' : '5 seconds' });",
    code: withHeader(
      "const c = Cache.make({ lookup: fetchItem, timeToLive: (exit) => exit._tag === 'Success' ? '1 minute' : '5 seconds' });",
    ),
    errors: [report('autoMemo')],
    output: withHeader(
      "const c = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, ttl: (result) => result.kind === 'ok' ? 60_000 : 5_000 });",
    ),
  },
  {
    name: "[migrate-cache] const c = Cache.make({ lookup: fetchItem, timeToLive: (exit) => 'Failure' !== exit._tag ? 1000 : 0 });",
    code: withHeader(
      "const c = Cache.make({ lookup: fetchItem, timeToLive: (exit) => 'Failure' !== exit._tag ? 1000 : 0 });",
    ),
    errors: [report('autoMemo')],
    output: withHeader(
      "const c = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, ttl: (result) => result.kind === 'ok' ? 1000 : 0 });",
    ),
  },
  {
    name: "[migrate-cache] const c = Cache.make({ lookup: fetchItem, timeToLive: (exit) => exit._tag == 'Other' ? 1000 : 0 });",
    code: withHeader(
      "const c = Cache.make({ lookup: fetchItem, timeToLive: (exit) => exit._tag == 'Other' ? 1000 : 0 });",
    ),
    errors: [report('fallbackTtl')],
    output: null,
  },
  {
    name: "[migrate-cache] const c = Cache.make({ lookup: fetchItem, timeToLive: (exit) => exit.cause._tag === 'Fail' ? 0 : 1000 });",
    code: withHeader(
      "const c = Cache.make({ lookup: fetchItem, timeToLive: (exit) => exit.cause._tag === 'Fail' ? 0 : 1000 });",
    ),
    errors: [report('autoMemo')],
    output: withHeader(
      "const c = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, ttl: (result) => result.kind === 'failure' ? 0 : 1000 });",
    ),
  },
  {
    name: "[migrate-cache] const c = Cache.make({ lookup: fetchItem, timeToLive: (exit) => exit.cause._tag !== 'Die' ? 0 : 1000 });",
    code: withHeader(
      "const c = Cache.make({ lookup: fetchItem, timeToLive: (exit) => exit.cause._tag !== 'Die' ? 0 : 1000 });",
    ),
    errors: [report('fallbackTtl')],
    output: null,
  },
  {
    name: "[migrate-cache] const c = Cache.make({ lookup: fetchItem, timeToLive: (exit) => exit.cause.error._tag === 'NotFound' ? 0 : 1000 });",
    code: withHeader(
      "const c = Cache.make({ lookup: fetchItem, timeToLive: (exit) => exit.cause.error._tag === 'NotFound' ? 0 : 1000 });",
    ),
    errors: [report('autoMemo')],
    output: withHeader(
      "const c = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, ttl: (result) => result.error.name === 'NotFound' ? 0 : 1000 });",
    ),
  },
  {
    name: '[migrate-cache] const c = Cache.make({ lookup: fetchItem, timeToLive: (exit) => exit.value.ttl });',
    code: withHeader(
      'const c = Cache.make({ lookup: fetchItem, timeToLive: (exit) => exit.value.ttl });',
    ),
    errors: [report('autoMemo')],
    output: withHeader(
      'const c = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, ttl: (result) => result.value.ttl });',
    ),
  },
  {
    name: '[migrate-cache] const c = Cache.make({ lookup: fetchItem, timeToLive: (exit) => exit.other });',
    code: withHeader(
      'const c = Cache.make({ lookup: fetchItem, timeToLive: (exit) => exit.other });',
    ),
    errors: [report('fallbackTtl')],
    output: null,
  },
  {
    name: "[migrate-cache] const c = Cache.make({ lookup: fetchItem, timeToLive: (exit) => exit['value'] });",
    code: withHeader(
      "const c = Cache.make({ lookup: fetchItem, timeToLive: (exit) => exit['value'] });",
    ),
    errors: [report('fallbackTtl')],
    output: null,
  },
  {
    name: '[migrate-cache] const c = Cache.make({ lookup: fetchItem, timeToLive: (exit) => use(exit) });',
    code: withHeader(
      'const c = Cache.make({ lookup: fetchItem, timeToLive: (exit) => use(exit) });',
    ),
    errors: [report('fallbackTtl')],
    output: null,
  },
  {
    name: '[migrate-cache] const c = Cache.make({ lookup: fetchItem, timeToLive: (exit) => Exit.isFailure(exit) ? 0 : 1 });',
    code: withHeader(
      'const c = Cache.make({ lookup: fetchItem, timeToLive: (exit) => Exit.isFailure(exit) ? 0 : 1 });',
    ),
    errors: [report('fallbackTtl')],
    output: null,
  },
  {
    name: '[migrate-cache] const c = Cache.make({ lookup: fetchItem, timeToLive: (exit) => Exit.isSuccess(other) ? 0 : 1 });',
    code: withHeader(
      'const c = Cache.make({ lookup: fetchItem, timeToLive: (exit) => Exit.isSuccess(other) ? 0 : 1 });',
    ),
    errors: [report('fallbackTtl')],
    output: null,
  },
  {
    name: '[migrate-cache] const c = Cache.make({ lookup: fetchItem, timeToLive: (exit) => Exit.isSuccess(exit, 1) ? 0 : 1 });',
    code: withHeader(
      'const c = Cache.make({ lookup: fetchItem, timeToLive: (exit) => Exit.isSuccess(exit, 1) ? 0 : 1 });',
    ),
    errors: [report('fallbackTtl')],
    output: null,
  },
  {
    name: '[migrate-cache] const c = Cache.make({ lookup: fetchItem, timeToLive: (exit) => Duration.decode(x) });',
    code: withHeader(
      'const c = Cache.make({ lookup: fetchItem, timeToLive: (exit) => Duration.decode(x) });',
    ),
    errors: [report('fallbackTtl')],
    output: null,
  },
  {
    name: '[migrate-cache] const c = Cache.make({ lookup: fetchItem, timeToLive: () => Duration.minutes(2) });',
    code: withHeader(
      'const c = Cache.make({ lookup: fetchItem, timeToLive: () => Duration.minutes(2) });',
    ),
    errors: [report('autoMemo')],
    output: withHeader(
      'const c = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, ttl: () => 120_000 });',
    ),
  },
  {
    name: '[migrate-cache] const c = Cache.make({ lookup: fetchItem, timeToLive: ({ value }) => 1 });',
    code: withHeader('const c = Cache.make({ lookup: fetchItem, timeToLive: ({ value }) => 1 });'),
    errors: [report('fallbackTtl')],
    output: null,
  },
  {
    name: '[migrate-cache] const c = Cache.make({ lookup: fetchItem, timeToLive: (a, b) => 1 });',
    code: withHeader('const c = Cache.make({ lookup: fetchItem, timeToLive: (a, b) => 1 });'),
    errors: [report('fallbackTtl')],
    output: null,
  },
  {
    name: '[migrate-cache] const c = Cache.make({ lookup: fetchItem, timeToLive: function (exit) { return Exit.isSuccess(exit) ? 1 : 2; } });',
    code: withHeader(
      'const c = Cache.make({ lookup: fetchItem, timeToLive: function (exit) { return Exit.isSuccess(exit) ? 1 : 2; } });',
    ),
    errors: [report('autoMemo')],
    output: withHeader(
      "const c = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, ttl: function (result) { return result.kind === 'ok' ? 1 : 2; } });",
    ),
  },
  {
    name: "[migrate-cache] const c = Cache.make({ lookup: fetchItem, timeToLive: (exit) => { if (exit._tag === 'Success') return Duration.hours(1); return 0; } });",
    code: withHeader(
      "const c = Cache.make({ lookup: fetchItem, timeToLive: (exit) => { if (exit._tag === 'Success') return Duration.hours(1); return 0; } });",
    ),
    errors: [report('autoMemo')],
    output: withHeader(
      "const c = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, ttl: (result) => { if (result.kind === 'ok') return 3_600_000; return 0; } });",
    ),
  },
  {
    name: '[migrate-cache] const c = Cache.make({ lookup: fetchItem, timeToLive: Duration.decode(x) });',
    code: withHeader(
      'const c = Cache.make({ lookup: fetchItem, timeToLive: Duration.decode(x) });',
    ),
    errors: [report('fallbackTtl')],
    output: null,
  },
  {
    name: '[migrate-cache] const c = Cache.makeWith(fetchItem, { capacity: 10, timeToLive: (exit) => Exit.isSuccess(exit) ? Duration.minutes(1) : 0 });',
    code: withHeader(
      'const c = Cache.makeWith(fetchItem, { capacity: 10, timeToLive: (exit) => Exit.isSuccess(exit) ? Duration.minutes(1) : 0 });',
    ),
    errors: [report('autoMemo')],
    output: withHeader(
      "const c = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, capacity: 10, ttl: (result) => result.kind === 'ok' ? 60_000 : 0 });",
    ),
  },
  {
    name: '[migrate-cache] const c = Cache.makeWith((k) => fetchItem(k), { capacity: 10 });',
    code: withHeader('const c = Cache.makeWith((k) => fetchItem(k), { capacity: 10 });'),
    errors: [report('autoMemo')],
    output: withHeader('const c = memo((k) => fetchItem(k), { key: (k) => k, capacity: 10 });'),
  },
  {
    name: '[migrate-cache] const c = Cache.makeWith(fetchItem, { lookup: other, capacity: 10 });',
    code: withHeader('const c = Cache.makeWith(fetchItem, { lookup: other, capacity: 10 });'),
    errors: [report('fallbackCacheShape')],
    output: null,
  },
  {
    name: '[migrate-cache] const c = Cache.makeWith(fetchItem);',
    code: withHeader('const c = Cache.makeWith(fetchItem);'),
    errors: [report('fallbackCacheShape')],
    output: null,
  },
  {
    name: '[migrate-cache] const c = Cache.makeWith(fetchItem, opts);',
    code: withHeader('const c = Cache.makeWith(fetchItem, opts);'),
    errors: [report('fallbackCacheShape')],
    output: null,
  },
  {
    name: '[migrate-cache] const c = Cache.makeWith(...args);',
    code: withHeader('const c = Cache.makeWith(...args);'),
    errors: [report('fallbackCacheShape')],
    output: null,
  },
  {
    name: '[migrate-cache] const c = Cache.make({ /   lookup: (k: string) => fetchItem(k), /   capacity: 10, /   timeToLive: Duration.minutes(1), / });',
    code: withHeader(
      lines(
        'const c = Cache.make({',
        '  lookup: (k: string) => fetchItem(k),',
        '  capacity: 10,',
        '  timeToLive: Duration.minutes(1),',
        '});',
      ),
    ),
    errors: [report('autoMemo')],
    output: withHeader(
      lines(
        'const c = memo((k: string) => fetchItem(k), {',
        '  key: (k) => k,',
        '  capacity: 10,',
        '  ttl: 60_000,',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-cache] function f() { /   const c = Cache.make({ /     lookup: fetchItem, /     capacity: 10, /   }); / }',
    code: withHeader(
      lines(
        'function f() {',
        '  const c = Cache.make({',
        '    lookup: fetchItem,',
        '    capacity: 10,',
        '  });',
        '}',
      ),
    ),
    errors: [report('autoMemo')],
    output: withHeader(
      lines(
        'function f() {',
        '  const c = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), {',
        '    key: (k) => k,',
        '    capacity: 10,',
        '  });',
        '}',
      ),
    ),
  },
  {
    name: "[migrate-cache] const program = Effect.gen(function* () { /   const cache = yield* Cache.make({ lookup: fetchItem, capacity: 10 }); /   return yield* Cache.get(cache, 'a'); / });",
    code: withHeader(
      lines(
        'const program = Effect.gen(function* () {',
        '  const cache = yield* Cache.make({ lookup: fetchItem, capacity: 10 });',
        "  return yield* Cache.get(cache, 'a');",
        '});',
      ),
    ),
    errors: [report('autoMemo'), report('autoCacheGet')],
    output: withHeader(
      lines(
        'const program = Effect.gen(function* () {',
        '  const cache = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, capacity: 10 });',
        "  return yield* cache('a');",
        '});',
      ),
    ),
  },
  {
    name: "[migrate-cache] import { op } from '@better-effect/core'; / const load = op('load')(async ({ use }) => { /   const cache = await use(Cache.make({ lookup: fetchItem, capacity: 10 })); /   return cache('a'); / });",
    code: withHeader(
      lines(
        "import { op } from '@better-effect/core';",
        "const load = op('load')(async ({ use }) => {",
        '  const cache = await use(Cache.make({ lookup: fetchItem, capacity: 10 }));',
        "  return cache('a');",
        '});',
      ),
    ),
    errors: [report('autoMemoHoist')],
    output: withHeader(
      lines(
        "import { op } from '@better-effect/core';",
        'const cache = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, capacity: 10 });',
        "const load = op('load')(async ({ use }) => {",
        "  return cache('a');",
        '});',
      ),
    ),
  },
  {
    name: "[migrate-cache] import { op } from '@better-effect/core'; / export const load = op('load')(async ({ use }) => { /   // the cache /   const cache = await use(Cache.make({ /     lookup: fetchItem, /     capacity: 10, /   })); /   return cache('a'); / });",
    code: withHeader(
      lines(
        "import { op } from '@better-effect/core';",
        "export const load = op('load')(async ({ use }) => {",
        '  // the cache',
        '  const cache = await use(Cache.make({',
        '    lookup: fetchItem,',
        '    capacity: 10,',
        '  }));',
        "  return cache('a');",
        '});',
      ),
    ),
    errors: [report('autoMemoHoist')],
    output: withHeader(
      lines(
        "import { op } from '@better-effect/core';",
        'const cache = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), {',
        '  key: (k) => k,',
        '  capacity: 10,',
        '});',
        "export const load = op('load')(async ({ use }) => {",
        '  // the cache',
        "  return cache('a');",
        '});',
      ),
    ),
  },
  {
    name: "[migrate-cache] import { op } from '@better-effect/core'; / const load = op('load')(async (ctx) => { /   const cache = await ctx.use(Cache.make({ lookup: fetchItem, capacity: 10 })); /   return cache('a'); / });",
    code: withHeader(
      lines(
        "import { op } from '@better-effect/core';",
        "const load = op('load')(async (ctx) => {",
        '  const cache = await ctx.use(Cache.make({ lookup: fetchItem, capacity: 10 }));',
        "  return cache('a');",
        '});',
      ),
    ),
    errors: [report('autoMemoHoist')],
    output: withHeader(
      lines(
        "import { op } from '@better-effect/core';",
        'const cache = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, capacity: 10 });',
        "const load = op('load')(async (ctx) => {",
        "  return cache('a');",
        '});',
      ),
    ),
  },
  {
    name: "[migrate-cache] import { op } from '@better-effect/core'; / const load = op('load')(async ({ use }) => { /   const cache = await run(Cache.make({ lookup: fetchItem, capacity: 10 })); / });",
    code: withHeader(
      lines(
        "import { op } from '@better-effect/core';",
        "const load = op('load')(async ({ use }) => {",
        '  const cache = await run(Cache.make({ lookup: fetchItem, capacity: 10 }));',
        '});',
      ),
    ),
    errors: [report('fallbackCacheShape')],
    output: null,
  },
  {
    name: "[migrate-cache] import { op } from '@better-effect/core'; / const load = op('load')(async ({ use }) => { /   const cache = use(Cache.make({ lookup: fetchItem, capacity: 10 })); / });",
    code: withHeader(
      lines(
        "import { op } from '@better-effect/core';",
        "const load = op('load')(async ({ use }) => {",
        '  const cache = use(Cache.make({ lookup: fetchItem, capacity: 10 }));',
        '});',
      ),
    ),
    errors: [report('fallbackCacheShape')],
    output: null,
  },
  {
    name: "[migrate-cache] import { op } from '@better-effect/core'; / const load = op('load')(async ({ use }) => { /   const cache = await use(Cache.make({ lookup: fetchItem, capacity: 10 }), 2); / });",
    code: withHeader(
      lines(
        "import { op } from '@better-effect/core';",
        "const load = op('load')(async ({ use }) => {",
        '  const cache = await use(Cache.make({ lookup: fetchItem, capacity: 10 }), 2);',
        '});',
      ),
    ),
    errors: [report('fallbackCacheShape')],
    output: null,
  },
  {
    name: "[migrate-cache] import { op } from '@better-effect/core'; / const load = op('load')(async ({ use }) => { /   let cache = await use(Cache.make({ lookup: fetchItem, capacity: 10 })); / });",
    code: withHeader(
      lines(
        "import { op } from '@better-effect/core';",
        "const load = op('load')(async ({ use }) => {",
        '  let cache = await use(Cache.make({ lookup: fetchItem, capacity: 10 }));',
        '});',
      ),
    ),
    errors: [report('autoMemo')],
    output: withHeader(
      lines(
        "import { op } from '@better-effect/core';",
        "const load = op('load')(async ({ use }) => {",
        '  let cache = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, capacity: 10 });',
        '});',
      ),
    ),
  },
  {
    name: "[migrate-cache] import { op } from '@better-effect/core'; / const load = op('load')(async ({ use }) => { /   const a = 1, cache = await use(Cache.make({ lookup: fetchItem, capacity: 10 })); / });",
    code: withHeader(
      lines(
        "import { op } from '@better-effect/core';",
        "const load = op('load')(async ({ use }) => {",
        '  const a = 1, cache = await use(Cache.make({ lookup: fetchItem, capacity: 10 }));',
        '});',
      ),
    ),
    errors: [report('autoMemo')],
    output: withHeader(
      lines(
        "import { op } from '@better-effect/core';",
        "const load = op('load')(async ({ use }) => {",
        '  const a = 1, cache = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, capacity: 10 });',
        '});',
      ),
    ),
  },
  {
    name: "[migrate-cache] import { op } from '@better-effect/core'; / const load = op('load')(async ({ use }) => { /   await use(Cache.make({ lookup: fetchItem, capacity: 10 })); / });",
    code: withHeader(
      lines(
        "import { op } from '@better-effect/core';",
        "const load = op('load')(async ({ use }) => {",
        '  await use(Cache.make({ lookup: fetchItem, capacity: 10 }));',
        '});',
      ),
    ),
    errors: [report('autoMemo')],
    output: withHeader(
      lines(
        "import { op } from '@better-effect/core';",
        "const load = op('load')(async ({ use }) => {",
        '  memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, capacity: 10 });',
        '});',
      ),
    ),
  },
  {
    name: "[migrate-cache] import { op } from '@better-effect/core'; / const load = op('load')(async ({ use }) => { /   if (x) { /     const cache = await use(Cache.make({ lookup: fetchItem, capacity: 10 })); /   } / });",
    code: withHeader(
      lines(
        "import { op } from '@better-effect/core';",
        "const load = op('load')(async ({ use }) => {",
        '  if (x) {',
        '    const cache = await use(Cache.make({ lookup: fetchItem, capacity: 10 }));',
        '  }',
        '});',
      ),
    ),
    errors: [report('autoMemo')],
    output: withHeader(
      lines(
        "import { op } from '@better-effect/core';",
        "const load = op('load')(async ({ use }) => {",
        '  if (x) {',
        '    const cache = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, capacity: 10 });',
        '  }',
        '});',
      ),
    ),
  },
  {
    name: "[migrate-cache] const load = other('load')(async ({ use }) => { /   const cache = await use(Cache.make({ lookup: fetchItem, capacity: 10 })); / });",
    code: withHeader(
      lines(
        "const load = other('load')(async ({ use }) => {",
        '  const cache = await use(Cache.make({ lookup: fetchItem, capacity: 10 }));',
        '});',
      ),
    ),
    errors: [report('autoMemo')],
    output: withHeader(
      lines(
        "const load = other('load')(async ({ use }) => {",
        '  const cache = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, capacity: 10 });',
        '});',
      ),
    ),
  },
  {
    name: "[migrate-cache] const load = op('load')(async ({ use }) => { /   const cache = await use(Cache.make({ lookup: fetchItem, capacity: 10 })); / });",
    code: withHeader(
      lines(
        "const load = op('load')(async ({ use }) => {",
        '  const cache = await use(Cache.make({ lookup: fetchItem, capacity: 10 }));',
        '});',
      ),
    ),
    errors: [report('autoMemoHoist')],
    output: withHeader(
      lines(
        'const cache = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, capacity: 10 });',
        "const load = op('load')(async ({ use }) => {",
        '});',
      ),
    ),
  },
  {
    name: "[migrate-cache] import { op as mk } from '@better-effect/core'; / const load = mk('load')(async ({ use }) => { /   const cache = await use(Cache.make({ lookup: fetchItem, capacity: 10 })); / });",
    code: withHeader(
      lines(
        "import { op as mk } from '@better-effect/core';",
        "const load = mk('load')(async ({ use }) => {",
        '  const cache = await use(Cache.make({ lookup: fetchItem, capacity: 10 }));',
        '});',
      ),
    ),
    errors: [report('autoMemoHoist')],
    output: withHeader(
      lines(
        "import { op as mk } from '@better-effect/core';",
        'const cache = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, capacity: 10 });',
        "const load = mk('load')(async ({ use }) => {",
        '});',
      ),
    ),
  },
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
  {
    name: "[migrate-cache] const v = Cache.get(cache, 'a');",
    code: withHeader("const v = Cache.get(cache, 'a');"),
    errors: [report('autoCacheGet')],
    output: withHeader("const v = cache('a');"),
  },
  {
    name: '[migrate-cache] const v = Cache.get(cache);',
    code: withHeader('const v = Cache.get(cache);'),
    errors: [report('fallbackCacheMember')],
    output: null,
  },
  {
    name: '[migrate-cache] const v = Cache.get(cache, ...keys);',
    code: withHeader('const v = Cache.get(cache, ...keys);'),
    errors: [report('fallbackCacheMember')],
    output: null,
  },
  {
    name: '[migrate-cache] const v = Cache.get(caches[0], key);',
    code: withHeader('const v = Cache.get(caches[0], key);'),
    errors: [report('autoCacheGet')],
    output: withHeader('const v = caches[0](key);'),
  },
  {
    name: '[migrate-cache] const v = Cache.get(makeCache(), key);',
    code: withHeader('const v = Cache.get(makeCache(), key);'),
    errors: [report('autoCacheGet')],
    output: withHeader('const v = makeCache()(key);'),
  },
  {
    name: '[migrate-cache] const v = Cache.get(a ?? b, key);',
    code: withHeader('const v = Cache.get(a ?? b, key);'),
    errors: [report('autoCacheGet')],
    output: withHeader('const v = (a ?? b)(key);'),
  },
  {
    name: "[migrate-cache] const v = Cache.invalidate(cache, 'a');",
    code: withHeader("const v = Cache.invalidate(cache, 'a');"),
    errors: [report('autoCacheMember')],
    output: withHeader("const v = cache.invalidate('a');"),
  },
  {
    name: '[migrate-cache] const v = Cache.invalidateAll(cache);',
    code: withHeader('const v = Cache.invalidateAll(cache);'),
    errors: [report('autoCacheMember')],
    output: withHeader('const v = cache.clear();'),
  },
  {
    name: '[migrate-cache] const v = Cache.invalidateAll(cache, 1);',
    code: withHeader('const v = Cache.invalidateAll(cache, 1);'),
    errors: [report('fallbackCacheMember')],
    output: null,
  },
  {
    name: "[migrate-cache] const v = Cache.refresh(cache, 'a');",
    code: withHeader("const v = Cache.refresh(cache, 'a');"),
    errors: [report('fallbackCacheMember')],
    output: null,
  },
  {
    name: '[migrate-cache] const v = Cache.size(cache);',
    code: withHeader('const v = Cache.size(cache);'),
    errors: [report('fallbackCacheMember')],
    output: null,
  },
  {
    name: "[migrate-cache] const cache = Cache.make({ lookup: () => fetchAll(), capacity: 1 }); / const v = Cache.get(cache, 'a');",
    code: withHeader(
      lines(
        'const cache = Cache.make({ lookup: () => fetchAll(), capacity: 1 });',
        "const v = Cache.get(cache, 'a');",
      ),
    ),
    errors: [report('autoMemo'), report('autoCacheGet')],
    output: withHeader(
      lines('const cache = memo(() => fetchAll(), { capacity: 1 });', 'const v = cache();'),
    ),
  },
  {
    name: '[migrate-cache] const cache = Cache.make({ lookup: () => fetchAll(), capacity: 1 }); / const v = Cache.invalidate(cache, key);',
    code: withHeader(
      lines(
        'const cache = Cache.make({ lookup: () => fetchAll(), capacity: 1 });',
        'const v = Cache.invalidate(cache, key);',
      ),
    ),
    errors: [report('autoMemo'), report('autoCacheMember')],
    output: withHeader(
      lines(
        'const cache = memo(() => fetchAll(), { capacity: 1 });',
        'const v = cache.invalidate();',
      ),
    ),
  },
  {
    name: '[migrate-cache] const cache = Cache.make({ lookup: () => fetchAll(), capacity: 1 }); / const v = Cache.get(cache, cfg.key);',
    code: withHeader(
      lines(
        'const cache = Cache.make({ lookup: () => fetchAll(), capacity: 1 });',
        'const v = Cache.get(cache, cfg.key);',
      ),
    ),
    errors: [report('autoMemo'), report('autoCacheGet')],
    output: withHeader(
      lines('const cache = memo(() => fetchAll(), { capacity: 1 });', 'const v = cache();'),
    ),
  },
  {
    name: '[migrate-cache] const cache = Cache.make({ lookup: () => fetchAll(), capacity: 1 }); / const v = Cache.get(cache, cfg[key]);',
    // The output still holds a Cache use that stays a fallback report.
    followUp: true,
    code: withHeader(
      lines(
        'const cache = Cache.make({ lookup: () => fetchAll(), capacity: 1 });',
        'const v = Cache.get(cache, cfg[key]);',
      ),
    ),
    errors: [report('autoMemo'), report('fallbackCacheMember')],
    output: withHeader(
      lines(
        'const cache = memo(() => fetchAll(), { capacity: 1 });',
        'const v = Cache.get(cache, cfg[key]);',
      ),
    ),
  },
  {
    name: '[migrate-cache] const cache = Cache.make({ lookup: () => fetchAll(), capacity: 1 }); / const v = Cache.get(cache, `k`);',
    code: withHeader(
      lines(
        'const cache = Cache.make({ lookup: () => fetchAll(), capacity: 1 });',
        'const v = Cache.get(cache, `k`);',
      ),
    ),
    errors: [report('autoMemo'), report('autoCacheGet')],
    output: withHeader(
      lines('const cache = memo(() => fetchAll(), { capacity: 1 });', 'const v = cache();'),
    ),
  },
  {
    name: '[migrate-cache] const cache = Cache.make({ lookup: () => fetchAll(), capacity: 1 }); / const v = Cache.get(cache, `k${x}`);',
    // The output still holds a Cache use that stays a fallback report.
    followUp: true,
    code: withHeader(
      lines(
        'const cache = Cache.make({ lookup: () => fetchAll(), capacity: 1 });',
        'const v = Cache.get(cache, `k${x}`);',
      ),
    ),
    errors: [report('autoMemo'), report('fallbackCacheMember')],
    output: withHeader(
      lines(
        'const cache = memo(() => fetchAll(), { capacity: 1 });',
        'const v = Cache.get(cache, `k${x}`);',
      ),
    ),
  },
  {
    name: '[migrate-cache] const cache = Cache.make({ lookup: () => fetchAll(), capacity: 1 }); / const v = Cache.get(cache, compute());',
    // The output still holds a Cache use that stays a fallback report.
    followUp: true,
    code: withHeader(
      lines(
        'const cache = Cache.make({ lookup: () => fetchAll(), capacity: 1 });',
        'const v = Cache.get(cache, compute());',
      ),
    ),
    errors: [report('autoMemo'), report('fallbackCacheMember')],
    output: withHeader(
      lines(
        'const cache = memo(() => fetchAll(), { capacity: 1 });',
        'const v = Cache.get(cache, compute());',
      ),
    ),
  },
  {
    name: '[migrate-cache] const cache = Cache.make({ lookup: () => fetchAll(), capacity: 1 }); / const v = Cache.invalidateAll(cache);',
    code: withHeader(
      lines(
        'const cache = Cache.make({ lookup: () => fetchAll(), capacity: 1 });',
        'const v = Cache.invalidateAll(cache);',
      ),
    ),
    errors: [report('autoMemo'), report('autoCacheMember')],
    output: withHeader(
      lines('const cache = memo(() => fetchAll(), { capacity: 1 });', 'const v = cache.clear();'),
    ),
  },
  {
    name: "[migrate-cache] const cache = Cache.makeWith(() => fetchAll(), { capacity: 1 }); / const v = Cache.get(cache, 'a');",
    code: withHeader(
      lines(
        'const cache = Cache.makeWith(() => fetchAll(), { capacity: 1 });',
        "const v = Cache.get(cache, 'a');",
      ),
    ),
    errors: [report('autoMemo'), report('autoCacheGet')],
    output: withHeader(
      lines('const cache = memo(() => fetchAll(), { capacity: 1 });', 'const v = cache();'),
    ),
  },
  {
    name: "[migrate-cache] const cache = memo(() => fetchAll(), { capacity: 1 }); / const v = Cache.get(cache, 'a');",
    code: withHeader(
      lines(
        'const cache = memo(() => fetchAll(), { capacity: 1 });',
        "const v = Cache.get(cache, 'a');",
      ),
    ),
    errors: [report('autoCacheGet')],
    output: withHeader(
      lines('const cache = memo(() => fetchAll(), { capacity: 1 });', 'const v = cache();'),
    ),
  },
  {
    name: "[migrate-cache] const cache = Effect.runSync(Cache.make({ lookup: () => fetchAll(), capacity: 1 })); / const v = Cache.get(cache, 'a');",
    code: withHeader(
      lines(
        'const cache = Effect.runSync(Cache.make({ lookup: () => fetchAll(), capacity: 1 }));',
        "const v = Cache.get(cache, 'a');",
      ),
    ),
    errors: [report('autoMemo'), report('autoCacheGet')],
    output: withHeader(
      lines('const cache = memo(() => fetchAll(), { capacity: 1 });', 'const v = cache();'),
    ),
  },
  {
    name: "[migrate-cache] const cache = Cache.make({ lookup: (k) => fetch(k), capacity: 1 }); / const v = Cache.get(cache, 'a');",
    code: withHeader(
      lines(
        'const cache = Cache.make({ lookup: (k) => fetch(k), capacity: 1 });',
        "const v = Cache.get(cache, 'a');",
      ),
    ),
    errors: [report('autoMemo'), report('autoCacheGet')],
    output: withHeader(
      lines(
        'const cache = memo((k) => fetch(k), { key: (k) => k, capacity: 1 });',
        "const v = cache('a');",
      ),
    ),
  },
  {
    name: "[migrate-cache] const cache = Cache.make({ capacity: 1 }); / const v = Cache.get(cache, 'a');",
    // The output still holds a Cache use that stays a fallback report.
    followUp: true,
    code: withHeader(
      lines('const cache = Cache.make({ capacity: 1 });', "const v = Cache.get(cache, 'a');"),
    ),
    errors: [report('fallbackCacheShape'), report('autoCacheGet')],
    output: withHeader(
      lines('const cache = Cache.make({ capacity: 1 });', "const v = cache('a');"),
    ),
  },
  {
    name: "[migrate-cache] const cache = Cache.make(opts); / const v = Cache.get(cache, 'a');",
    // The output still holds a Cache use that stays a fallback report.
    followUp: true,
    code: withHeader(lines('const cache = Cache.make(opts);', "const v = Cache.get(cache, 'a');")),
    errors: [report('fallbackCacheShape'), report('autoCacheGet')],
    output: withHeader(lines('const cache = Cache.make(opts);', "const v = cache('a');")),
  },
  {
    name: "[migrate-cache] let cache; / const v = Cache.get(cache, 'a');",
    code: withHeader(lines('let cache;', "const v = Cache.get(cache, 'a');")),
    errors: [report('autoCacheGet')],
    output: withHeader(lines('let cache;', "const v = cache('a');")),
  },
  {
    name: '[migrate-cache] const cache = Cache.make({ lookup: fetchItem, capacity: 1 }); / const g = Effect.gen(function* () { const c = yield* cache; });',
    code: withHeader(
      lines(
        'const cache = Cache.make({ lookup: fetchItem, capacity: 1 });',
        'const g = Effect.gen(function* () { const c = yield* cache; });',
      ),
    ),
    errors: [report('autoMemo'), report('autoMemo')],
    output: withHeader(
      lines(
        'const cache = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, capacity: 1 });',
        'const g = Effect.gen(function* () { const c = cache; });',
      ),
    ),
  },
  {
    name: '[migrate-cache] const cache = Cache.makeWith(fetchItem, { capacity: 1 }); / const g = Effect.gen(function* () { const c = yield* cache; });',
    code: withHeader(
      lines(
        'const cache = Cache.makeWith(fetchItem, { capacity: 1 });',
        'const g = Effect.gen(function* () { const c = yield* cache; });',
      ),
    ),
    errors: [report('autoMemo'), report('autoMemo')],
    output: withHeader(
      lines(
        'const cache = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, capacity: 1 });',
        'const g = Effect.gen(function* () { const c = cache; });',
      ),
    ),
  },
  {
    name: '[migrate-cache] const cache = Cache.make({ lookup: fetchItem, capacity: 1 }); / const g = Effect.gen(function* () { const c = yield cache; });',
    code: withHeader(
      lines(
        'const cache = Cache.make({ lookup: fetchItem, capacity: 1 });',
        'const g = Effect.gen(function* () { const c = yield cache; });',
      ),
    ),
    errors: [report('autoMemo')],
    output: withHeader(
      lines(
        'const cache = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, capacity: 1 });',
        'const g = Effect.gen(function* () { const c = yield cache; });',
      ),
    ),
  },
  {
    name: '[migrate-cache] const cache = Cache.make({ lookup: fetchItem, capacity: 1 }); / const g = Effect.gen(function* () { const c = yield* other; });',
    code: withHeader(
      lines(
        'const cache = Cache.make({ lookup: fetchItem, capacity: 1 });',
        'const g = Effect.gen(function* () { const c = yield* other; });',
      ),
    ),
    errors: [report('autoMemo')],
    output: withHeader(
      lines(
        'const cache = memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, capacity: 1 });',
        'const g = Effect.gen(function* () { const c = yield* other; });',
      ),
    ),
  },
  {
    name: '[migrate-cache] const g = Effect.gen(function* () { const c = yield* makeItemCache; }); (listed in memoExports)',
    code: withHeader('const g = Effect.gen(function* () { const c = yield* makeItemCache; });'),
    options: [{ memoExports: ['makeItemCache'] }],
    errors: [report('autoMemo')],
    output: withHeader('const g = Effect.gen(function* () { const c = makeItemCache; });'),
  },
  {
    name: '[migrate-cache] const g = async () => { const c = await use(makeItemCache); }; (listed in memoExports)',
    code: withHeader('const g = async () => { const c = await use(makeItemCache); };'),
    options: [{ memoExports: ['makeItemCache'] }],
    errors: [report('autoMemo')],
    output: withHeader('const g = async () => { const c = makeItemCache; };'),
  },
];

runRuleCases(
  'migrate-cache',
  migrateCacheRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
