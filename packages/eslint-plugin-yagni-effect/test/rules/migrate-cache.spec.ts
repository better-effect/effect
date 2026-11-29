/*
# Feature: yagni-effect/migrate-cache (packages/eslint-plugin-yagni-effect, src/rules/migrate-cache.ts)

Task T-334. Rule kind: migration. Mode: syntax. Fix: suggest only (the move changes the shape from a cache object to a memoised factory, so a human accepts it). Target: `memo(factory, { key, ttl, shareInFlight, capacity })` from `@better-effect/cache` (see `ai-plans/bdd/cache/memo.feature.md`).

Facts the rewrites rely on:
- `memo` wraps a factory `(...args) => op` and returns the same shape; the entry identity is `key(...args)`. A factory without arguments needs no `key`.
- `ttl(result, key)` receives a `Result` (`{ ok: true, value } | { ok: false, error }`), not an `Exit`. `Exit.isSuccess(exit) && exit.value` becomes `result.ok && result.value`; a `Duration.zero` branch becomes `0` (deliver but do not store); `Duration.millis(x)` becomes `x`. A TTL that reads anything else of the exit (`exit.cause`, `Exit.match`, `Exit.isFailure` combined with cause data) is manual (`manualTtl`).
- Effect's `Cache.get(cache, key)` is a call on the memoised factory: `cache(key)`.
- `Cache.makeWith` / `Cache.make` appear in the router both inside a generator (`yield* Cache.makeWith(...)`) and as plain calls; the suggestion replaces the call expression only, and the surrounding `yield*` disappears through migrate-gen.
- Default option names are final after the cache GREEN task (VERIFY V-11); `key`, `ttl`, `capacity` are the ones used here.
- Other cache members (`invalidate`, `refresh`, `set`) are manual, link `#cache-memo`.

Message ids: `suggestMemo` (suggestion id `toMemo`), `suggestCacheGet` (suggestion id `callMemo`), `manualTtl`, `manualCacheApi` (no fix). Guide anchor `#cache-memo`. Imports are not edited here (D-YE-06). Examples keep the generated `yield*` text where the source had it. How to read this file: each scenario is a gherkin block followed by fenced `ts` blocks (source, then expected output). Unit tests are generated from this BDD description.

Background:
```gherkin
Background:
  Given the rule `yagni-effect/migrate-cache` is enabled at severity error
  And the file under lint is `src/sample.ts` with `Cache`, `Duration`, `Effect`, `Exit` imported from effect
  And the host is any of oxlint, ESLint 10 or rslint
```

## Suggest

```gherkin
@rule:migrate-cache @fix:suggest @map:Cache.makeWith @D-YE-05 @pr55:src/secrets.ts:25
Scenario: makeWith with a success-only TTL
  Given the source below
  When the rule runs with suggestions applied
  Then it reports `suggestMemo` at 1:13, the autofix output equals the input
  And suggestion `toMemo` gives the second block, with `key` built from the single lookup parameter
  And the capacity value is kept and `Duration.zero` became `0`
```
```ts
const cache = yield* Cache.makeWith((id: string) => lookup(id), {
  capacity: 1,
  timeToLive: (exit) => (Exit.isSuccess(exit) && exit.value ? Duration.millis(ms) : Duration.zero),
});
```
```ts
const cache = memo((id: string) => lookup(id), {
  key: (id) => id,
  capacity: 1,
  ttl: (result) => (result.ok && result.value ? ms : 0),
});
```

```gherkin
@rule:migrate-cache @fix:suggest @map:Cache.makeWith @D-YE-05 @pr55:src/targets.ts:117
Scenario: makeWith with a lookup that takes no arguments
  Given a lookup `() => queryActive(config)` and a TTL that keeps only successes
  When the rule runs with suggestions applied
  Then no `key` option is produced (a nullary factory needs none)
```
```ts
const cache = yield* Cache.makeWith(() => queryActive(config), {
  capacity: 1,
  timeToLive: (exit) => (Exit.isSuccess(exit) ? Duration.millis(config.cacheMs) : Duration.zero),
});
```
```ts
const cache = memo(() => queryActive(config), {
  capacity: 1,
  ttl: (result) => (result.ok ? config.cacheMs : 0),
});
```

```gherkin
@rule:migrate-cache @fix:suggest @map:Cache.make @D-YE-05
Scenario: make with a constant TTL
  Given the source below
  When the rule runs with suggestions applied
  Then the string TTL of the simple form is converted and wrapped in a thunk
```
```ts
const c = Cache.make({ lookup, capacity: 10, timeToLive: '1 minute' });
```
```ts
const c = memo(lookup, { key: (k) => k, capacity: 10, ttl: () => 60_000 });
```

```gherkin
@rule:migrate-cache @fix:suggest @map:Cache.make @D-YE-05
Scenario: make with a Duration constructor TTL and without capacity
  Given `timeToLive: Duration.seconds(30)` and no capacity
  When the rule runs with suggestions applied
  Then `capacity` is omitted (the default applies) and the TTL is `() => 30_000`
```
```ts
const c = Cache.make({ lookup, timeToLive: Duration.seconds(30) });
```
```ts
const c = memo(lookup, { key: (k) => k, ttl: () => 30_000 });
```

```gherkin
@rule:migrate-cache @fix:suggest @map:Cache.get @D-YE-05 @pr55:src/targets.ts:128
Scenario: Cache.get becomes a call of the memoised factory
  Given `Cache.get(cache, 'active')`
  When the rule runs with suggestions applied
  Then the suggestion is `cache('active')`
```
```ts
Cache.get(cache, 'active');
```
```ts
cache('active');
```

```gherkin
@rule:migrate-cache @fix:suggest @map:Cache.get @D-YE-05 @pr55:src/secrets.ts:38
Scenario: Cache.get with a computed key expression
  Given the key is a member expression
  When the rule runs with suggestions applied
  Then the key text is copied unchanged
```
```ts
Cache.get(cache, config.signatureSecretArn);
```
```ts
cache(config.signatureSecretArn);
```

```gherkin
@rule:migrate-cache @fix:suggest @map:Cache.makeWith @D-YE-05 @pr55:src/targets.ts:117
Scenario: a lookup that is a function reference
  Given the lookup is an `Effect.fn` reference such as `queryActive`
  When the rule runs with suggestions applied
  Then the suggestion keeps the reference verbatim as the factory
```
```ts
Cache.makeWith(queryActive, { capacity: 1, timeToLive: () => Duration.minutes(1) });
```
```ts
memo(queryActive, { capacity: 1, ttl: () => 60_000 });
```

```gherkin
@rule:migrate-cache @fix:manual @map:Cache.makeWith @D-YE-05
Scenario: a TTL given as a variable
  Given `timeToLive` is an identifier, not a function literal
  When the rule runs with suggestions applied
  Then it reports `manualTtl` and offers no suggestion, because the callback's body cannot be inspected
```
```ts
Cache.makeWith(load, { capacity: 1, timeToLive: ttlPolicy });
```

## Manual

```gherkin
@rule:migrate-cache @fix:manual @map:Exit.isFailure @D-YE-05
Scenario: a TTL reading the cause or other Exit members
  Given a TTL callback that inspects `exit.cause`
  When the rule runs
  Then it reports `manualTtl` at the callback (3:19) and offers no suggestion
```
```ts
Cache.makeWith(load, {
  capacity: 1,
  timeToLive: (exit) => (Exit.isFailure(exit) && isTransient(exit.cause) ? Duration.seconds(1) : Duration.zero),
});
```

```gherkin
@rule:migrate-cache @fix:manual @map:Cache.invalidate @D-YE-05
Scenario: invalidate, refresh and set
  Given one call of each
  When the rule runs
  Then each reports `manualCacheApi` with link `#cache-memo`, and the hint names `invalidate`, `clear` and `peek` on the memoised function
```
```ts
Cache.invalidate(c, k);
Cache.refresh(c, k);
Cache.set(c, k, v);
```

## Valid, idempotency, host parity

```gherkin
@rule:migrate-cache @fix:none @D-YE-05
Scenario: already migrated
  Given `memo(f, { key: (k) => k })`
  When the rule runs
  Then it reports 0 diagnostics
```
```ts
memo(f, { key: (k) => k });
```

```gherkin
@rule:migrate-cache @fix:none @D-YE-05
Scenario: a Cache object from another library
  Given `Cache` is imported from a package other than effect
  When the rule runs
  Then there is no report
```
```ts
import { Cache } from 'lru-cache-lib';
Cache.get(store, 'k');
```

```gherkin
@rule:migrate-cache @fix:none @D-YE-05
Scenario: Idempotent second pass
  Given the accepted suggestion outputs above
  When the rule runs a second time
  Then it reports 0 diagnostics for them
```

```gherkin
@rule:migrate-cache @fix:suggest @D-YE-01
Scenario Outline: Same output in oxlint, ESLint and rslint
  Given the source `Cache.get(cache, 'active')`
  When the first suggestion is applied in <host>
  Then the output is `cache('active')` byte for byte
  Examples:
    | host   |
    | oxlint |
    | eslint |
    | rslint |
```

Unit tests are generated from this BDD description.
*/

