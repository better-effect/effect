# Feature: every better-effect name a fixer writes is aliased when the file declares it (T-1339)

Specs: `packages/lint/test/rules/migrate-emitted-name-aliases.spec.ts`, `packages/lint/test/rules/migrate-emitted-name-aliases-resources-and-timing.spec.ts`, `packages/lint/test/rules/migrate-emitted-name-aliases-services-and-gen.spec.ts`, `packages/lint/test/kit/is-emitted.spec.ts`, `packages/cli/test/codemod-emitted-name-aliases.spec.ts`. Type names (`Result`, `Clock`, `Op`, `Deps`, `ErrorOf`) are not aliased (see the task file). Unit tests are generated from this description.

```gherkin
Feature: every better-effect name a fixer writes is aliased when the file declares it (T-1339, follow-up of T-1337)
  As the migration codemod
  I want every call a fixer writes for a better-effect function to use a name the file does not already use
  So that a local `map`, `op`, `wire` or `all` is never shadowed or called by accident

  Background:
    Given the file src/sample.ts
    And the alias of a name `x` is `xOp` (`xOp2`, `xOp3`, ... when that is taken as well)
    And the name a fixer writes is decided once per file by emittedName (T-1337)

  Scenario: the combinator names are aliased (migrate-combinators)
    Given a file that declares `map`, `provide`, `orElse` or `op`
    When Effect.as, Effect.map, Effect.provideService, Effect.ignore or Effect.succeed is fixed
    Then the output calls `mapOp`, `provideOp`, `orElseOp` or `opOp('a')`

  Scenario: the concurrency names are aliased (migrate-concurrency)
    Given a file that declares `all`, `map`, `any` or `timeout`
    When forEach (also with discard), race or timeout is fixed
    Then the output calls `allOp`, `mapOp(allOp(...))`, `anyOp` or `timeoutOp`

  Scenario: the error handling names are aliased (migrate-error-handling)
    Given a file that declares `orElse`, `recover`, `mapError`, `asResult`, `settle` or `op`
    When catchAll, catchTags, mapError, result, catchCause or catchIf is fixed
    Then the output calls the alias of each (`settleOp` and `opOp` inside the body of a catchCause)

  Scenario: the resource names are aliased (migrate-resources)
    Given a file that declares `resource`, `shield`, `settle` or `op`
    When acquireUseRelease, ensuring or an ignoring release is fixed
    Then the output calls `resourceOp`, `shieldOp`, `settleOp(shieldOp(...))` and `opOp<...>`

  Scenario: the logging names are aliased (migrate-logging)
    Given a file that declares `op` or `provide`
    When Effect.log or Effect.annotateLogs is fixed
    Then the output calls `opOp<...>` and `provideOp`

  Scenario: the cache, schedule and tagged error names are aliased
    Given a file that declares `memo`, `retry`, `repeat`, `exponential`, `idempotent` or `NamedError`
    When Cache.make, Effect.retry (also over a deadline), Effect.repeat, Schedule.exponential or Data.TaggedError is fixed
    Then the output calls `memoOp`, `retryOp`, `repeatOp`, `exponentialOp`, `idempotentOp` or `NamedErrorOp`

  Scenario: the run, time, services, gen and promise names are aliased
    Given a file that declares `expectOk`, `expectFailure`, `provide`, `op`, `wire`, `fakeClock`, `unwrap` or `airlock`
    When migrate-run, migrate-time, migrate-services, migrate-gen or migrate-promise-interop fixes it
    Then the output calls the alias of each name the file declares

  Scenario: a name the file does not declare keeps its plain spelling
    Given a file with no `map` declaration
    Then Effect.as is fixed to `map(load, () => 1)`

  Scenario: an existing import of the export under another name is reused
    Given the file imports `map as mapOp` from @better-effect/core and declares `map`
    Then the fixer writes `mapOp` and migrate-imports adds nothing

  Scenario: the alias is already taken, or a parameter has the name (exceptional)
    Given the file declares `all` and `allOp`, or a nested function takes a parameter `all`
    Then the emitted name is `allOp2`, or `allOp`

  Scenario: migrate-imports imports each alias as the name it stands for
    Given unbound `mapOp`, `retryOp`, `memoOp`, `wireOp`, `fakeClockOp` and `expectOkOp`
    Then each is imported as `<name> as <alias>` from the package that exports the name, or merged into an existing declaration

  Scenario: an alias of an unknown or type-only name is not imported (invalid)
    Given an unbound `fooOp`, `ResultOp` or `OpOp`
    Then migrate-imports reports nothing

  Scenario: a recognizer accepts the alias as the name (isEmitted)
    Given `isEmitted(name, base)`
    Then it is true for `base`, `baseOp` and `baseOp2` and false for anything else

  Scenario: the migrated file runs (real codemod)
    Given a file with local `map`, `op` and `wire` bindings and an Effect program that needs all three core names
    When the codemod runs and the migrated file is executed
    Then it prints the result of the program and the values of the three local bindings, and a second run changes nothing
```
