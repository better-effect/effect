# @better-effect/no-unbounded-capacity

Enforcer rule, backlog batch D (plan row #24, QG-10 guarantee G5, S-sync-12, D-15; task T-962). A channel, topic or semaphore with capacity `Infinity` never applies back pressure: a fast producer fills memory until the process dies, and a semaphore of `Infinity` is no semaphore. A finite number is a decision; `Infinity` is usually a missing one. When the unbounded size is intended (the fan-out is bounded upstream), the author says so in a comment next to it, and the rule stays quiet. The rule is in `strict` only (letter S).

Status of the API: channels, topics and semaphores belong to the sync wave of better-effect (S-sync-12), which core does not ship yet. The rule matches `channel`, `topic` and `semaphore` by import and stays dormant until those exports exist (precedent T-805, T-811). The `concurrency` option key of `all`-style calls (D-15) is part of the opt-in branch. Spec fixtures are text only.

Rule contract:
- Severity `warn` (catalogue row `no-unbounded-capacity`; presets `strict`, `migrate-from-effect`; NOT in `recommended`). Mode `syntax`: no type information, identical on oxlint, ESLint and rslint. Fix kind `none`: the right number is a design choice.
- Message id `unboundedCapacity`, reported on the infinite VALUE expression (the `Infinity` identifier, the member `Number.POSITIVE_INFINITY`, or the string literal `'unbounded'`), not on the whole call. Text (catalogue): "`Infinity` capacity on a channel, topic or semaphore hides a memory risk. Fix: Write a number, or justify `Infinity` in a comment".
- Infinite value: the identifier `Infinity` when it is the unshadowed global (a local binding of that name is not), or the member expression `Number.POSITIVE_INFINITY` with an unshadowed global `Number`; for the concurrency branch also the string literal `'unbounded'`.
- Capacity positions (always on): the `capacity` property of the object-literal first argument of `channel(...)` and `topic(...)`; the first argument of `semaphore(...)`. The callees are imported from a `@better-effect/*` module (aliases and namespace members followed).
- Concurrency position (only with `flagConcurrency: true`): a `concurrency` property of an object-literal argument of any call whose callee is imported from `@better-effect/*` (`all(xs, { concurrency: 'unbounded' })`).
- Justification: a comment (line comment, or a block comment in a file that uses them) that sits on the same line as the infinite value, or that ends on the line directly above the value's line, silences the report. Any text counts; the rule does not read it.
- Options: `{ flagConcurrency?: boolean }`, default constant `DEFAULT_FLAG_CONCURRENCY = false`. No other keys.
- Not reported: finite numbers and non-literal expressions (`capacity: limit`), `channel()` with no options, `Infinity` anywhere else, callees of another library, and, with the default option, every `concurrency` value.

```gherkin
@rule:no-unbounded-capacity @phase3 @catalogue:24 @enforcer
Feature: @better-effect/no-unbounded-capacity

  Background:
    Given the rule "@better-effect/no-unbounded-capacity" is enabled at severity warn
    And the file under lint is "src/sample.ts"
    And the host is any of ESLint 10, oxlint or rslint
    And "channel", "topic" and "semaphore" are imported from "@better-effect/sync"
    And "all" is imported from "@better-effect/core"

  @fix:none @rule:no-unbounded-capacity @phase3 @catalogue:24
  Scenario: a channel with infinite capacity
    Given the source
      """ts
      const events = channel({ capacity: Infinity })
      """
    When the rule runs
    Then it reports unboundedCapacity at 1:36 covering "Infinity"
    And the report has no suggestions

  @fix:none @rule:no-unbounded-capacity @phase3 @catalogue:24
  Scenario: a topic with infinite capacity
    Given the source
      """ts
      const feed = topic({ name: 'prices', capacity: Infinity })
      """
    When the rule runs
    Then it reports unboundedCapacity at 1:48 covering "Infinity"

  @fix:none @rule:no-unbounded-capacity @phase3 @catalogue:24
  Scenario: a semaphore with POSITIVE_INFINITY
    Given the source
      """ts
      const gate = semaphore(Number.POSITIVE_INFINITY)
      """
    When the rule runs
    Then it reports unboundedCapacity at 1:24 covering "Number.POSITIVE_INFINITY"

  @fix:none @rule:no-unbounded-capacity @phase3 @catalogue:24
  Scenario: finite capacities are valid
    Given the source
      """ts
      const a = channel({ capacity: 100 })
      const b = topic({ capacity: limit })
      const c = semaphore(4)
      const d = channel()
      const e = semaphore(Number.MAX_SAFE_INTEGER)
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-unbounded-capacity @phase3 @catalogue:24
  Scenario: a comment on the same line justifies the value
    Given the source
      """ts
      const gate = semaphore(Infinity) // fan-out is bounded upstream
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-unbounded-capacity @phase3 @catalogue:24
  Scenario: a comment on the line above justifies the value
    Given the source
      """ts
      const events = channel({
        // the producer is rate limited by the broker
        capacity: Infinity,
      })
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-unbounded-capacity @phase3 @catalogue:24
  Scenario: a comment two lines away does not justify the value
    Given the source
      """ts
      // channel for the audit stream
      const audit = channel({
        name: 'audit',
        capacity: Infinity,
      })
      """
    When the rule runs
    Then it reports unboundedCapacity at 4:13 covering "Infinity"

  @fix:none @rule:no-unbounded-capacity @phase3 @catalogue:24
  Scenario: a local binding named Infinity is not the global
    Given the source
      """ts
      function make(Infinity) {
        return channel({ capacity: Infinity })
      }
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-unbounded-capacity @phase3 @catalogue:24
  Scenario: with flagConcurrency an unbounded concurrency option is reported
    Given the rule option { flagConcurrency: true }
    And the source
      """ts
      all(jobs, { concurrency: 'unbounded' })
      all(tasks, { concurrency: Infinity })
      """
    When the rule runs
    Then it reports unboundedCapacity at 1:26 covering "'unbounded'"
    And it reports unboundedCapacity at 2:27 covering "Infinity"

  @fix:none @rule:no-unbounded-capacity @phase3 @catalogue:24
  Scenario: with flagConcurrency a numeric concurrency or a justified one is valid
    Given the rule option { flagConcurrency: true }
    And the source
      """ts
      all(jobs, { concurrency: 8 })
      all(tasks, { concurrency: 'unbounded' }) // the list has three items
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-unbounded-capacity @phase3 @catalogue:24
  Scenario: by default the concurrency option is not checked
    Given the source
      """ts
      all(jobs, { concurrency: 'unbounded' })
      all(tasks, { concurrency: Infinity })
      """
    When the rule runs
    Then it reports nothing
    And the capacity positions of channel, topic and semaphore stay checked

  @fix:none @rule:no-unbounded-capacity @phase3 @catalogue:24
  Scenario: a channel of another library is valid
    Given "channel" is imported from "some-queue-lib"
    And the source
      """ts
      const q = channel({ capacity: Infinity })
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-unbounded-capacity @phase3 @catalogue:24
  Scenario: a capacity key of a call that is not channel or topic is not checked
    Given the source
      """ts
      const m = memo(load, { capacity: Infinity })
      """
    When the rule runs
    Then it reports nothing
    And only channel, topic and semaphore have a capacity position in this rule

  @fix:none @rule:no-unbounded-capacity @phase3 @catalogue:24
  Scenario: an invalid option value is rejected by the schema
    Given the rule option { flagConcurrency: 'yes' }
    When the rule is configured
    Then the host reports a configuration error for the rule schema
    And the unknown key { flagCapacity: true } is rejected the same way

  @fix:none @rule:no-unbounded-capacity @phase3 @catalogue:24
  Scenario: the same report on a second run of the same source
    Given the source
      """ts
      const mail = channel({ capacity: Infinity, name: 'mail' })
      """
    When the rule runs twice on the same source
    Then both runs report unboundedCapacity at 1:34 covering "Infinity"
    And no fix or suggestion is offered in either run

  @fix:none @rule:no-unbounded-capacity @phase3 @catalogue:24
  Scenario: identical reports on all hosts, no type information
    Given the source
      """ts
      const jobs = topic({ capacity: Infinity })
      """
    When the rule runs on ESLint 10 without a type-aware parser, on oxlint and on rslint
    Then every host reports unboundedCapacity at 1:32 covering "Infinity" with the same message text
    And no host crashes or needs type information
```
