# T-1414: a read of a body-local cache states the lookup failures in the op spec

Task T-1414 (GAP, leftovers of T-1400). The scenarios are also in the header of `packages/lint/test/rules/migrate-gen-hoisted-cache-get.spec.ts` (migrate-gen).

Why: `const c = yield* Cache.make(...)` followed by `yield* Cache.get(c, 'a')` ended as `op('main')` with no `errors` entry, so tsc reported `use: error not declared` as soon as the lookup could fail. migrate-cache moves such a local to module level (T-1317, T-1395 knows these names as hoisted), so after the rewrite `c` is a module memo and the op spec may name it, exactly like a module cache (T-1400).

```gherkin
Feature: a `Cache.get` of a local the hoist takes is typed from that local

  Background:
    Given a file that imports `Cache` and `Effect` from 'effect'

  # valid
  Scenario: a read of a cache local that migrate-cache hoists is typed from that local
    Given `const c = yield* Cache.make({ lookup: ..., capacity: 10 })` as a statement of the generator body
    And `yield* Cache.get(c, 'a')` later in the same body
    When migrate-gen runs with --fix
    Then the op spec has `errors: ErrorOf<ReturnType<typeof c>>` and `deps: Deps<ReturnType<typeof c>>`
    And the body reads `await use(Cache.get(c, 'a'))`

  # valid
  Scenario: the same holds for `Effect.map(Cache.make(...), f)` and for repeated or several reads
    Given `const c = yield* Effect.map(Cache.make(...), f)` read twice, and two hoisted caches read once each
    When migrate-gen runs with --fix
    Then each cache has one entry in the errors and deps of the spec

  # invalid
  Scenario: a local the hoist cannot take gets no entry
    Given a construction that reads a local of the body, a name two generators declare, `Effect.flatMap(Cache.make(...), f)`,
      a construction in a block, and one bound with `let`
    When migrate-gen runs with --fix
    Then the op has no spec for the read, as before, so tsc reports what is missing

  # exceptional
  Scenario: a one-argument Cache.get of a hoisted local is not a read of a cache
    Given `Cache.get(c)` over a hoisted `c`
    When migrate-gen runs with --fix
    Then it is written as before, with no entry
```
