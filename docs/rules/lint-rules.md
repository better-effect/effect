---
title: Lint rules
---

This page lists the 108 rules of the better-effect lint catalogue. It is generated from that catalogue, so do not edit it by hand: run `node tools/scripts/render-rules-page.ts --write`.

Run a preset with every warning counted, as shown. Never pass `--quiet`: it hides the rules that report as warnings, so a run can pass with checks switched off.

The test files of this repository also run eight `jest/*` rules on `@rstest/core` tests: `jest/` is the name of the lint plugin, not of the test runner.

```sh
eslint --max-warnings 0 .
oxlint --max-warnings 0 .
rslint --max-warnings 0 .
```

## airlock-at-edges

Severity: error. Autofix: none. Presets: none.

- `airlock(...)` is called outside the border folders (`{{borders}}`), so throwing third-party code is turned into typed failures in the wrong place
  - Fix: move the call into a file under `{{borders}}`, export the op from there and import it where it is used
- `airlock(...)` cannot be judged here: the border folder of this project is unknown because `{{config}}` {{reason}}
  - Fix: make `{{config}}` valid JSON (comments are allowed) or name the border folder in the `airlockDirs` option of this rule

## await-thenable

Severity: error. Autofix: none. Presets: typed. A configured third-party rule.

- An `await` is applied to a value that is not a promise (an op is a function)
  - Fix: Remove the `await`; inside an op write `await use(op)`, at the edge `await run(op, deps)`

## consistent-type-assertions

Severity: error. Autofix: none. Presets: none. A configured third-party rule.

- A type assertion overrides what the compiler knows about a value, so a wrong shape is not caught
  - Fix: Check the shape at run time with a type guard, or write satisfies or a type annotation; as const stays allowed.

## consistent-type-imports

Severity: error. Autofix: applied by `--fix`. Presets: recommended, strict, migrate-from-effect. A configured third-party rule.

- A name used only as a type is imported as a value, so the import is not erased
  - Fix: Write a top-level `import type { Name }` statement; with ESLint, register the typescript-eslint plugin for `.ts` files

## core-mcwa-only

Severity: error. Autofix: none. Presets: none.

- `{{name}}` is a global that is not in the WinterTC Minimum Common Web API, so core would fail on runtimes that lack it
  - Fix: use the listed web API, or move the code out of core
- `{{source}}` is a Node module, which core must not import
  - Fix: use a web API, or move the code out of core

## explicit-return-type

Severity: warn. Autofix: editor suggestion. Presets: recommended, strict, migrate-from-effect.

- An exported function has no declared return type
  - Fix: Declare the return type of this exported function
- The return type is inferred only
  - Fix: Add the inferred return type

## explicit-scope-exit

Severity: error. Autofix: editor suggestion. Presets: recommended, strict, migrate-from-effect.

- A `scope(...)` call does not state how it ends its children, so that is a silent default
  - Fix: Pass `scope(fn, { onExit: 'abort' })` (aborts children still running, then waits, like Effect) or `scope(fn, { onExit: 'join' })` (waits for them)
- This scope aborts the children still running when its body returns, then waits for them
  - Fix: State `scope(fn, { onExit: 'abort' })`
- This scope waits for the children still running when its body returns
  - Fix: State `scope(fn, { onExit: 'join' })`

## forward-signal

Severity: error. Autofix: applied by `--fix`. Presets: recommended, strict, migrate-from-effect.

- This call can be cancelled but the run signal is not passed, so cancelling will not stop it
  - Fix: Add `{ signal }` to the call options (options go last)
- The run signal is not passed
  - Fix: Pass the run signal in the call options
- `{{controller}}.signal` is not linked to the run signal, so cancelling the op does not stop this work
  - Fix: Replace `{{controller}}.signal` with `AbortSignal.any([{{run}}, {{controller}}.signal])`

## kernel-boundary

Severity: error. Autofix: none. Presets: none.

- a `catch` clause is raw control flow that only `@better-effect/kernel` may use (DL-191 reason a)
  - Fix: read the outcome with `settle`, or with `settleSync` for a synchronous call, recover with `recover` or `orElse`, or put the throwing third-party call behind an `airlock` in `src/airlocks/`
- `.{{name}}(handler)` installs a raw rejection handler, which only `@better-effect/kernel` may do (DL-191 reason e)
  - Fix: remove the handler, pass the call that returns the promise to `airlock` in `src/airlocks/`, and map its error in the `classify` option
- `{{name}}` builds the cancellation graph, which only `@better-effect/kernel` may do (DL-191 reason b)
  - Fix: use `ctx.signal`, or bound the work with `timeout`
- `{{name}}` uses a host scheduler, which only `@better-effect/kernel` may do (DL-191 reason c)
  - Fix: use `ctx.sleep`, `yieldNow` or `timeout`, so that the clock can be replaced in tests

## loop-checks-signal

Severity: warn. Autofix: editor suggestion. Presets: recommended, strict, migrate-from-effect.

- A loop in an op never awaits and never checks the signal, so a cancel cannot interrupt it
  - Fix: Add `signal.throwIfAborted()` in the loop body, or `await yieldNow()` in a long CPU loop
- Check the run signal at the start of each pass
  - Fix: Add `<signal>.throwIfAborted();` as the first statement of the loop body

## max-wrapper-depth

Severity: error. Autofix: editor suggestion. Presets: recommended, strict, migrate-from-effect.

- Wrappers are nested {{depth}} deep, more than the limit of {{max}}
  - Fix: name the inner step as a constant, then wrap that constant
- The inner wrappers can be a constant of their own
  - Fix: move them into `const {{name}}` and wrap that constant

## migrate-cache

Severity: error. Autofix: applied by `--fix`. Presets: migrate-from-effect.

- Effect's cache object becomes a memoised factory
  - Fix: Use `memo(factory, { key, ttl, capacity })`; the TTL reads a Result (`result.kind`), not an Exit; see `#cache-memo`
- A cache made inside an op is built again on every run
  - Fix: Create it once at module level and read it in the op; if it needs a value of the op, build it in a `wire` factory by hand; see `#cache-memo`
- `Cache.get` is a call of the memoised function
  - Fix: Call `cache(key)`; see `#cache-memo`
- Cache maintenance is a member of the memoised function
  - Fix: Call `cache.invalidate(key)` or `cache.clear()`; see `#cache-memo`
- This TTL reads more than the Result of the load
  - Fix: Write `ttl: (result, key) => ms` by hand using `result.kind`, `result.value` or `result.error`; see `#cache-memo`
- `set` and `refresh` have no counterpart on `memo`
  - Fix: Call `invalidate(key)` and then the memoised function, or drop the call; see `#cache-memo`
- This cache construction has a shape without an automatic rewrite
  - Fix: Write `memo(factory, { key, ttl, capacity })` by hand; see `#cache-memo`

## migrate-combinators

Severity: error. Autofix: applied by `--fix`. Presets: migrate-from-effect.

- This Effect combinator has a direct counterpart
  - Fix: Use the data-first function (`map`, `tap`, `provide`, `orElse`); see `#combinators`
- A callback that returns an effect becomes an op body
  - Fix: Write `op<Spec>('name')(async ({ use, fail }) => { ... })` with `await use(...)`; see `#combinators`
