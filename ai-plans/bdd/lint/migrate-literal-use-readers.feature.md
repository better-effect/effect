Feature: rules that read the op context `use` by name find it under the name the body binds it to (T-1413)
  As the migrate-time, migrate-logging, migrate-cache, migrate-error-handling and migrate-run rules and the handle matcher of require-using
  I want to recognise a `use(...)` call, and to decide whether `use` is still referenced, by the local name the enclosing body's context parameter binds `use` to
  So that a body that aliases the member (`{ use: step }`) or that migrate-gen renamed (`{ use: use2 }`, T-1391) is rewritten like a plain `{ use }` body, instead of being skipped or losing a `use` binding that is still in use

  Background:
    Given op bodies written as `op(...)(async ({ ... }) => { ... })` whose first parameter destructures `use` under some local name
    And an unaliased `{ use }` body, a plain `ctx` parameter and a body without parameters keep their output byte for byte

  Rule migrate-time

  Scenario: a TestClock move awaited through an aliased use becomes a fake clock call
    Given a file with `const clock = fakeClock(...)` and `async ({ use: step }) => { await step(TestClock.adjust('1 second')); }`
    When the rule runs with --fix
    Then the body is `async () => { await clock.advance(1_000); }` (the alias is dropped with its last reference)

  Scenario: the alias stays while the body still calls it
    Given `async ({ use: step }) => { await step(TestClock.setTime(new Date(5))); await step(other); }`
    When the rule runs with --fix
    Then the body is `async ({ use: step }) => { await clock.set(5); await step(other); }`

  Scenario: a move in a nested op that renamed use to use2 is rewritten and the outer use is left alone
    Given an outer op `async ({ use })` that calls `await use(inner)` where `inner` is `async ({ use: use2 }) => { await use2(TestClock.adjust('1 second')); }`
    When the rule runs with --fix
    Then the nested body is `async () => { await clock.advance(1_000); }` and the outer `use` call stays

  Scenario: the outer use inside a nested op that renamed its own is not a mover site (exceptional)
    Given a nested op `async ({ use: use2 })` that calls `await use(TestClock.adjust('1 second'))` of the outer op
    When the rule runs
    Then it reports `fallbackClock` and changes nothing (the outer `use` is not this body's context)

  Scenario: an unaliased use is unchanged (characterization)
    Given `async ({ use }) => { await use(TestClock.adjust('1 second')); }`
    When the rule runs with --fix
    Then the body is `async () => { await clock.advance(1_000); }`

  Rule migrate-logging

  Scenario: a log statement awaited through an aliased use becomes a logger call
    Given `op<{ deps: { stripe: Stripe } }>()(async ({ use: step, deps }) => { await step(Effect.log(...)); })`
    When the rule runs with --fix
    Then the statement is `deps.log.info(...)`, the spec gains `log: MigratedLogger` and the unused alias leaves the destructuring

  Scenario: the alias stays while another statement still calls it
    Given an aliased body that also runs `await step(load)`
    When the rule runs with --fix
    Then `use: step` stays in the destructuring and only the log statement is rewritten

  Scenario: a log statement in a nested op that renamed use to use2 is grouped in that op
    Given a nested op `async ({ use: use2, deps })` with `await use2(Effect.log('hi'))`
    When the rule runs with --fix
    Then the nested body logs through `deps.log` and loses `use: use2`; the outer op is unchanged

  Rule migrate-cache

  Scenario: a cache construction awaited through an aliased use is hoisted
    Given `async ({ use: step }) => { const cache = await step(Cache.make(...)); return cache('a'); }`
    When the rule runs with --fix
    Then the construction becomes a module level `memo(...)` in front of the op and the declaration leaves the body

  Scenario: a cache construction in a nested op that renamed use to use2 is hoisted
    Given a nested op `async ({ use: use2 })` with `const cache = await use2(Cache.make(...))`
    When the rule runs with --fix
    Then the `memo(...)` is hoisted in front of the statement of the outer op body that holds the nested op

  Scenario: a listed memo awaited through an aliased use is the memo itself
    Given `memoExports: ['makeItemCache']` and `await step(makeItemCache)` in a body that aliases use
    When the rule runs with --fix
    Then the expression becomes `makeItemCache`

  Scenario: a construction handed to the outer use inside a nested op is not rewritten in place (invalid)
    Given a nested op `async ({ use: use2 })` that runs `await use(Cache.make(...))` of the outer op
    When the rule runs
    Then nothing is rewritten (a memo would reach the outer `use`, which runs ops)

  Rule migrate-error-handling

  Scenario: exit awaited through an aliased use keeps its declarator for the kind checks
    Given `async ({ use: step }) => { const exit = await step(Effect.exit(x)); if (Exit.isFailure(exit)) report(Cause.squash(exit.cause)); }`
    When the rule runs with --fix
    Then the exit becomes `step(settle(x))` and the checks read `kind`

  Scenario: exit in a nested op that renamed use to use2 reads the declarator the same way
    Given a nested op `async ({ use: use2 })` with the same exit and checks
    When the rule runs with --fix
    Then the exit becomes `use2(settle(x))` and the checks read `kind`

  Rule migrate-run

  Scenario: a provide wrapper handed to an aliased use extends the enclosing op spec
    Given `op('main')(async ({ use: step }) => step(provide(job, { store: () => impl })))`
    When the rule runs with --fix
    Then the enclosing op gains `<{ errors: ...; deps: ... }>` like the unaliased op does

  Scenario: the outer use inside a nested op that renamed its own does not extend the nested spec (exceptional)
    Given a nested op `async ({ use: use2 })` that calls the outer `use(provide(job, { store: () => impl }))`
    When the rule runs with --fix
    Then the wrapper states its own spec and the nested op spec is not changed

  Rule require-using (handle matcher)

  Scenario: a resource acquired through an aliased use must be bound with await using
    Given `async ({ use: step }) => { const dir = await step(resource(makeDir, removeDir)); }`
    When the rule runs with --fix
    Then `const` becomes `await using`

  Scenario: a resource acquired through the outer use inside a nested op that renamed its own is still an acquisition (characterization)
    Given a nested op `async ({ use: use2 })` that binds `const dir = await use(resource(makeDir, removeDir))`
    When the rule runs with --fix
    Then `const` becomes `await using` (the handle leaks whichever `use` made it, so the checker accepts the local name and the literal `use`)

Unit tests are generated from this BDD description.
