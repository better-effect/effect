# T-1403: the codemod converts generators over a pipeline operand and the output type-checks

Task T-1403 (GAP, found by T-1399). The scenarios are also in the header of `packages/cli/test/codemod-gen-pipe-operand.spec.ts`.

Why: after the multi-pass codemod, `yield* pipe(C, Effect.map(f))` ended as `op<{ errors: ErrorOf<ReturnType<typeof pipe>>; ... }>` with the `pipe` import still in the file, so tsc failed on both. "Type-checks" means `tsc --noEmit -p tsconfig.json` prints nothing and exits 0.

```gherkin
Feature: a generator over a pipeline operand is converted after the pipe rule has unfolded it

  Background:
    Given a real project in a temp directory with a strict tsconfig and the workspace packages linked
    And the real plugin and real ports

  # valid
  Scenario: pipe(Cache.make(...), Effect.map(f)) in a generator becomes a module-level memo like the method form
    Given one generator with `yield* pipe(Cache.make(...), Effect.map(f))` and one with `yield* Cache.make(...).pipe(Effect.map(f))`
    When the codemod runs
    Then each mapped value is declared at module level as `const <name> = ((cache) => ...)(memo(`
    And the output has no `pipe`, no `typeof pipe` and no import from 'effect'
    And the op specs name the mapped function (`ErrorOf<ReturnType<typeof <name>>>`)
    And the output type-checks
    And a second run changes nothing

  # valid
  Scenario: pipelines over an op are unfolded into the op body and leave no pipe import
    Given generators with `yield* pipe(job, Effect.map(f))`, `yield* job.pipe(Effect.map(f))` and a two-step pipeline of each form, over an infallible `job`
    When the codemod runs
    Then each body reads `await use(map(...))`
    And the output has no `pipe` and no import from 'effect'
    And the output type-checks
    And a second run changes nothing

  # valid
  Scenario: a pipeline that recovers by a named handler is typed from the handler
    Given `yield* pipe(fanOut(e), Effect.catchTag('Boom', onBoom))` and the method form
    When the codemod runs
    Then the op spec has the `Exclude<ErrorOf<...>, { readonly name: 'Boom' }>` and `ErrorOf<ReturnType<typeof onBoom>>` entries
    And the output has no `typeof pipe` and the output type-checks
    And a second run changes nothing

  # invalid
  Scenario: a pipeline over an own function is left for the user
    Given `yield* pipe(job, mine)` and `yield* job.pipe(mine)` for an own function `mine`
    When the codemod runs
    Then the generators are left as written
    And the residual lists a `migrate-gen` `fallbackYield` site for each, and a `migrate-pipe` `manualPipeArg` for the data-first one
    And a second run changes nothing

  # valid
  Scenario: a fallible operand declares its error for Effect.map and the output type-checks
    Given `yield* pipe(job, Effect.map(f))` for a `job` that fails with `Error`
    When the codemod runs
    Then the output has no `pipe` and no `typeof pipe`
    And the op spec declares the error of `job` and tsc reports nothing (T-1417)

  # exceptional
  Scenario: a flatMap with a path callback does not break the run
    Given `yield* Effect.flatMap(load(1), handler)` with `handler` an identifier
    When the codemod runs
    Then the run reports no error and writes no `typeof flatMap`

Unit tests are generated from this BDD description.
```