- A standalone value, failure or defect is an op
  - Fix: Write `op('name')(async ({ fail }) => fail(e))` or `op('name')(async () => { throw e; })`; see `#combinators`
- `flip` has no core counterpart
  - Fix: Import the generated `flip` helper; see `#flip`
- This combinator has a shape without an automatic rewrite
  - Fix: Write an op body with `use` by hand; see `#combinators`
- An argument still holds an Effect call that another migration rule rewrites first
  - Fix: Keep this call as it is, because the inner rule converts it first, then run this rule again

## migrate-concurrency

Severity: error. Autofix: applied by `--fix`. Presets: migrate-from-effect.

- Effect runs this one at a time unless told otherwise, while `all` is concurrent by default
  - Fix: Pass `concurrency` explicitly, where `1` keeps the old behaviour; see `#concurrency`
- Effect's `race` returns the first success, which is `any` here, while our `race` returns the first to settle
  - Fix: Use `any([...])`; see `#concurrency`
- `timeout` takes milliseconds and waits for the aborted operation to stop
  - Fix: Pass a number and, for a fallback, `{ orElse }`; see `#timeout`
- A forked fiber is a child of a `scope`
  - Fix: Spawn it with `s.spawn` inside `scope(..., { onExit: 'abort' })`; see `#concurrency`
- The `orElse` fallback is not a plain value
  - Fix: Rewrite it by hand as `() => value` or an op; see `#timeout`
- This timeout has a shape without an automatic rewrite
  - Fix: Write `timeout(op, ms, { orElse })` by hand with the duration in milliseconds; see `#timeout`
- The fiber escapes this block (stored, returned or passed on)
  - Fix: Write the child with `scope` and `s.spawn` yourself; see `#concurrency`
- This option has no direct counterpart
  - Fix: Write the concurrency by hand, because `allSettled` has a different result shape; see `#concurrency`
- An argument still holds an Effect call that another migration rule rewrites first
  - Fix: Keep this call as it is, because the inner rule converts it first, then run this rule again

## migrate-error-handling

Severity: error. Autofix: applied by `--fix`. Presets: migrate-from-effect.

- Effect's error combinator has a direct counterpart
  - Fix: Use `recover`, `orElse`, `mapError` or `asResult`; see `#error-handling`
- An Effect fallback has a direct better-effect form
  - Fix: Replace it with `orElse`; see `#error-handling`
- An Effect error mapping has a direct better-effect form
  - Fix: Replace it with `mapError`; see `#error-handling`
- An Effect either has a direct better-effect form
  - Fix: Replace it with `asResult`; see `#error-handling`
- A handler that fails again needs an op
  - Fix: Return a failing op from the handler; see `#error-handling`
- Effect's cause handler becomes a settle body
  - Fix: Use `use(settle(op))`, then branch on `kind` (`ok`, `failure`, `defect`, `aborted`); see `#compensation-settle`
- `Effect.exit` is `settle`
  - Fix: Use `use(settle(op))` and read `kind`; see `#error-handling`
- `catchIf` is a handler that fails again when the predicate is false
  - Fix: Write `orElse` with that branch; see `#error-handling`
- This use of the exit value has no automatic rewrite
  - Fix: Switch on `kind` (`ok`, `failure`, `defect`, `aborted`) instead; see `#error-handling`
- This handler reads the cause structure, which is flat here
  - Fix: Switch on `kind` of the result and read `error`, `defect`, `reason` or `errors` yourself; see `#compensation-settle`
- Rendering a thrown value as text needs no cause
  - Fix: Write `x instanceof Error ? x.stack ?? x.message : String(x)` (⚑ S4-08, default a); see `#error-handling`
- A cause has no counterpart here
  - Fix: Read the thrown value from the `defect` member of `settle(op)` and write the text by hand, or move the code that builds the value out of the call so it can be read twice; see `#error-handling`
- An argument still holds an Effect call that another migration rule rewrites first
  - Fix: Keep this call as it is, because the inner rule converts it first, then run this rule again

## migrate-gen

Severity: error. Autofix: applied by `--fix`. Presets: migrate-from-effect.

- A generator is an Effect-style op body
  - Fix: Write `op<Spec>('name')(async ({ use }) => ...)` with `await use(...)`, a named `Effect.fn` keeps its span string as the op name; see `#generators`
- This generator only runs synchronously and has no async step
  - Fix: Write a plain function that throws the tagged error; see `#generators`
- The Effect type has a counterpart
  - Fix: Use `Op<A, E, R>`, `ValueOf`, `ErrorOf` or `Deps`; see `#generators`
- The spec is written with type queries
  - Fix: Replace the type queries with the resolved types
- This `yield` position has no automatic rewrite
  - Fix: Write `await use(x)` by hand; see `#generators`
- This generator call has extra arguments or options with no automatic rewrite
  - Fix: Convert the generator by hand and apply the extra step to the resulting op; see `#generators`
- An inner generator or pipeline is not converted yet
  - Fix: Keep this call as it is, because the inner one is rewritten first, then run this rule again
- The spec of this op depends on a callee that is not an op yet
  - Fix: Convert the callee first (or add its error type), then run this rule again; see `#generators`
- The op context destructures a member the body never reads, or a member that hides a name of an enclosing scope
  - Fix: Drop the members the body never reads, and give a member that hides an outer name (a nested op inside an op) a fresh name such as `use2`; see `#generators`

## migrate-imports

Severity: error. Autofix: applied by `--fix`. Presets: migrate-from-effect.

- A better-effect name is used but not imported
  - Fix: Import `{{name}}` from `{{source}}`
- The effect import `{{name}}` has no references left
  - Fix: Remove the specifier
- `{{api}}` has no automatic migration
  - Fix: Rewrite it by hand; see the guide section `#{{anchor}}`
- `{{api}}` has no automatic migration
  - Fix: Rewrite it by hand: build one module-level `wire(map)` and run each op with `run(op, deps)` over the deps it builds (DL-221); see the guide section `#runtime-lazy`
- The effect module `{{module}}` has no automatic path ({{fate}})
  - Fix: Rewrite it by hand; see `#not-yet-covered`
- A default import of effect cannot be migrated automatically
  - Fix: Rewrite it by hand; see `#imports`
- A re-export from effect cannot be migrated automatically
  - Fix: Write the re-export from the better-effect package by hand; see `#imports`
- The name `{{name}}` is retired and has no better-effect import
  - Fix: Use `run`, an inline `airlock` or `wire` instead; see `#imports`

## migrate-logging

Severity: error. Autofix: applied by `--fix`. Presets: migrate-from-effect.

- Effect's logger is an ambient service
  - Fix: Use the declared dependency `deps.log.info(message, fields)` of type `MigratedLogger`; see `#logging`
- A custom Effect logger is a factory entry
  - Fix: Use `{ log: () => logger }` as the factory entry, where `logger` implements `MigratedLogger`; see `#logging`
- Log annotations are attributes of a child logger
  - Fix: Use `deps.log.child({ ... })` provided to the body; see `#logging`
- This logger reads more than the message
  - Fix: Write a `MigratedLogger` by hand, one method per level; see `#logging`
- Log spans and computed annotations have no counterpart
  - Fix: Use `traced('name', op)` for spans or `deps.log.child(attributes)` by hand; see `#logging`
