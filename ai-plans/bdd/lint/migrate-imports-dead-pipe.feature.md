# T-1399: migrate-imports drops a bare `pipe` import that nothing reads

Task T-1399 (GAP, found by T-1394). The scenarios are also in the header of `packages/lint/test/rules/migrate-imports-dead-pipe.spec.ts`.

Why: `pipe` is a bare top-level name of 'effect' (T-1002 row `pipe`), so migrate-imports reported its import as `fallbackModule` even when migrate-pipe had already unfolded every `pipe(...)`. An import with no reference left is dead like any other effect specifier (the T-307 intent: "pipe import then dead → migrate-imports drops it").

```gherkin
Feature: migrate-imports drops a bare pipe import with no reference left

  # valid
  Scenario: a pipe import with no reference is removed
    Given `import { pipe } from 'effect'` and no use of `pipe`, alone or next to a used `Effect`
    When the rule runs with --fix
    Then it reports `autoRemoveSpecifier` with name `pipe` and deletes the specifier (the whole declaration when alone)

  # valid
  Scenario: a renamed pipe import with no reference is removed
    Given `import { pipe as flow } from 'effect'` and no use of `flow`
    When the rule runs with --fix
    Then it reports `autoRemoveSpecifier` with name `flow` and deletes the declaration

  # invalid
  Scenario: a pipe import that is still read stays reported for the owner
    Given `import { pipe } from 'effect'` and `pipe(1, inc)`
    When the rule runs
    Then it reports `fallbackModule` at 1:10 and changes nothing

  # exceptional
  Scenario: an unused import of a module without an automatic path is still reported, not removed
    Given `import { Stream } from 'effect'` with no use of `Stream`
    When the rule runs
    Then it reports `fallbackModule` at 1:10 and changes nothing
```
