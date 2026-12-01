Feature: migrate rules that write into an existing op body call the context members by the names that body binds (T-1402)
  As the migrate-error-handling, migrate-resources and migrate-concurrency rules
  I want every `use(...)` and `fail(...)` they write into an op body that is already there to use the local name the body's context parameter binds the member to
  So that the rewrite stays correct after migrate-gen renamed a nested op's members (`{ use: use2 }`, T-1391) or the user destructured under an alias (`{ use: step }`), instead of calling the outer `use` or a name that does not exist

  Background:
    Given a file that imports `Effect` (and `Cause`, `Fiber` where needed) from `effect`
    And op bodies written as `op(...)(async ({ ... }) => { ... })` whose first parameter destructures `use` (and `fail`) under some local name

  Rule migrate-error-handling

  Scenario: catchCause returned from a body that aliases use and fail calls the aliases
    Given `async ({ use: step, fail: stop }) => { return await step(Effect.catchCause(write, (cause) => { ...; return Effect.fail(new SeedFailed({ cause: error })); })); }`
    When the rule runs with --fix
    Then the statements replace the return and read `await step(settle(write))` and `return stop(new SeedFailed(...))`
    And the word `use` / `fail` is not written anywhere in the body

  Scenario: catchCause inside a nested op that renamed its context to use2 calls use2
    Given an outer op `async ({ use })` that returns a nested op `async ({ use: use2 }) => { return await use2(Effect.catchCause(write, handler)); }`
    When the rule runs with --fix
    Then the nested body reads `await use2(settle(write))` and the outer `use` is not called by the rewrite

  Scenario: a body that aliases use but has no fail while the handler fails gets an op of its own (invalid for inlining)
    Given `async ({ use: step }) => { return await step(Effect.catchCause(write, (cause) => Effect.fail(new SeedFailed({ cause: Cause.squash(cause) })))); }`
    When the rule runs with --fix
    Then the catch becomes an op written as `async ({ use, fail }) => { ... }` inside `step(...)`, whose body calls `use` and `fail` of its own context

  Scenario: a body that keeps its context in one parameter is not inlined (exceptional)
    Given `async (ctx) => { return await ctx.use(Effect.catchCause(write, handler)); }`
    When the rule runs with --fix
    Then the catch becomes an op of its own that destructures `{ use }`, as before

Rule migrate-resources

  Scenario: acquireRelease bound in a body that aliases use writes the resource through the alias
    Given `async ({ use: step }) => { const conn = await step(Effect.acquireRelease(open, release)); return conn.id; }`
    When the rule runs with --fix
    Then the line is `await using conn = await step(resource(open, release));` and later reads of `conn` become `conn.value`

  Scenario: addFinalizer in a nested op that renamed use to use2 writes the finalizer resource through use2
    Given an outer op `async ({ use })` whose nested op `async ({ use: use2 })` registers `await use2(Effect.addFinalizer(cleanup))`
    When the rule runs with --fix
    Then the finalizer line is `await using finalizer = await use2(resource(...))`

  Scenario: a call of the outer use inside a nested op that renamed its own is not a site of the nested op (exceptional)
    Given a nested op `async ({ use: use2 })` that also holds `await use(Effect.acquireRelease(open, release))` of the outer op
    When the rule runs
    Then the nested body does not rewrite that statement (the outer `use` is not its context)

Rule migrate-concurrency

  Scenario: a fork joined in a body that aliases use becomes a scope called through the alias
    Given `async ({ use: step }) => { const child = await step(Effect.forkChild(work)); const out = await step(Fiber.join(child)); return out; }`
    When the rule runs with --fix
    Then the body is `return await step(scope(async (s) => { ... }, { onExit: 'abort' }));`

  Scenario: a fork in a nested op that renamed use to use2 is wrapped through use2
    Given a nested op `async ({ use: use2 })` that forks and interrupts the child
    When the rule runs with --fix
    Then the scope is written as `await use2(scope(...))`

  Scenario: a body without a destructured use keeps the name use (exceptional)
    Given a function whose parameter is not destructured and that calls `await use(Effect.forkChild(work))` through an outer `use`
    When the rule runs with --fix
    Then the scope is written as `await use(scope(...))`, as before

Unit tests are generated from this BDD description.