- This log call has a shape with no automatic rewrite
  - Fix: Write `deps.log.info(message)` by hand; see `#logging`
- An argument still holds an Effect call that another migration rule rewrites first
  - Fix: Keep this call as it is, because the inner rule converts it first, then run this rule again

## migrate-pipe

Severity: error. Autofix: applied by `--fix`. Presets: migrate-from-effect.

- A pipe chain has a direct form as nested data-first calls
  - Fix: Write this pipeline as nested data-first calls; see `#pipe`
- This pipeline argument is not an Effect member and cannot be nested
  - Fix: Rewrite it by hand; see `#pipe`
- This pipeline shape (spread or optional call) cannot be rewritten
  - Fix: Rewrite it by hand; see `#pipe`

## migrate-promise-interop

Severity: error. Autofix: applied by `--fix`. Presets: migrate-from-effect.

- Effect's promise lifters have no counterpart
  - Fix: Wrap the call once in an inline `airlock({ classify, retryOnError: false })` that names the failure; see `#promise-interop`
- Effect.callback is replaced by a Promise executor inside an airlock
  - Fix: Call `resolve` or `reject` and classify tagged failures; see `#promise-interop`
- The cancellation signal is not passed to `{{name}}`
  - Fix: Add `{ signal }` to the call, and take `signal` in the callback, to cancel the real request; see `#promise-interop`
- `resume` receives an effect that is not a plain succeed, fail or die
  - Fix: Call `resolve` with the value yourself inside the executor; see `#promise-interop`
- The catch mapping returns an effect, but `classify` must return an error value
  - Fix: Return the error object itself; see `#promise-interop`
- The callback returns a finalizer that is not `Effect.sync`
  - Fix: Add an abort listener on the signal by hand; see `#promise-interop`

## migrate-resources

Severity: error. Autofix: applied by `--fix`. Presets: migrate-from-effect.

- Acquire and release of Effect have a counterpart
  - Fix: Write `await using x = await use(resource(acquire, release))` and read the value as `x.value`; see `#resources`
- A finalizer of Effect has no counterpart
  - Fix: Write `try { ... } finally { await use(shield(cleanup)); }`; see `#resources`
- A scope finalizer has no counterpart
  - Fix: Put a resource with a no-op acquire in its place: `await using f = await use(resource(op('name')(async () => undefined), release))`; see `#resources`
- A scope is the body of an op
  - Fix: Drop `Effect.scoped`, because `await using` releases at the end of the body; see `#resources`
- `release` receives only the value, never the exit
  - Fix: Check the `kind` of the `Result` inside the using code (`ok`, `failure`, `defect`, `aborted`) and release by value; see `#resources`
- The release is not a function literal, so its effect cannot be seen
  - Fix: Write `resource(acquire, (x) => { ... })` with a plain or async body; see `#resources`
- This resource call has a shape with no automatic rewrite
  - Fix: Write `await using x = await use(resource(acquire, release))` by hand; see `#resources`
- An argument still holds an Effect call that another migration rule rewrites first
  - Fix: Keep this call as it is, because the inner rule converts it first, then run this rule again

## migrate-run

Severity: error. Autofix: applied by `--fix`. Presets: migrate-from-effect.

- Effect's runner rejects on failure, while `run` never rejects
  - Fix: Write `unwrap(await run(op, deps))` where the caller relied on the rejection, or switch on the result kind; see `#running`
- The exit value of Effect is a cause tree, while `run` returns a flat result read by `kind`
  - Fix: Use `run` and switch on `kind` (`ok`, `failure`, `defect`, `aborted`); see `#running`
- A factory map is not a deps object
  - Fix: Create the deps with `wire(map)` and run the op with them; see `#running`
- `run` takes the deps as its second argument
  - Fix: Write `run(op, deps)` instead of providing them with `Effect.provide`; see `#running`
- The operand of the synchronous runner is already a plain function
  - Fix: Call it directly; see `#running`
- This use of the exit value has no automatic rewrite
  - Fix: Switch on `kind` (`ok`, `failure`, `defect`, `aborted`) instead; see `#running`
- The flipped failure is not awaited where it is run, so no failure read can be written
  - Fix: Write `await run(op, {})` and read `error` when `kind` is `'failure'` yourself; see `#running`
- An op is async and cannot be run synchronously
  - Fix: Make the caller async and write `unwrap(await run(op, {}))`, or, when the operand is a plain function, call it directly; see `#running`
- `run` has no background fork
  - Fix: Run inside `scope` with `s.spawn` or await `run(...)`; see `#running`
- The operand is still an `Effect.gen`
  - Fix: Keep this call as it is, because `migrate-gen` converts the operand first, then run this rule again

## migrate-schedule

Severity: error. Autofix: applied by `--fix`. Presets: migrate-from-effect.

- Effect's schedule options map to explicit `retry` options
  - Fix: Write `times`, `delay` or `policy`, and `retryOnError`; see `#retry`
- A retry around a deadline needs the `idempotent` mark
  - Fix: Check that the call is safe to repeat, or remove the retry; see `#retry`
- Effect's `repeat` options map to `repeat(op, { times, delay })`
  - Fix: Write the count and the wait explicitly; see `#retry`
- A fake error forces this retry
  - Fix: Use `retryIf` on the value and delete the fake error; see `#retry-on-value`
- The check retries through an error
  - Fix: Rewrite the check into `retryIf` on the value
- This schedule has no `retry` counterpart yet
  - Fix: Write `times`, `delay` or a `policy` function by hand; see `#retry`
- This duration is not a constant
  - Fix: Pass the number of milliseconds, computed by hand; see `#retry`

## migrate-schema

Severity: error. Autofix: applied by `--fix`. Presets: migrate-from-effect.

- An Effect struct schema has a direct counterpart
  - Fix: Write `z.object({ ... })` from `zod/mini`; see `#rule-migrate-schema`
- An Effect string schema has a direct counterpart
  - Fix: Write `z.string()`; see `#rule-migrate-schema`
- An optional key is an optional schema in the shape
  - Fix: Write `z.optional(schema)`; see `#rule-migrate-schema`
- A custom message is the `error` parameter of the schema
  - Fix: Write `z.string({ error: 'message' })`, or `z.object(shape, { error: 'message' })`; see `#rule-migrate-schema`
- A message for a missing key is an `error` callback that looks at the input
  - Fix: Write `z.string({ error: (issue) => (issue.input === undefined ? 'missing key message' : 'type message') })`, or `z.string({ error: 'text' })` when both messages are the same; see `#rule-migrate-schema`
- This annotation has no counterpart
  - Fix: Keep the text in a comment, or write the schema by hand; see `#rule-migrate-schema`
- A non-empty check is a minimum length of one
  - Fix: Write `z.minLength(1, { error: 'message' })`; see `#rule-migrate-schema`
- A filter that returns `true` or a message is a refinement
  - Fix: Write `z.refine<T>(test, { error: 'message' })`; see `#rule-migrate-schema`
- A filter that returns `true` or a message, written as a block or with a computed message, is a custom check
  - Fix: Write `z.check<T>((ctx) => { ... ctx.issues.push({ code: 'custom', input: ctx.value, message, continue: true }) })`, with the function kept as it is; see `#rule-migrate-schema`
- This filter builds its message at run time
  - Fix: Write a `z.check` that pushes the issue by hand; see `#rule-migrate-schema`
