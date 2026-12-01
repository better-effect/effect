# Feature: the codemod declares the errors and deps of `Effect.map` / `Effect.as` operands in the op spec (T-1417)

Source: found by T-1403. Rules and the lint-level scenarios: `ai-plans/bdd/lint/migrate-gen-effect-map-errors.feature.md`. Mirrored in `packages/cli/test/codemod-gen-effect-map-errors.spec.ts`.

```gherkin
Feature: a generator over a mapped fallible op needs no repair

  Background:
    Given a real project with the workspace packages linked, one source file with the op `lookup` (error `Gone`, dep `store`)
    And five generators: `Effect.map(lookup('k'), f)`, `Effect.as(lookup('k'), 1)`, `pipe(lookup('k'), Effect.map(f))`, `lookup('k').pipe(Effect.map(f))` and a two-step data-first pipe
    And a consumer file that compares the errors and deps of every migrated op with the exact expected types in both directions

  # valid
  Scenario: the multi-pass codemod writes the entries and the file type-checks
    When the codemod runs to its fixpoint
    Then there is no error, the text has no `pipe`, no `typeof pipe` and no import from 'effect'
    And tsc reports nothing

  # valid
  Scenario: a second codemod run changes nothing
    Given the file the first run wrote
    When the codemod runs again
    Then the text is the same

  # valid
  Scenario: the repair stage has nothing left to add
    Given the file the codemod wrote (after both runs)
    When the repair stage runs
    Then no round runs and the text is the same
```

Unit tests are generated from this BDD description.
