# T-1403: a generator waits for a pipeline in a `yield*` operand and never names `pipe` in its op spec

Task T-1403 (GAP, found by T-1399). The scenarios are also in the header of `packages/lint/test/rules/migrate-gen-pipe-operand.spec.ts` (rule `migrate-gen`).

Why: `yield* pipe(job, Effect.map(f))` and `yield* job.pipe(Effect.map(f))` have no query of their own. The op spec was built from the `pipe(...)` call before migrate-pipe unfolded it, so it read `ErrorOf<ReturnType<typeof pipe>>` (or `typeof job.pipe`), and the `pipe` import stayed referenced. The operand is only readable in its unfolded data-first form, so the generator is left for a later pass, once the pipe rule has unfolded the pipeline. A pipeline the pipe rule will never unfold has no rewrite at all. A `yield*` operand holding a flatMap with a path callback made the cache read crash.

```gherkin
Feature: migrate-gen leaves a pipeline operand for the pipe rule

  Background:
    Given a file that imports `Effect` and `pipe` from 'effect'
    And an op `job` and an own function `mine`

  # valid
  Scenario: a data-first pipe operand is left for a later pass
    Given `yield* pipe(job, Effect.map(f))`, also with two steps and also as `const n = yield* ...`
    When migrate-gen runs with --fix
    Then the generator reports `pendingInner` and nothing is rewritten

  # valid
  Scenario: a method pipe operand is left for a later pass
    Given `yield* job.pipe(Effect.map(f))`, also with two steps and with a call as receiver (`load(1).pipe(...)`)
    When migrate-gen runs with --fix
    Then the generator reports `pendingInner` and nothing is rewritten

  # valid
  Scenario: a pipeline nested in a combinator operand is left for a later pass
    Given `yield* Effect.all([pipe(job, Effect.map(f)), job])`
    When migrate-gen runs with --fix
    Then the generator reports `pendingInner` and nothing is rewritten

  # valid
  Scenario: the unfolded form is converted and no spec entry names `pipe`
    Given `yield* Effect.map(job, f)` and `yield* Effect.catchTag(job, 'Boom', onBoom)`, which is what the pipe rule leaves
    When migrate-gen runs with --fix
    Then the op is written, the recover entries are typed from `job` and `onBoom`, and the text has no `pipe`

  # valid
  Scenario: a pipeline that is not a yield operand does not hold the generator back
    Given `const f = pipe(job, Effect.map(g)); return yield* f` and `yield* Effect.sync(() => pipe(1, add))`
    When migrate-gen runs with --fix
    Then the generator is converted as before

  # invalid
  Scenario: a pipeline the pipe rule will not unfold has no rewrite
    Given `yield* pipe(job, mine)`, `yield* job.pipe(mine)` and `yield* pipe(job, ...steps)`
    When migrate-gen runs with --fix
    Then the generator reports `fallbackYield` for the operand and nothing is rewritten

  # exceptional
  Scenario: a flatMap with a path callback does not break the rule
    Given `yield* Effect.flatMap(load(1), handler)` with `handler` an identifier
    When migrate-gen runs with --fix
    Then the rule does not throw and the generator is converted with no entry for the call

Unit tests are generated from this BDD description.
```
