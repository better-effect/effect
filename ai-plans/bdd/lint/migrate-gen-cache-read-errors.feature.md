# T-1400: a generator that reads a cache states the failures of the lookup in its op spec

Task T-1400 (GAP, found by T-1394 / T-1398 / T-1399). The scenarios are also in the header of `packages/lint/test/rules/migrate-gen-cache-read-errors.spec.ts` (rule `migrate-gen`).

Why: `yield* Cache.get(c, key)` and `yield* Effect.flatMap(Cache.make(...), (cache) => Cache.get(cache, key))` were written as `await use(...)` in an op with no `errors` entry, so tsc reported `use: error not declared` as soon as the lookup could fail. `Cache.get` and `Effect.flatMap` are Effect members without a core counterpart, so the call query machinery gave them no entry. The read of a cache fails with what its lookup fails with, so the spec can say it from names the module already has.

```gherkin
Feature: the op spec of a generator lists the failures of a cache lookup it reads

  Background:
    Given a file that imports `Cache`, `Effect` (and `ManagedRuntime`) from 'effect'

  # valid
  Scenario: a read of a module cache built by a runner is typed from that cache
    Given `export const c = Effect.runSync(Cache.make(...))` (or `Cache.makeWith(...)`, `Cache.make(...).pipe(Effect.runSync)`, or `rt.runSync(...)` of a `ManagedRuntime.make(...)` the file declares)
    And a generator with `yield* Cache.get(c, 'a')`
    When migrate-gen runs with --fix
    Then the op spec has `errors: ErrorOf<ReturnType<typeof c>>` and `deps: Deps<ReturnType<typeof c>>`
    And the body reads `await use(Cache.get(c, 'a'))`, which migrate-cache rewrites afterwards

  # valid
  Scenario: reads of several caches give one entry per cache, repeated reads one entry
    Given two such caches `a` and `b`, a generator reading `a` twice and `b` once
    When migrate-gen runs with --fix
    Then the errors are `ErrorOf<ReturnType<typeof a>> | ErrorOf<ReturnType<typeof b>>`, each once

  # valid
  Scenario: flatMap over a construction that reads the cache is typed from the lookup
    Given `yield* Effect.flatMap(Cache.make({ lookup: (k) => fetchItem(k), capacity: 10 }), (cache) => Cache.get(cache, 'a'))`
    And the same with `Cache.makeWith(fetchItem, { capacity: 10 })`, with `lookup: fetchItem`, and with `lookup: (k) => svc.load(k)` for a module `svc`
    When migrate-gen runs with --fix
    Then the op spec has `errors: ErrorOf<ReturnType<typeof fetchItem>>` (resp. `svc.load`) and the matching `deps`

  # invalid
  Scenario: a cache the spec cannot name gets no entry
    Given a read of a cache parameter, of a cache the generator declares itself (`const c = Effect.runSync(Cache.make(...))` in its body),
      of a runner result the file does not show to be a memo (`Effect.runPromiseExit`, a runtime the file does not declare), of a name the file declares twice,
      and of a member path `caches.a`
    When migrate-gen runs with --fix
    Then the op has no spec for the read, as before, so tsc reports what is missing

  # invalid
  Scenario: a flatMap whose lookup or callback cannot be read gets no entry
    Given `lookup` with a block body, `lookup` calling an Effect combinator, `lookup` calling a local of the generator,
      a callback that does more than `Cache.get(cache, key)`, a callback with a second parameter, and `Effect.andThen` in place of `Effect.flatMap`
    When migrate-gen runs with --fix
    Then the op has no spec for the read, as before

  # exceptional
  Scenario: unrelated flatMap and get calls are not touched
    Given `Effect.flatMap(load(1), (x) => g(x))` and a `Cache.get(cache)` with one argument
    When migrate-gen runs with --fix
    Then they are written as before
```