- A filter that returns `true` or a message is a refinement; this one can throw, and a throw now ends the decode as a defect, not an issue
  - Fix: Write `z.refine<T>(test, { error: 'message' })`; a value the check rejects is an issue, and an exception it throws still propagates as a defect; see `#rule-migrate-schema`
- A filter that returns `true` or a message, written as a block or with a computed message, is a custom check; this one can throw, and a throw now ends the decode as a defect, not an issue
  - Fix: Write `z.check<T>((ctx) => { ... ctx.issues.push({ code: 'custom', input: ctx.value, message, continue: true }) })`, with the function kept as it is; an exception it throws still propagates as a defect; see `#rule-migrate-schema`
- This filter builds its message at run time and can throw; a throw now ends the decode as a defect, not an issue
  - Fix: Write a `z.check` that pushes an issue for each value the function rejects; an exception it throws still propagates as a defect; see `#rule-migrate-schema`
- The decoded and encoded types come from the zod types
  - Fix: Write `z.infer<typeof S>` and `z.input<typeof S>`; see `#rule-migrate-schema`
- Decoding unknown input is an op that fails with `ParseError`
  - Fix: Write `decode(schema)(input)` from `@better-effect/schema`; see `#rule-migrate-schema`
- A parse that throws has no counterpart
  - Fix: Write `decode(schema)(input)` inside an op, then handle `ParseError`; see `#rule-migrate-schema`
- The schema error is `ParseError`
  - Fix: Write `ParseError` from `@better-effect/schema`; see `#rule-migrate-schema`
- The parse error carries a flat list `issues`
  - Fix: Read `error.issues`; see `#rule-migrate-schema`
- The standard-schema formatter is not needed, the issues are already flat
  - Fix: Delete the formatter; see `#rule-migrate-schema`
- The first issue message is read from `issues` directly
  - Fix: Write `error.issues[0]?.message`; see `#rule-migrate-schema`
- Formatting the whole issue list can expose the rejected input
  - Fix: Write `formatIssues(error.issues, { includeInput: true })` and check that the input is not secret; see `#rule-migrate-schema`
- This formatter is used as a value
  - Fix: Call `formatIssues(issues)` by hand; see `#rule-migrate-schema`
- A transformation, class, brand or tagged struct has no automatic rewrite
  - Fix: Write a `z.codec` or keep a stub, and read the report entry; see `#rule-migrate-schema`

## migrate-services

Severity: error. Autofix: applied by `--fix`. Presets: migrate-from-effect.

- A service class is a plain interface in the deps object
  - Fix: Declare an interface and read it as `deps.<key>`; see `#services-wire`
- The static layer becomes a factory entry
  - Fix: Write an exported map entry `{ key: factory }` for `wire`; see `#services-wire`
- A layer becomes a factory entry
  - Fix: Write `{ key: () => value }` and pass the map to `wire`; see `#services-wire`
- Merged layers are merged factory maps
  - Fix: Put the maps into one object with spreads; see `#services-wire`
- The service named as the R of an effect type is a key of the deps object
  - Fix: Write `{ <key>: X }` and import `X` as a type; see `#services-wire`
- A `Layer.Layer<X>` return type is the factory map of the entry
  - Fix: Write `{ <key>: () => X }`; see `#services-wire`
- A `Layer.Layer<X, E>` return type has no factory map counterpart, because the error comes from the factory
  - Fix: Drop the annotation and let the type be inferred; see `#services-wire`
- A `Layer.Layer<...>` parameter holds a factory map now, and a map has no error or requirement arguments
  - Fix: Write `Record<string, (deps: never) => unknown>` as the parameter type; see `#services-wire`
- A managed runtime is a `wire` handle, built lazily on first use
  - Fix: Use `wire(factories, { retryFailedBuild: false })` and `unwrap(await run(op, deps))`; see `#services-wire`
- A static layer of a service class is an exported factory constant
  - Fix: Use the constant named after the service and the member, and import it; see `#services-wire`
- An imported service class is only a type now
  - Fix: Import it with a `type` specifier, and add the factory constants that the file uses; see `#services-wire`
- This layer use has no per-file rewrite
  - Fix: Write the dependency by hand as a factory function; see `#services-wire`
- This service member has no counterpart on an interface
  - Fix: Move it to a plain function or constant by hand; see `#services-wire`
- An argument still holds an Effect call that another migration rule rewrites first
  - Fix: Keep this call as it is, because the inner rule converts it first, then run this rule again

## migrate-tagged-error

Severity: error. Autofix: applied by `--fix`. Presets: migrate-from-effect.

- This failure class extends Effect's tagged error
  - Fix: Write `class X extends NamedError('X')<Fields> {}` from `@better-effect/core`; see `#tagged-errors`
- This class extends Effect's untagged error
  - Fix: Write `class X extends NamedError('X')<Fields> {}` with the class name as tag; see `#tagged-errors`
- A tagged data class has no counterpart
  - Fix: Write a plain class with `readonly kind = 'T'` and readonly fields set in the constructor; see `#tagged-errors`
- A data class has no counterpart
  - Fix: Write a plain class with readonly fields set in the constructor; see `#tagged-errors`
- The old class compared by structure, the plain class compares by reference
  - Fix: Compare the fields yourself where equality matters; see `#tagged-errors`
- An anonymous class has no name to use as the tag
  - Fix: Name the class, then write `NamedError('Name')`; see `#tagged-errors`
- The fields of this data class are not an object type literal
  - Fix: Write the fields as readonly properties and a constructor by hand; see `#tagged-errors`
- A schema-backed error has no automatic rewrite
  - Fix: Write a `NamedError` class plus a plain decoder; see `#tagged-errors`
- A failure is told apart by `name`, not by the old `_tag` field
  - Fix: Compare `e.name === 'Name'` or `switch (e.name)`; see `#tagged-errors`
- This failure is serialised as a whole, and the new failure has `name` where the old one had `_tag`
  - Fix: Check the wire format and write the encoder for the fields it needs by hand; see `#tagged-errors`

## migrate-time

Severity: error. Autofix: applied by `--fix`. Presets: migrate-from-effect.

- A duration is a number of milliseconds, not an Effect value
  - Fix: Write the millisecond value, e.g. `5_000`; see `#time`
- The ambient clock is `now()` in the op context
  - Fix: Use `now()` instead of `Clock.currentTimeMillis`; see `#time`
- A pinned clock layer is a fake clock passed to the run
  - Fix: Use `fakeClock({ now, sleep: 'real' })` and `run(op, deps, { clock })`; see `#time`
- TestClock moves with async mover calls
  - Fix: Write `await clock.advance(ms)` or `await clock.set(time)`; see `#time`
- This duration text is not a plain literal of the duration grammar
  - Fix: Wrap it in `parseDurationMs(text)` from the generated duration helper; see `#time`
- This duration has no automatic rewrite
  - Fix: Write the number of milliseconds by hand, e.g. `5_000`; see `#time`
- This clock use has no automatic rewrite
  - Fix: Create `const clock = fakeClock({ now, sleep })` and pass `{ clock }` as the third argument of `run`; see `#time`
- The clock is provided to a runner that is not migrated yet
  - Fix: Keep this call as it is, because `migrate-run` converts the runner first, then run this rule again

## name-your-ops

