# T-1376: migrate-cache never writes a string ttl, and never mishandles a `use` it cannot resolve

Task T-1376 (found by the T-1253 differential check). The scenarios are also in the header of `packages/lint/test/rules/migrate-cache-ttl-use.spec.ts`.

Why: `memo`'s `ttl` returns milliseconds. A memoised function is not an op, and it has no properties to destructure. Each of the three shapes below used to produce code that does not type-check. The rule now rewrites a shape only when it knows what the code means. Otherwise it reports the existing fallback (no fix, guide link `#cache-memo`).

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
