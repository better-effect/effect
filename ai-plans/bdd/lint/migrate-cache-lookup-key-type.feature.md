# T-1414: a lookup that is a function reference gets a typed key parameter

Task T-1414 (GAP, leftovers of T-1400). The scenarios are also in the header of `packages/lint/test/rules/migrate-cache-lookup-key-type.spec.ts` (migrate-cache).

Why: `Cache.makeWith(fetchItem, ...)` and `lookup: fetchItem` became `memo((k) => fetchItem(k), { key: (k) => k, ... })`. The parameter `k` had no type and nothing to infer it from, so tsc reported implicit `unknown` parameters and a `key` that returns `unknown`. The referenced function is named at the construction, so its first parameter type can be read from it with `Parameters<typeof lookup>[0]`. A reference `typeof` cannot name is a fallback, never an untyped parameter.

```gherkin
Feature: migrate-cache writes the key parameter type of a referenced lookup

  Background:
    Given a file that imports `Cache` from 'effect'

  # valid
  Scenario: a lookup that is an identifier types the key from it
    Given `Cache.make({ lookup: fetchItem, capacity: 10 })` and `Cache.makeWith(fetchItem, { capacity: 10 })`
    When migrate-cache runs with --fix
    Then it reports `autoMemo` and writes `memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k), { key: (k) => k, ... })`

  # valid
  Scenario: a lookup that is a chain of property reads types the key from that path
    Given `lookup: api.fetchItem` and `lookup: services.items.load`
    When migrate-cache runs with --fix
    Then the parameter is `Parameters<typeof api.fetchItem>[0]` (resp. `services.items.load`)

  # valid
  Scenario: a lookup written as a function keeps its own parameter
    Given `lookup: (key: string) => fetchItem(key)` and `lookup: (key) => fetchItem(key)`
    When migrate-cache runs with --fix
    Then the lookup text is kept and no `Parameters<...>` is written

  # invalid
  Scenario: a reference `typeof` cannot name is a fallback
    Given `lookup: this.load`, `lookup: loads[index]`, a lookup named `k` (the key parameter would shadow it)
    When migrate-cache runs with --fix
    Then it reports `fallbackCacheShape` and changes nothing

  # exceptional
  Scenario: a lookup that is a call stays a fallback
    Given `lookup: makeLookup()`
    When migrate-cache runs with --fix
    Then it reports `fallbackCacheShape` and changes nothing
```