Severity: error. Autofix: editor suggestion. Presets: recommended, strict, migrate-from-effect.

- An op is defined without a name, so its span, its stack frame and `liveOps` cannot say which op it is
  - Fix: name it where it is defined, `op<Spec>('chargeCard')(async ({ use, fail, deps, signal }) => ...)`; use `traced('name', x)` only for an extra span
- The constant that holds the op already has a good name
  - Fix: use `{{name}}` as the name of the op

## no-ambient-clock

Severity: warn. Autofix: editor suggestion. Presets: recommended, strict, migrate-from-effect.

- `Date.now`, `new Date`, `setTimeout`, `setInterval` or `Math.random` inside an op cannot be controlled in tests
  - Fix: Use `now()`, `await sleep(ms)` or `random()` from the op context
- The op context has a clock that tests can control
  - Fix: Use `now()` from the op context
- The op context has a random source that tests can seed
  - Fix: Use `random()` from the op context

## no-ambient-deps

Severity: warn. Autofix: none. Presets: recommended, strict, migrate-from-effect.

- An op reads `{{name}}`, a global or module-level singleton, instead of its deps, so the compiler cannot see the dependency
  - Fix: add it to the app's `deps.ts` and to the op's declared deps and read it from `deps`

## no-async-promise-executor

Severity: error. Autofix: none. Presets: recommended, strict. A configured third-party rule.

- The executor of `new Promise` is `async`, so a throw inside it is not a rejection and the promise stays pending
  - Fix: Remove `async` from the executor, or write an `async` function and return its promise

## no-catch-all-in-op

Severity: error. Autofix: editor suggestion. Presets: recommended, strict, migrate-from-effect.

- A bare `catch` turns every error, including defects, into a typed failure
  - Fix: use `recover` and list the error names you handle; let defects pass through
- This catch handles every error
  - Fix: add a check on `name` and rethrow the rest

## no-comments

Severity: error. Autofix: none. Presets: none.

- This comment is not a workaround link or a tool directive, and our code carries no other comments
  - Fix: Delete it and say the same in a name, a type or a test title; keep only a "// workaround: \<https URL or #issue>" line for a known bug
- This workaround comment is not exactly "workaround: \<https URL or #issue>"
  - Fix: Write "// workaround: \<https URL or #issue>" and nothing else on the line
- This tool directive gives no reason
  - Fix: Add " -- \<why the rule or the type error does not apply here>" after it, or remove the directive
- This doc comment is not on an exported declaration of the public entry
  - Fix: Delete it; internal code, members and bodies carry no doc comments (DL-217)
- This doc comment of a public export is not one summary sentence, optional @deprecated or @internal, and one @see link: {{problem}}
  - Fix: Write one summary sentence and "@see \<https link to the doc page>"; move examples and other prose to the doc page

## no-detached-work

Severity: error. Autofix: none. Presets: recommended, strict, migrate-from-effect.

- Work is started outside the structured scope (`queueMicrotask`, `setTimeout` or `setImmediate` callbacks that call ops, `void run(...)`), so nobody waits for it or cancels it
  - Fix: Use `s.spawn` inside a scope

## no-duplicate-error-name

Severity: error. Autofix: none. Presets: recommended, strict, migrate-from-effect.

- Two failure classes carry the same `name` string, so they merge in `recover` and on the wire
  - Fix: rename one class; the `name` equals the class name

## no-duration-string

Severity: error. Autofix: applied by `--fix`. Presets: recommended, strict, migrate-from-effect.

- A duration is written as a string such as `"5 seconds"`, but durations are plain milliseconds
  - Fix: Write the number of milliseconds, for example `5_000`

## no-dynamic-span-name

Severity: warn. Autofix: none. Presets: strict.

- A span name is built at run time, so cardinality explodes in the tracing backend
  - Fix: use a literal name and put ids in `attributes`

## no-effect-data-shape

Severity: error. Autofix: none. Presets: recommended, strict, migrate-from-effect.

- An object or comparison uses an Effect data shape (`_tag` of `'Some'`, `'None'`, `'Left'`, `'Right'`, `'Success'` or `'Failure'`), but better-effect uses plain data
  - Fix: Use `T | undefined` for a missing value, a `Result` (`ok` / `err`) for success or failure, or `{ kind }` for your own variants

## no-effect-import

Severity: error. Autofix: none. Presets: migrate-from-effect.

- This file still imports Effect (`effect`, `@effect/*`)
  - Fix: Run the migration codemod, or rewrite it with the Effect to better-effect table in the agent guide

## no-empty

Severity: error. Autofix: none. Presets: recommended, strict, migrate-from-effect. A configured third-party rule.

- A block is empty; an empty `catch` swallows the error and the outcome is lost
  - Fix: Handle the error (convert it with `recover`, keyed by error `name`), or rethrow it; a comment inside the block counts as handled

## no-escaping-lease-value

Severity: warn. Autofix: none. Presets: recommended, strict, migrate-from-effect.

- `lease.value` is stored or returned past the lease block, so it may be disposed when used
  - Fix: Keep every use inside the lease block

## no-eval

Severity: error. Autofix: none. Presets: recommended, strict. A configured third-party rule.

- `eval` runs a string as code, which the type checker, the debugger and type stripping cannot see
  - Fix: Pass a function instead of a code string; read data with `JSON.parse` or a schema

## no-fail-without-return

Severity: error. Autofix: applied by `--fix`. Presets: recommended, strict, migrate-from-effect.

- `fail(...)` is not returned, so the code below it still runs and the op may end ok
  - Fix: Write `return fail(...)`

## no-floating-op

Severity: error. Autofix: applied by `--fix`. Presets: recommended, strict, migrate-from-effect.

- The result of `use`, `fail`, `settle` or `run` is dropped, or an op is built and never run, so its failure is lost
  - Fix: Put `await` (or `return`) in front of it
- The result of `use`, `fail`, `settle` or `run` is dropped, or an op is built and never run, so its failure is lost
  - Fix: Put `await` (or `return`) in front of it
- This op is built but never run
  - Fix: Wrap it as `await use(<expr>)`

## no-floating-promises

Severity: error. Autofix: none. Presets: recommended, strict, migrate-from-effect, typed. A configured third-party rule.

- A promise is created and neither awaited nor handled
  - Fix: Await it, return it, or hand it to a scope; start a program with runMain from @better-effect/core

## no-floating-spawn

Severity: error. Autofix: none. Presets: recommended, strict, migrate-from-effect.

- `s.spawn(...)` is used on a scope handle that outlives the scope body (stored, returned, used in a timer or callback), so the child has no owner to wait for it
  - Fix: Spawn only inside the `scope` callback and keep `s` local

## no-foreign-fail

Severity: error. Autofix: none. Presets: recommended, strict, migrate-from-effect.

- this `fail(...)` belongs to op '{{outer}}' and runs inside op '{{inner}}', so it ends the run as a defect
  - Fix: use this op's own `fail` and declare the error in this op's spec

## no-generator-ops

Severity: error. Autofix: none. Presets: recommended, strict, migrate-from-effect.

- An op body is a generator (`function*`, `yield*`), but op bodies are plain async functions
  - Fix: Rewrite it as `async` with `await use(...)`
