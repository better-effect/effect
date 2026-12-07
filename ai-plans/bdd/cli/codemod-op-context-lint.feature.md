Feature: the codemod output passes the project's own no-shadow and no-unused-vars (T-1391, router upgrade run 6)
  As the migration CLI
  I want the bindings the rewrites emit (op context members, layer type parameters, release parameters) to hide nothing and to be read
  So that a project whose lint config has `no-shadow` and `no-unused-vars` stays lint-clean after the upgrade

  Background:
    Given a real project with the router shapes: a nested `Effect.gen` inside an `Effect.fn` that both read the clock, a `Layer.effect` factory whose cache read is the only `yield*` left besides services, a function over a `Layer.Layer<R, E>` parameter, and an `acquireUseRelease` whose use and release both name the value `dir`
    And the real lint plugin with every migrate rule

  @T-1391 @router:src/delivery.ts:146 @router:src/secrets.ts:23 @router:src/handler.ts:181 @router:src/cli/aws-secrets.ts:87
  Scenario: the migrated files have no no-shadow and no unused binding outside the imports
    When the codemod runs to a fixed point
    And typescript-eslint `no-shadow` and `no-unused-vars` lint the written files
    Then no `no-shadow` finding is left
    And no `no-unused-vars` finding is left outside an import declaration
    And the nested op reads its own context through fresh names (`use2(`)

  @T-1391
  Scenario: a second run changes nothing (idempotent)
    Given the files the first run wrote
    When the codemod runs again
    Then every file text is the same

  @T-1391
  Scenario: the same lint over the unmigrated files is clean, so every finding would be the rewrite's (exceptional)
    Given the original Effect files
    When the same lint runs over them
    Then no `no-shadow` finding and no `no-unused-vars` finding outside an import is reported
