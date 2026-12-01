# @better-effect/no-unbounded-repeat

Enforcer rule, backlog batch D (plan row #23, QG-10 guarantee G3, S-schedule-09, S-schedule-11, D-s2-05; task T-960). `repeat` runs an op again after each ok value. With no `times`, no `until` and no `while`, nothing in the options ends it: only an abort signal can, so a repeat that is run without a signal is a loop that never ends and that the caller cannot stop. A bound in the options, or a signal given to `run`, makes the end explicit.

Status of the API: `retry` exists in `@better-effect/schedule` (`packages/schedule/src/retry.ts`); `repeat` is a later wave. The rule matches `repeat` by its import and stays dormant until the export exists (precedent T-805, T-811). Spec fixtures are text only.

Rule contract:
- Severity `warn` (catalogue row `no-unbounded-repeat`; presets `recommended`, `strict`, `migrate-from-effect`). Mode `syntax`: no type information, identical on oxlint, ESLint and rslint. Fix kind `none`: the right bound depends on the use.
- Message id `unboundedRepeat`, reported on the `repeat(...)` call expression (start at the callee). Text (catalogue): "`repeat` has no `times` and no `until`, so only the signal can end it. Fix: Add a bound, or run it with a signal". (The text names `times` and `until`; a `while` key also counts as a bound, see below.)
- Recognised call: the callee is `repeat` imported from a `@better-effect/*` module (aliases and namespace members followed), anywhere in the file. Flagged when the second argument is missing, or is an object literal with none of the properties `times`, `until`, `while` (plain key, string-literal key or shorthand) and no spread element. The list is the exported constant `REPEAT_BOUND_KEYS = ['times', 'until', 'while']`.
- Exempt by signal: the call is the first argument of a call of `run` imported from `@better-effect/core` (aliases and namespace members followed) whose third argument is an object literal with a `signal` property (plain, string-literal or shorthand), or whose third argument is not an object literal (identifier, call, spread: the options cannot be seen, so the signal is assumed). A `run` with no third argument, or with an object literal that has no `signal`, does not exempt.
- Not reported: an options argument that is not an object literal, an object literal with a spread, a bound key with any value, `repeat` of another library or a local function of that name. A repeat inside an op body that is run through `use` is not exempt: the rule cannot see the signal of the outer run.
- No options.

```gherkin
@rule:no-unbounded-repeat @phase3 @catalogue:23 @enforcer
Feature: @better-effect/no-unbounded-repeat

  Background:
    Given the rule "@better-effect/no-unbounded-repeat" is enabled at severity warn
    And the file under lint is "src/sample.ts"
    And the host is any of ESLint 10, oxlint or rslint
    And "repeat" is imported from "@better-effect/schedule"
    And "run" and "op" are imported from "@better-effect/core"

  @fix:none @rule:no-unbounded-repeat @phase3 @catalogue:23
  Scenario: repeat without options and with a delay only
    Given the source
      """ts
      const a = repeat(poll)
      const b = repeat(poll, { delay: 1_000 })
      """
    When the rule runs
    Then it reports unboundedRepeat at 1:11 covering "repeat(poll)"
    And it reports unboundedRepeat at 2:11 covering "repeat(poll, { delay: 1_000 })"
    And the reports have no suggestions

  @fix:none @rule:no-unbounded-repeat @phase3 @catalogue:23
  Scenario: times, until or while bound the repeat
    Given the source
      """ts
      repeat(poll, { times: 5 })
      repeat(poll, { until: (v) => v.done })
      repeat(poll, { while: (v) => !v.done, delay: 500 })
      repeat(poll, { 'times': 3 })
      repeat(poll, { times })
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-unbounded-repeat @phase3 @catalogue:23
  Scenario: a signal stated in the run options ends the repeat
    Given the source
      """ts
      run(repeat(poll, { delay: 1_000 }), deps, { signal })
      run(repeat(poll), deps, { signal: controller.signal })
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-unbounded-repeat @phase3 @catalogue:23
  Scenario: run without a third argument or without a signal does not exempt
    Given the source
      """ts
      run(repeat(poll, { delay: 1_000 }), deps)
      run(repeat(tick), deps, { clock })
      """
    When the rule runs
    Then it reports unboundedRepeat at 1:5 covering "repeat(poll, { delay: 1_000 })"
    And it reports unboundedRepeat at 2:5 covering "repeat(tick)"

  @fix:none @rule:no-unbounded-repeat @phase3 @catalogue:23
  Scenario: run options that are not an object literal are given the benefit of the doubt
    Given the source
      """ts
      run(repeat(poll), deps, options)
      run(repeat(tick), deps, { ...base })
      """
    When the rule runs
    Then it reports nothing
    And the second case is an object literal with a spread, whose keys cannot be listed

  @fix:none @rule:no-unbounded-repeat @phase3 @catalogue:23
  Scenario: a repeat that is not the first argument of run is not exempt
    Given the source
      """ts
      run(main, deps, { signal: repeat(poll) })
      """
    When the rule runs
    Then it reports unboundedRepeat at 1:27 covering "repeat(poll)"

  @fix:none @rule:no-unbounded-repeat @phase3 @catalogue:23
  Scenario: a repeat inside an op body is not exempt, the outer signal is invisible
    Given the source
      """ts
      op()(async ({ use }) => {
        await use(repeat(heartbeat, { delay: 5_000 }))
      })
      """
    When the rule runs
    Then it reports unboundedRepeat at 2:13 covering "repeat(heartbeat, { delay: 5_000 })"

  @fix:none @rule:no-unbounded-repeat @phase3 @catalogue:23
  Scenario: options held in a variable or containing a spread are not inspected
    Given the source
      """ts
      repeat(poll, options)
      repeat(poll, { delay: 1_000, ...bounds })
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-unbounded-repeat @phase3 @catalogue:23
  Scenario: repeat reached through an alias is followed
    Given "repeat" is imported as "again" from "@better-effect/schedule"
    And the source
      """ts
      again(poll, { delay: 250 })
      """
    When the rule runs
    Then it reports unboundedRepeat at 1:1 covering "again(poll, { delay: 250 })"

  @fix:none @rule:no-unbounded-repeat @phase3 @catalogue:23
  Scenario: a repeat function of another library is valid
    Given "repeat" is imported from "some-lib"
    And the source
      """ts
      repeat(poll)
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-unbounded-repeat @phase3 @catalogue:23
  Scenario: the rule takes no options
    Given the rule option { max: 3 }
    When the rule is configured
    Then the host reports a configuration error for the rule schema

  @fix:none @rule:no-unbounded-repeat @phase3 @catalogue:23
  Scenario: the same report on a second run of the same source
    Given the source
      """ts
      repeat(sync, { delay: 60_000 })
      """
    When the rule runs twice on the same source
    Then both runs report unboundedRepeat at 1:1 covering "repeat(sync, { delay: 60_000 })"
    And no fix or suggestion is offered in either run

  @fix:none @rule:no-unbounded-repeat @phase3 @catalogue:23
  Scenario: identical reports on all hosts, no type information
    Given the source
      """ts
      repeat(flush)
      """
    When the rule runs on ESLint 10 without a type-aware parser, on oxlint and on rslint
    Then every host reports unboundedRepeat at 1:1 covering "repeat(flush)" with the same message text
    And no host crashes or needs type information
```