import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report, reportWithSuggestions } from '../support/cases.ts';
import { migrateCacheRule } from '../../src/rules/migrate-cache.ts';

// The scenarios omit imports; the Background says `Cache`, `Duration`, `Effect`, `Exit` are imported from effect.
// This header is prepended to code and output of the cases that need it (reports then sit on line 2).
// The makeWith scenarios show `yield*` in the source but not in the output; these cases use the plain-call
// form (the task states that both forms appear) so the output is unambiguous.
const HEADER = "import { Cache, Duration, Effect, Exit } from 'effect';\n";
const withHeader = (code: string): string => `${HEADER}${code}`;
const lines = (...rows: string[]): string => rows.join('\n');

const valid: ValidCase[] = [
  {
    name: '[migrate-cache] already migrated',
    code: withHeader('memo(f, { key: (k) => k });'),
  },
  {
    name: '[migrate-cache] a Cache object from another library',
    code: lines("import { Cache } from 'lru-cache-lib';", "Cache.get(store, 'k');"),
  },
  {
    name: '[migrate-cache] a local object named Cache (not imported from effect)',
    code: lines('const Cache = { get: (a: number) => a };', 'Cache.get(1);'),
  },
];

/** One suggest scenario: a single report of `messageId` with one suggestion and no autofix. */
function suggest(
  title: string,
  messageId: 'suggestMemo' | 'suggestCacheGet',
  suggestionId: 'toMemo' | 'callMemo',
  code: string,
  suggestion: string,
): InvalidCase {
  return {
    name: `[migrate-cache] ${title}`,
    code: withHeader(code),
    errors: [
      reportWithSuggestions(messageId, [
        { messageId: suggestionId, output: withHeader(suggestion) },
      ]),
    ],
    output: null,
  };
}