- An Effect generator (`Effect.gen`, `Effect.fn`) is still in the code, but op bodies are plain async functions
  - Fix: Run `better-effect upgrade` (the `migrate-gen` rule converts it), or write an `async` op body with `await use(...)`

## no-generic-error

Severity: error. Autofix: none. Presets: recommended, strict, migrate-from-effect.

- A bare `new Error(...)` in app code has no name to recover by and no typed fields
  - Fix: Declare a named class, `class X extends NamedError('X')<{ ... }> {}`, and `fail(new X(...))`; `new TypeError(...)` / `new AggregateError(...)` stay allowed, and tests are exempt
- `class {{name}} extends {{base}}` has no literal `name` and no typed fields, so callers cannot match it exhaustively
  - Fix: Replace `extends {{base}}` with `extends NamedError('{{name}}')<{ ... }>` and put the class fields in the type argument. Import `NamedError` from `@better-effect/core`

## no-handle-in-op-body

Severity: warn. Autofix: none. Presets: recommended, strict, migrate-from-effect.

- `memo`, `batch`, `lazy`, `resourceMap` or `wire` is created inside an op, so every run builds a new cache
  - Fix: Create it once in a `wire` factory or at module level

## no-ignored-outcome

Severity: warn. Autofix: editor suggestion. Presets: recommended, strict, migrate-from-effect.

- The result of `run` or `settle` is dropped or never checked on `kind`, so a failure, an abort or a defect is lost
  - Fix: check `kind`, pass the result to `unwrap` or another function, or in a test wrap it in `expectOk`
- A test drops the result of `run` or `settle`
  - Fix: wrap the awaited call in `expectOk(...)`

## no-implied-eval

Severity: error. Autofix: none. Presets: typed. A configured third-party rule.

- A string is passed where a function is expected, so it is run as code
  - Fix: Pass a function instead of a string

## no-instanceof-failure

Severity: error. Autofix: applied by `--fix`. Presets: recommended, strict, migrate-from-effect.

- `instanceof` on a tagged failure breaks when the failure crossed a process or a second package copy
  - Fix: compare `e.name === 'Name'`

## no-instant-network-retry

Severity: warn. Autofix: none. Presets: recommended, strict, migrate-from-effect.

- A retry of a network call has no delay, so a failing service is hit again at once
  - Fix: Add `delay: <milliseconds>` or a `policy` to the retry options

## no-leaked-secret

Severity: error. Autofix: none. Presets: recommended, strict, migrate-from-effect.

- `reveal(x)` is used in a log, template string, `JSON.stringify`, span attribute or failure, which would print the secret
  - Fix: call `reveal` only at the last step, at the boundary that needs the raw value
- `reveal(...)` is called in a file that is not listed in `allowRevealIn`
  - Fix: move the call into one of the boundary modules

## no-leaky-failure-body

Severity: warn. Autofix: none. Presets: strict, typed.

- A numeric status shorthand sends every field of `{{tag}}`, which has the sensitive field `{{field}}`
  - Fix: write a mapper that picks the public fields

## no-magic-option-values

Severity: warn. Autofix: none. Presets: none.

- The option `{{name}}` is set to an inline number, so nobody can find or tune it in one place
  - Fix: move the number into a named constant next to the use, or into config when it differs per environment, and pass the constant; 0 and 1 may stay inline
- The deadline of `timeout` is an inline number, so nobody can find or tune it in one place
  - Fix: move the number into a named constant next to the use, or into config when it differs per environment, and pass the constant; 0 and 1 may stay inline

## no-manual-release

Severity: warn. Autofix: editor suggestion. Presets: recommended, strict, migrate-from-effect.

- `release()`, `dispose()` or `[Symbol.dispose]()` is called by hand on a lease, permit or resource, so cleanup may run twice or be skipped
  - Fix: Declare it with `using` or `await using` and let the scope release it
- The block that declares the binding already releases it
  - Fix: Delete the manual call

## no-misused-promises

Severity: error. Autofix: none. Presets: recommended, strict, migrate-from-effect, typed. A configured third-party rule.

- A promise is passed where a plain value or a synchronous callback is expected
  - Fix: Await the promise first, or pass a synchronous callback

## no-name-class-mismatch

Severity: error. Autofix: editor suggestion. Presets: recommended, strict, migrate-from-effect.

- The class name and the string given to `NamedError` differ, so logs and `name` disagree
  - Fix: make the two equal
- A failure class extends an error class directly
  - Fix: Use `NamedError(name)` as the base class instead of the error class
- This class still extends an Effect tagged error
  - Fix: Rewrite it to `NamedError(name)`
- The string given to `NamedError` differs from the class name
  - Fix: Replace the string with the class name
- The class does not extend `NamedError`
  - Fix: Use `NamedError('<ClassName>')<{}>` as the base class

## no-namespace

Severity: warn. Autofix: none. Presets: recommended, strict, migrate-from-effect. A configured third-party rule.

- A namespace is declared, but only erasable syntax is allowed
  - Fix: Replace it with a module or a plain object

## no-nested-run

Severity: error. Autofix: editor suggestion. Presets: recommended, strict, migrate-from-effect.

- `run(...)` inside an op starts a fresh call that loses the signal, clock and deps
  - Fix: Call the sub-op with `await use(sub)`
- The deps and options of this `run` call are inherited by `use`
  - Fix: Call the sub-op with `use(sub)`
- The op context does not destructure `use` yet
  - Fix: Call the sub-op with `use(sub)` and add `use` to the destructured context parameter

## no-new-func

Severity: error. Autofix: none. Presets: recommended, strict. A configured third-party rule.

- `new Function` builds a function from a string of code, which the type checker cannot see
  - Fix: Write the function in the source and pass it; pick one from a map when the choice is dynamic

## no-nonexhaustive-switch

Severity: error. Autofix: applied by `--fix`. Presets: recommended, strict, migrate-from-effect.

- A `switch` on an error's `name` or on `kind` has no exhaustive default, so a new failure falls through silently
  - Fix: add `default: return x satisfies never;`

## no-orphan-promise

Severity: error. Autofix: none. Presets: recommended, strict, migrate-from-effect, typed.

- A promise is started inside an op and not awaited, returned or given to a scope, so cancel cannot reach it (`void p` and `.catch(() => {})` do not count)
  - Fix: Await it, or wrap it in an airlock op and give that op to `s.spawn(...)` so the scope waits for it

## no-pipe-chains

Severity: error. Autofix: none. Presets: recommended, strict, migrate-from-effect.

- A `pipe(...)` or `flow(...)` chain is used to build an op
  - Fix: Write the steps as named `const`s and plain `await` calls

## no-platform-duplicate

Severity: error. Autofix: applied by `--fix`. Presets: recommended, strict, migrate-from-effect.

- `{{name}}` from `{{module}}` duplicates a function the platform already has
  - Fix: use `{{platform}}`

## no-promise-all-in-op

Severity: warn. Autofix: editor suggestion. Presets: recommended, strict, migrate-from-effect.

- `Promise.all`, `allSettled`, `race` or `any` inside an op leaves losers running and loses typed failures
  - Fix: Use `await use(all([...]))` (or `allSettled`, `race`, `any`)
- Run the ops through the core combinator instead of the `Promise` one
  - Fix: Replace the call with `use(<combinator>([...]))` of the matching core combinator

## no-promise-executor-return

