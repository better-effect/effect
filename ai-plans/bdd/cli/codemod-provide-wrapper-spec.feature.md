Feature: the full codemod declares the spec of a provide wrapper nested in an op (T-1372, router upgrade run 5)
  As the migration CLI
  I want `return yield* ensure(id).pipe(Effect.provide(Layer.mergeAll(stripeLayer(key), awsSecretsLayer)))` inside a gen, run with one more layer at the top, to come out type-correct without the repair stage
  So that the router command `src/cli/ensure-endpoint.ts` has no tsc error at its provide wrapper and needs no `typeof provide` spec

  Background:
    Given a real project with a service module whose `ensure` needs three services, an adapter `awsSecretsLayer`, and a command whose `main` gen provides two of them and whose top-level run provides the third

  @T-1372 @router:src/cli/ensure-endpoint.ts:128 @router:src/cli/ensure-endpoint.ts:130
  Scenario: the migrated project type-checks and runs
    When the real codemod migrates all files, tsc checks the result and node runs the command
    Then tsc reports nothing
    And the command prints the audit line and its result

  @T-1372
  Scenario: a second run changes nothing (idempotent)
    Given the files the first run wrote
    When the codemod runs again
    Then every file has the same text

  @T-1372
  Scenario: the specs name the operand, never a generic combinator (exceptional)
    Given the migrated command
    Then the nested wrapper and `main` both name `ErrorOf<ReturnType<typeof ensure>>`
    And no spec holds `typeof provide`

Unit tests are generated from this BDD description.