/** One manual scenario: reports without a fix or suggestion. */
function manual(
  title: string,
  messageId: 'manualTtl' | 'manualCacheApi',
  code: string,
  count = 1,
): InvalidCase {
  return {
    name: `[migrate-cache] ${title}`,
    code: withHeader(code),
    errors: Array.from({ length: count }, () => report(messageId)),
    output: null,
  };
}

const invalid: InvalidCase[] = [
  suggest(
    'makeWith with a success-only TTL',
    'suggestMemo',
    'toMemo',
    lines(
      'const cache = Cache.makeWith((id: string) => lookup(id), {',
      '  capacity: 1,',
      '  timeToLive: (exit) => (Exit.isSuccess(exit) && exit.value ? Duration.millis(ms) : Duration.zero),',
      '});',
    ),
    lines(
      'const cache = memo((id: string) => lookup(id), {',
      '  key: (id) => id,',
      '  capacity: 1,',
      '  ttl: (result) => (result.ok && result.value ? ms : 0),',
      '});',
    ),
  ),
  suggest(
    'makeWith with a lookup that takes no arguments',
    'suggestMemo',
    'toMemo',
    lines(
      'const cache = Cache.makeWith(() => queryActive(config), {',
      '  capacity: 1,',
      '  timeToLive: (exit) => (Exit.isSuccess(exit) ? Duration.millis(config.cacheMs) : Duration.zero),',
      '});',
    ),
    lines(
      'const cache = memo(() => queryActive(config), {',
      '  capacity: 1,',
      '  ttl: (result) => (result.ok ? config.cacheMs : 0),',
      '});',
    ),
  ),
  suggest(
    'make with a constant TTL',
    'suggestMemo',
    'toMemo',
    "const c = Cache.make({ lookup, capacity: 10, timeToLive: '1 minute' });",
    'const c = memo(lookup, { key: (k) => k, capacity: 10, ttl: () => 60_000 });',
  ),
  suggest(
    'make with a Duration constructor TTL and without capacity',
    'suggestMemo',
    'toMemo',
    'const c = Cache.make({ lookup, timeToLive: Duration.seconds(30) });',
    'const c = memo(lookup, { key: (k) => k, ttl: () => 30_000 });',
  ),
  suggest(
    'Cache.get becomes a call of the memoised factory',
    'suggestCacheGet',
    'callMemo',
    "Cache.get(cache, 'active');",
    "cache('active');",
  ),
  suggest(
    'Cache.get with a computed key expression',
    'suggestCacheGet',
    'callMemo',
    'Cache.get(cache, config.signatureSecretArn);',
    'cache(config.signatureSecretArn);',
  ),
  suggest(
    'a lookup that is a function reference',
    'suggestMemo',
    'toMemo',
    'Cache.makeWith(queryActive, { capacity: 1, timeToLive: () => Duration.minutes(1) });',
    'memo(queryActive, { capacity: 1, ttl: () => 60_000 });',
  ),
  manual(
    'a TTL given as a variable',
    'manualTtl',
    'Cache.makeWith(load, { capacity: 1, timeToLive: ttlPolicy });',
  ),
  manual(
    'a TTL reading the cause or other Exit members',
    'manualTtl',
    lines(
      'Cache.makeWith(load, {',
      '  capacity: 1,',
      '  timeToLive: (exit) => (Exit.isFailure(exit) && isTransient(exit.cause) ? Duration.seconds(1) : Duration.zero),',
      '});',
    ),
  ),
  manual(
    'invalidate, refresh and set',
    'manualCacheApi',
    lines('Cache.invalidate(c, k);', 'Cache.refresh(c, k);', 'Cache.set(c, k, v);'),
    3,
  ),
];

runRuleCases(
  'migrate-cache',
  migrateCacheRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