Severity: error. Autofix: none. Presets: strict. A configured third-party rule.

- The executor of `new Promise` returns a value, which is ignored, so the promise is never resolved with it
  - Fix: Call `resolve(value)` inside a block body and return nothing

## no-raw-library-call

Severity: warn. Autofix: none. Presets: recommended, strict, migrate-from-effect.

- Inside an op, a promise from an npm package is awaited directly, so its errors are untyped and the signal is not passed
  - Fix: Wrap it in the library's airlock so errors are typed and the signal is passed: reuse one from `airlocks/`, copy the recipe from the agent guide when one exists, or create `airlocks/<lib>.ts`; for a one-off call use an inline `airlock({ classify })((signal) => call(signal))`

## no-raw-throw

Severity: error. Autofix: none. Presets: none.

- a `throw` statement is banned: `panic` is the one place that throws, so every throw is easy to find
  - Fix: return the failure with `fail` in an op; for a bug, a broken argument contract or a rethrow, write `return panic(new RangeError(...))` or `return panic(thrown)`; for a branch that cannot happen, call `unreachable()`

## no-renamed-api

Severity: error. Autofix: applied by `--fix`. Presets: recommended, strict, migrate-from-effect.

- `{{from}}` is the old name of `{{to}}`
  - Fix: Write `{{to}}`

## no-result-in-factory

Severity: error. Autofix: none. Presets: recommended, strict, migrate-from-effect.

- A `wire` factory returns a `Result` (`ok(...)`, `err(...)` or a `{ kind }` object), which would be stored as the dependency itself
  - Fix: Return the value, or raise a typed failure through the factory context `fail`
- A `wire` factory returns an op, which would be stored as the dependency and never run
  - Fix: Run it with `await use(op)` of the factory context and return its value

## no-retry-if

Severity: error. Autofix: applied by `--fix`. Presets: recommended, strict, migrate-from-effect, typed.

- `retryIf` decides on the returned value, but the types show this predicate takes the error
  - Fix: Rename the key to `retryOnError`
- `retryIf` decides on the returned value, but the types show this predicate takes the error, and as written it does not fit `retryOnError`
  - Fix: Move the predicate to `retryOnError`, widen its parameter to every error of the op and return a boolean or a promise of one
- `retryIf` decides on the returned value, but the types show this predicate takes the error, and `retryOnError` is already set
  - Fix: Move this check into `retryOnError` and remove `retryIf`

## no-runtime-sniffing

Severity: error. Autofix: none. Presets: none.

- `{{name}}` reads the name or version of the runtime, so the code depends on which runtime runs it instead of on what the runtime can do
  - Fix: check for the feature itself, for example `typeof Uint8Array.fromBase64 === 'function'`, or import the entry point that provides it

## no-shared-op-state

Severity: warn. Autofix: none. Presets: recommended, strict, migrate-from-effect.

- An op writes to state that outlives one run, so a retry or a memo re-run sees half-finished data
  - Fix: keep the state inside the op body, or put it in a handle created in a `wire` factory

## no-signal-swallow

Severity: warn. Autofix: editor suggestion. Presets: recommended, strict, migrate-from-effect.

- This catch or ignored result eats an abort, so a cancelled run carries on as if nothing happened
  - Fix: Rethrow the abort, or move the recovery into `recover` or `orElse`
- Rethrow the abort before the catch block handles the error
  - Fix: Add a check of the run signal that rethrows the error as the first statement of the catch block

## no-suspicious-duration

Severity: warn. Autofix: editor suggestion. Presets: recommended, strict, migrate-from-effect.

- A number under 50 is passed as milliseconds, which is almost always seconds
  - Fix: Write the value in ms, for example `30_000`
- The number reads as seconds
  - Fix: Replace it with the value in milliseconds, for example `30_000`
- The number is meant in milliseconds
  - Fix: Add the unit comment `/* ms */` right after the number

## no-tag-on-data

Severity: warn. Autofix: none. Presets: strict, typed.

- A `_tag` union is used for plain data, and errors here are told apart by `name`, not `_tag`
  - Fix: use a `kind` field for data unions

## no-throw-in-op

Severity: error. Autofix: editor suggestion. Presets: recommended, strict, migrate-from-effect.

- A `throw` inside an op body turns an expected failure into a defect, so `recover` and `retryOnError` never see it
  - Fix: Return it with `return fail(new X(...))` for an expected failure; for a branch that cannot happen call `unreachable()`
- The failure is thrown, not returned
  - Fix: Return the failure with `return fail(...)`
- The failure is thrown, not returned, and its class is not among the errors the op declares
  - Fix: Return it with `return fail(new X(...))` and add the class to the `errors` of the op spec
- A thrown `Error` marks a branch that cannot happen
  - Fix: Call `return unreachable(...)` to end it as a defect on purpose

## no-throwing-parse

Severity: warn. Autofix: editor suggestion. Presets: recommended, strict, migrate-from-effect.

- `v.parse` throws, so bad input becomes a defect
  - Fix: Use `await use(decode(schema)(input))` to get a typed `ParseError`
- A typed `ParseError` replaces the thrown library error
  - Fix: Use `await use(decode(schema)(input))`

## no-top-level-await

Severity: error. Autofix: none. Presets: none.

- `await` or `for await` runs at module top level in a package we publish, which breaks `require()` of our ESM on Node 22.12 and later
  - Fix: move the work into a function that the caller awaits

## no-unannotated-factory

Severity: error. Autofix: editor suggestion. Presets: recommended, strict, migrate-from-effect.

- A `wire` factory reads its deps without a type annotation, so the compiler cannot infer the chain
  - Fix: Add `satisfies Factories<AppDeps>` to the map
- The map has no type that anchors inference of its factories
  - Fix: Add `satisfies Factories<AppDeps>` after the map

## no-unbounded-capacity

Severity: warn. Autofix: none. Presets: strict.

- `Infinity` capacity on a channel, topic or semaphore hides a memory risk
  - Fix: Write a number, or justify `Infinity` in a comment

## no-unbounded-repeat

Severity: warn. Autofix: none. Presets: recommended, strict, migrate-from-effect.

- `repeat` has no `times` and no `until`, so only the signal can end it
  - Fix: Add a bound, or run it with a signal

## no-undeclared-use

Severity: error. Autofix: none. Presets: recommended, strict, migrate-from-effect, typed.

- use: error not declared: {{name}}
  - Fix: declare it in the op's spec
- use: dep not declared: {{name}}
  - Fix: declare it in the op's spec

## no-underscore-tag

Severity: error. Autofix: applied by `--fix`. Presets: recommended, strict, migrate-from-effect.

- A `_tag` field is declared on an error class or read from an error, but errors here are told apart by the platform `name` field
  - Fix: declare the class with `class NotFound extends NamedError('NotFound')<{ id: string }> {}`, compare `e.name === 'NotFound'`, and key `recover` by `name`
- This reads `_tag`
  - Fix: read `name` instead

## no-unfiltered-retry

Severity: warn. Autofix: none. Presets: recommended, strict, migrate-from-effect.

- `retry` without `retryOnError` retries permanent failures such as `NotFound`
  - Fix: Add `retryOnError` with the names of the transient errors

## no-unlisted-secret

Severity: warn. Autofix: editor suggestion. Presets: strict.

