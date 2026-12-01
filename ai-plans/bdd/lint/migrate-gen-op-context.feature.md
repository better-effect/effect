Feature: migrate-gen keeps the op context parameter lint-clean (T-1391)
  As the migrate-gen rule
  I want every op body to destructure only the context members it reads, and a nested op to use names that hide nothing
  So that the migrated code passes the project's own `no-unused-vars` and `no-shadow` without a hand edit

  Background:
    Given a file that imports `op` from `@better-effect/core`
    And an op tree that reads no Effect binding any more (every other rule is done with it)

  Scenario: a member the body never reads is dropped
    Given `op('a')(async ({ use, deps }) => deps.store.read())`
    When the rule runs with --fix
    Then the parameter is `{ deps }`

  Scenario: a parameter whose members are all unread is removed
    Given `op('a')(async ({ use }) => 1)`
    When the rule runs with --fix
    Then the body is `async () => 1`

  Scenario: a nested op renames the members that hide the outer op's members
    Given an op `async ({ use, deps, now })` that declares `op('attempt')(async ({ use, fail, now }) => ...)` in its body
    When the rule runs with --fix
    Then the nested parameter is `{ use: use2, fail, now: now2 }`
    And every read of `use` and `now` inside the nested body reads `use2` and `now2`
    And the outer op is unchanged

  Scenario: a shorthand read of a renamed member keeps its property name
    Given a nested op `async ({ deps }) => build({ deps })` inside an op that destructures `deps`
    When the rule runs with --fix
    Then the nested op reads `async ({ deps: deps2 }) => build({ deps: deps2 })`

  Scenario: an outer member that is dropped no longer counts as hidden
    Given an outer op `async ({ use, deps })` that never reads `use`, around a nested op `async ({ use, fail })`
    When the rule runs with --fix
    Then the outer parameter is `{ deps }`
    And the nested op keeps `{ use, fail }`

  Scenario: a member that hides a module binding is renamed past the names the file takes
    Given a module that imports `use` and declares `use2`, and an op `async ({ use }) => use(job)`
    When the rule runs with --fix
    Then the op reads `async ({ use: use3 }) => use3(job)`

  Scenario: three nested ops get distinct fresh names in one pass (exceptional)
    Given an op `async ({ use, fail })` holding an op `async ({ use })` holding an op `async ({ use, fail })`
    When the rule runs with --fix
    Then the middle op becomes `{ use: use2 }` and the inner op `{ use: use3, fail: fail2 }`
    And a second run reports nothing

  Scenario: an op body that reads all of its members is left alone (valid)
    Given `op('a')(async ({ use, deps }) => use(deps.job))` or a nested op whose members were renamed before
    When the rule runs
    Then nothing is reported

  Scenario: a member read only inside a nested plain function is kept (exceptional)
    Given `op('a')(async ({ use }) => { const run = () => use(job); return run(); })`
    When the rule runs
    Then nothing is reported

  Scenario: an op tree that still reads Effect is left for a later pass (invalid)
    Given `op('a')(async ({ use, deps }) => use(Effect.succeed(1)))` in a file that imports `Effect` from `effect`
    When the rule runs
    Then no context tidy is reported

  Scenario: a function that is not the core `op`, or a typed context parameter, is left alone (invalid)
    Given a local `op` helper with `async ({ use }) => 1`, or a core op with `async ({ use }: Ctx) => 1`
    When the rule runs
    Then nothing is reported