- The secret at `{{path}}` is wrapped in the schema but its path is not in `secrets`, so validator messages may echo it
  - Fix: add the path to `config(..., { secrets })`
- The path `{{path}}` is missing from the `secrets` option
  - Fix: add it to `secrets`

## no-unmapped-failure

Severity: error. Autofix: none. Presets: recommended, strict, migrate-from-effect, typed.

- `failures` was widened (`as any`, `Record<string, ...>`), which switches off the one-entry-per-tag check
  - Fix: remove the cast and add the missing tag entry

## no-unsafe-finally

Severity: error. Autofix: none. Presets: recommended, strict. A configured third-party rule.

- A `return`, `throw`, `break` or `continue` in `finally` replaces the outcome of the `try`, so a failure or an abort is lost
  - Fix: Move the statement out of `finally`, and keep `finally` for cleanup that must always run

## no-unsafe-transient

Severity: error. Autofix: none. Presets: recommended, strict, migrate-from-effect.

- The `transient` list names an error class that does not carry the `transient` flag, or a deadlock or serialization error on an airlock that wraps one SQL statement, so a retry could repeat a side effect or one statement of a lost transaction
  - Fix: list only classes declared with the `transient` flag; retry a deadlock by listing it on the airlock that wraps the whole transaction; or remove the entry
- `transient` is not a literal list, so the rule cannot check each error
  - Fix: Write the errors out in an array literal of classes declared with the `transient` flag

## no-untyped-failure

Severity: error. Autofix: none. Presets: strict, typed.

- The op '{{name}}' declares its failures as `{{declared}}`, so callers cannot handle each failure by name
  - Fix: Replace `{{declared}}` with a union of failure classes in the op spec, written as `errors: NotFound | Timeout`. Guide: https://github.com/better-effect/effect/blob/main/docs/rules/lint-rules.md#no-untyped-failure

## no-unused-deps

Severity: warn. Autofix: editor suggestion. Presets: recommended, strict, migrate-from-effect.

- The spec of this op declares a dep that its body never reads, so every caller has to provide something the op does not use
  - Fix: remove the dep from the spec, or read it from `deps`

## no-use-in-stream-callback

Severity: warn. Autofix: applied by `--fix`. Presets: recommended, strict, migrate-from-effect.

- `use(...)` inside a stream element callback ties the element to the body and loses the per-element signal
  - Fix: return the op instead of calling `use`

## no-weakmap-side-table

Severity: error. Autofix: none. Presets: none.

- a module-level `new {{name}}` is a side table: it is module state, and a second copy of the package or another realm does not share it (DL-226)
  - Fix: put the data in a non-enumerable, non-writable property keyed by `Symbol.for('@better-effect/<pkg>/<name>')`, copying a frozen object first
- this directive turns `no-weakmap-side-table` off without an owner decision id
  - Fix: add after `--` the `DL-<n>` decision that needs the value to stay invisible, or use a `Symbol.for` property

## only-throw-error

Severity: error. Autofix: none. Presets: typed. A configured third-party rule.

- A value that is not an `Error` is thrown, so `recover` cannot match it by `name`
  - Fix: Throw an `Error` for a defect, or return `fail(...)` of a named failure for an expected one

## prefer-promise-reject-errors

Severity: error. Autofix: none. Presets: typed. A configured third-party rule.

- A promise is rejected with a value that is not an `Error`, so `recover` cannot match it by `name`
  - Fix: Pass an `Error` to `reject`

## preserve-caught-error

Severity: warn. Autofix: none. Presets: strict. A configured third-party rule.

- A `throw` inside `catch` drops the caught error, so the original failure is lost
  - Fix: Pass the caught error as `{ cause: error }` to the new error

## race-semantics

Severity: warn. Autofix: none. Presets: migrate-from-effect.

- `race` here means the first to settle; in code that came from Effect it meant the first to succeed
  - Fix: Use `any` for the first success; keep `race` only where the first to settle is meant

## require-abandon-after

Severity: error. Autofix: editor suggestion. Presets: recommended, strict, migrate-from-effect.

- A hard-deadline edge opens a scope without a bounded wait, so third-party code that ignores the signal can hang it
  - Fix: Pass `{ abandonAfter: <ms> }` as the last argument, as the recipe does
- Bound the wait of this scope
  - Fix: Add `abandonAfter` with the suggested milliseconds to the scope options

## require-using

Severity: error. Autofix: applied by `--fix`. Presets: recommended, strict, migrate-from-effect.

- A resource, lease or permit is bound with `const`, so it is never released
  - Fix: Use `await using x = ...` (resource, lease) or `using x = ...` (permit)

## return-await

Severity: error. Autofix: none. Presets: typed. A configured third-party rule.

- A promise is returned without `await` inside `try`, so the `catch` never sees its rejection
  - Fix: Await the promise inside `try`, and return it without `await` elsewhere

## see-link-resolves

Severity: error. Autofix: none. Presets: none.

- This @see link is not a page URL of the docs site: {{link}}
  - Fix: Write "@see {{origin}}/api/\<package>/\<export>" with https, that origin, no query, no fragment and no trailing slash
- This @see link points to a doc page that does not exist: {{link}}
  - Fix: Create the page with "pnpm nx run tools:doc-pages -- --package \<folder>", or correct the package or export name in the link

## suggest-extract

Severity: warn. Autofix: none. Presets: strict.

- The wrapper combination `{{combination}}` appears {{count}} times
  - Fix: move it into a named policy in `policies.ts` and use that policy
- The library call `{{callee}}` appears {{count}} times outside an airlock
  - Fix: create an airlock for the library: copy the recipe for that library from the agent guide into `airlocks/` (in a monorepo, into the workspace library of airlocks), and call that airlock. The rule reads names, not types: a call named `is` plus a capital letter on the `typescript` package, such as `ts.isIdentifier`, and a member listed in the `pureMembers` option are not counted

## switch-exhaustiveness-check

Severity: error. Autofix: none. Presets: typed. A configured third-party rule.

- A `switch` over a union has no case for one member, so a new failure falls through
  - Fix: Add the missing case, or end with `default: return x satisfies never;`

## unwrap-at-edges

Severity: error. Autofix: editor suggestion. Presets: recommended, strict, migrate-from-effect.

- `unwrap(...)` is called inside an op body; it throws the failure, and a throw inside an op is a defect, so the typed failure is lost
  - Fix: write `await use(sub)` inside an op; keep `unwrap(await run(op, deps, { signal }))` for edges: a route handler, a fetch function, a script main function, a test
- `unwrap(...)` is called outside the border folders (`{{borders}}`), so a typed failure becomes a throw away from the border
  - Fix: return the result to the caller, or move the call into a file under `{{borders}}` and export that function from there
- `unwrap(...)` cannot be judged here: the border folder of this project is unknown because `{{config}}` {{reason}}
  - Fix: make `{{config}}` valid JSON (comments are allowed) or name the border folder in the `airlockDirs` option of this rule
- This `unwrap` wraps `await run(...)` inside an op
  - Fix: write `await use(sub)` instead

## use-unknown-in-catch-callback-variable

Severity: error. Autofix: none. Presets: typed. A configured third-party rule.

- The parameter of a `.catch` callback is typed `any`, so nothing forces a check before it is used
  - Fix: Write the parameter as `(error: unknown)` and narrow it by `name`
