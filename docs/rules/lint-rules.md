---
title: Lint rules
---

This page lists the 202 rules of the better-effect lint catalogue. It is generated from that catalogue, so do not edit it by hand: run `pnpm nx run tools:rules-page`.

Run a preset with every warning counted, as shown. Never pass `--quiet`: it hides the rules that report as warnings, so a run can pass with checks switched off.

The test files of this repository also run eight `jest/*` rules on `@rstest/core` tests: `jest/` is the name of the lint plugin, not of the test runner.

The `Presets:` line of a rule names the presets that list it. `recommended-type-checked` also runs every rule of `recommended`, `strict-type-checked` also runs every rule of `strict`, and `adopt` runs every rule of `strict` as a warning.

```sh
eslint --max-warnings 0 .
oxlint --max-warnings 0 .
rslint --max-warnings 0 .
```

## Rules that warn at the repository root

| Rule                           | Reason                                                                                                         |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| `airlock-needs-library-call`   | warn for the repository; enforced on touched files                                                             |
| `kernel-boundary`              | warn for the repository; enforced on touched files                                                             |
| `local/no-constant-copy`       | warn for the repository; enforced on touched files; in `src`, `tool-package-src`                               |
| `local/no-loop-only-expect`    | warn for the repository; enforced on touched files; in `spec-files`                                            |
| `local/no-pass-through-module` | warn for the repository; enforced on touched files; in `src`, `tool-package-src`, `tool-scripts`               |
| `local/no-raw-git-env`         | warn for the repository; enforced on touched files; in `spec-files`                                            |
| `local/no-reflect-get`         | warn for the repository; enforced on touched files; in `tool-package-src`, `tool-scripts`                      |
| `local/no-shared-copy`         | warn for the repository; enforced on touched files; in `src`, `tool-package-src`, `tool-scripts`, `spec-files` |
| `max-lines-per-function`       | warn for the repository; enforced on touched files; in `ts`                                                    |
| `naming-convention`            | warn for the repository; enforced on touched files; in `ts`                                                    |
| `no-generic-airlock`           | warn for the repository; enforced on touched files                                                             |
| `prefer-zod-mini`              | warn for the repository; enforced on touched files                                                             |
| `suggest-extract`              | warn for the repository; enforced on touched files                                                             |

## airlock-at-edges

Severity: error. Autofix: none. Presets: strict.

- `airlock(...)` or `airlockSync(...)` is called outside the border folders (`{{borders}}`), so throwing third-party code is turned into typed failures in the wrong place
  - Fix: move the call into a file under `{{borders}}`, export the function that holds the call from there and import it where it is used
- `airlock(...)` or `airlockSync(...)` cannot be judged here: the border folder of this project is unknown because `{{config}}` {{reason}}
  - Fix: make `{{config}}` valid JSON; comments are allowed in it

## airlock-needs-library-call

Severity: error. Autofix: none. Presets: none.

- This file is in a border folder (`{{borders}}`) but wraps no library or platform call and has no out door (`unwrap(...)`), so it only uses the privileges of the folder
  - Fix: move the code out of `{{borders}}` into the module that uses it; a border file imports a library, and a platform call such as `JSON.parse` and an out door that calls `unwrap(...)` also count

## await-thenable

Severity: error. Autofix: none. Presets: recommended-type-checked, strict-type-checked. A configured third-party rule.

- An `await` is applied to a value that is not a promise (an op is a function)
  - Fix: Remove the `await`; inside an op write `await use(op)`, at the edge `await run(op, deps)`

## ban-ts-comment

Severity: error. Autofix: none. Presets: strict-type-checked. A configured third-party rule.

- A `@ts-ignore` comment or a `@ts-expect-error` comment without a reason hides a type error
  - Fix: Remove the comment and correct the type; a directive that must stay is `@ts-expect-error` with a reason of 10 characters

## bound-hard-deadlines

Severity: error. Autofix: editor suggestion. Presets: recommended, strict, migrate-from-effect.

- A hard-deadline edge opens a scope without a bounded wait, so third-party code that ignores the signal can hang it
  - Fix: Pass `{ abandonAfter: <ms> }` as the last argument, as the recipe does
- Bound the wait of this scope
  - Fix: Add `abandonAfter` with the suggested milliseconds to the scope options

## check-signal-in-loops

Severity: warn. Autofix: editor suggestion. Presets: recommended, strict, migrate-from-effect.

- A loop in an op never awaits and never checks the signal, so a cancel cannot interrupt it
  - Fix: Add `signal.throwIfAborted()` in the loop body
- Check the run signal at the start of each pass
  - Fix: Add `<signal>.throwIfAborted();` as the first statement of the loop body

## complexity

Severity: warn. Autofix: none. Presets: recommended, strict. A configured third-party rule.

- A function has too many branches to follow
  - Fix: Move a group of branches into a named helper function, as in `const kind = kindOf(input)`

## consistent-type-assertions

Severity: error. Autofix: none. Presets: none. A configured third-party rule.

- A type assertion overrides what the compiler knows about a value, so a wrong shape is not caught
  - Fix: Check the shape at run time with a type guard; `as const` stays allowed

## consistent-type-imports

Severity: error. Autofix: applied by `--fix`. Presets: recommended, strict, migrate-from-effect. A configured third-party rule.

- A name used only as a type is imported as a value, so the import is not erased
  - Fix: Write a top-level `import type { Name }` statement; with ESLint, register the typescript-eslint plugin for `.ts` files

## core-mcwa-only

Severity: error. Autofix: none. Presets: none.

- `{{name}}` is a global that is not in the WinterTC Minimum Common Web API, so core would fail on runtimes that lack it
  - Fix: replace `{{name}}` with the listed web API
- `{{source}}` is a Node module, which core must not import
  - Fix: replace `{{source}}` with a web API

## explicit-return-type

Severity: warn. Autofix: applied by `--fix`. Presets: strict.

- An exported function has no declared return type
  - Fix: Write the return type after the parameter list of this exported function, as in `function f(): T`
- The return type is inferred only
  - Fix: Add the inferred return type after the parameter list, as in `function f(): T`

## explicit-scope-exit

Severity: error. Autofix: editor suggestion. Presets: recommended, strict, migrate-from-effect.

- A `scope(...)` call does not state how it ends its children, so that is a silent default
  - Fix: Pass `scope(fn, { onExit: 'abort' })`, which aborts the children still running, then waits for them
- This scope aborts the children still running when its body returns, then waits for them
  - Fix: State `scope(fn, { onExit: 'abort' })`
- This scope waits for the children still running when its body returns
  - Fix: State `scope(fn, { onExit: 'join' })`

## fallible-returns-result

Severity: warn. Autofix: none. Presets: recommended, strict, migrate-from-effect.

- The exported function `{{fn}}` can fail ({{reason}}), but its return type is not a `Result` or an op, so a caller cannot see the failure in the signature
  - Fix: declare `Result<T, E>` as the return type of `{{fn}}`, return `ok(...)` for a value and `err(...)` for a failure, and keep `panic` for a defect
- The function `{{fn}}` is in an airlock file, but its return type is not a `Result` or an op, so a failure can leave the border as a throw
  - Fix: declare `Result<T, E>` as the return type of `{{fn}}`
- The function `{{fn}}` only passes its parameters on to `{{callee}}`, so it adds a name and no behaviour
  - Fix: call `{{callee}}` directly and delete `{{fn}}`

## forward-signal

Severity: error. Autofix: applied by `--fix`. Presets: recommended, strict, migrate-from-effect.

- This call can be cancelled but the run signal is not passed, so cancelling will not stop it
  - Fix: Add `{ signal }` to the call options (options go last)
- The run signal is not passed
  - Fix: Pass `signal` in the call options, as in `{ signal }`
- `{{controller}}.signal` is not linked to the run signal, so cancelling the op does not stop this work
  - Fix: Replace `{{controller}}.signal` with `AbortSignal.any([{{run}}, {{controller}}.signal])`

## kernel-boundary

Severity: error. Autofix: none. Presets: none.

- a `catch` clause is raw control flow that only `@better-effect/kernel` may use (DL-191 reason a)
  - Fix: read the outcome with `settle`
- a `catch` clause around a synchronous call is raw control flow that only `@better-effect/kernel` may use (DL-191 reason a)
  - Fix: move the call into a file under `airlocks/`, wrap it there in `airlockSync(call, toFailure)`, and rethrow through `panic()`, never with `throw`. Guide: https://better-effect.dev/api/core/airlockSync
- `.{{name}}(handler)` installs a raw rejection handler, which only `@better-effect/kernel` may do (DL-191 reason e)
  - Fix: remove the handler, pass the call that returns the promise to `airlock` in `src/airlocks/`, and map its error in the `classify` option
- `{{name}}` builds the cancellation graph, which only `@better-effect/kernel` may do (DL-191 reason b)
  - Fix: call `cancellation()` from `@better-effect/kernel/internal` and pass its `signal` to the work
- `{{name}}` builds the cancellation graph, which only `@better-effect/kernel` may do (DL-191 reason b)
  - Fix: use `ctx.signal` from the op context
- `{{name}}` builds the cancellation graph, which only `@better-effect/kernel` may do (DL-191 reason b)
  - Fix: use `timeout` from `@better-effect/core` to bound the work
- `{{name}}` uses a host scheduler, which only `@better-effect/kernel` may do (DL-191 reason c)
  - Fix: use `ctx.sleep` so that the clock can be replaced in tests
- `{{name}}` uses a host scheduler, which only `@better-effect/kernel` may do (DL-191 reason c)
  - Fix: use `yieldNow` from `@better-effect/core`
- `{{name}}` makes a raw promise, which only `@better-effect/kernel` may do (DL-191)
  - Fix: take `promise`, `resolve` and `reject` from `Promise.withResolvers()`
- `.{{name}}(callback)` chains a raw promise callback, which only `@better-effect/kernel` may do (DL-191)
  - Fix: move the callback into an `async` function that awaits the promise, and call that function in place of the chain
- `.{{name}}(callback)` chains a raw promise callback, which only `@better-effect/kernel` may do (DL-191)
  - Fix: move the callback into the `finally` block of an `async` function that awaits the promise in its `try` block, and call that function in place of the chain
- `{{name}}` on an abort signal is raw cancellation code, which only `@better-effect/kernel` may hold (DL-191 reason b)
  - Fix: pass `signal` in the options of the call that waits, so that the call ends on abort

## max-depth

Severity: warn. Autofix: none. Presets: recommended, strict. A configured third-party rule.

- Blocks are nested too deeply to follow
  - Fix: Return early to remove a level of nesting, as in `if (!ready) return;`

## max-lines-per-function

Severity: warn. Autofix: none. Presets: recommended, strict. A configured third-party rule.

- A function is too long to read at a glance
  - Fix: Extract named steps into functions of their own, as in `const parsed = parseInput(input)`

## max-wrapper-depth

Severity: error. Autofix: editor suggestion. Presets: recommended, strict, migrate-from-effect.

- Wrappers are nested {{depth}} deep, more than the limit of {{max}}
  - Fix: name the inner step as a `const`, then wrap that `const`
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
  - Fix: Call `cache.invalidate(key)` for one entry and `cache.invalidateAll()` for all entries; see `#cache-memo`
- This TTL reads more than the Result of the load
  - Fix: Write `ttl: (result, key) => ms` by hand and read `result.kind` first; see `#cache-memo`
- `set` and `refresh` have no counterpart on `memo`
  - Fix: Call `invalidate(key)`, then call the memoised function again; see `#cache-memo`
- This cache construction has a shape without an automatic rewrite
  - Fix: Write `memo(factory, { key, ttl, capacity })` by hand; see `#cache-memo`
- A batched request resolver becomes a batch loader
  - Fix: Use `batch(loader, { maxBatch, window })` with one result for each key in key order; see `#cache-memo`
- `Effect.request` is a call of the batched function
  - Fix: Call `load(key)`; see `#cache-memo`
- This request resolver has a shape without an automatic rewrite
  - Fix: Write `batch(loader, { maxBatch, window })` by hand and return one result for each key in key order; see `#cache-memo`
- The resolver of this request is not a batched function in this file
  - Fix: Call `load(key)` on the function that `batch` returns; see `#cache-memo`

## migrate-combinators

Severity: error. Autofix: applied by `--fix`. Presets: migrate-from-effect.

- This Effect combinator has a direct counterpart
  - Fix: Use the data-first function (`map`, `tap`, `provide`, `orElse`); see `#combinators`
- A callback that returns an effect becomes an op body
  - Fix: Write `op<Spec>('loadUser')(async ({ use, fail }) => { ... })` with `await use(...)`; see `#combinators`
- A standalone value, failure or defect is an op
  - Fix: Write `op<{ errors: E }>('rejectOrder')(async ({ fail }) => fail(e))` for a failure and `op('stopOnBadConfig')(async () => { throw e; })` for a defect; see `#combinators`
- `flip` has no core counterpart
  - Fix: Import the generated `flip` helper; see `#flip`
- `Effect.uninterruptible` becomes core `shield`, which lets the region finish when the caller aborts
  - Fix: Keep `shield`: after the region the caller ends aborted, and a typed failure inside is dropped (D-38); see `#combinators`
- This combinator has a shape without an automatic rewrite
  - Fix: Write an op body with `use` by hand; see `#combinators`
- An argument still holds an Effect call that another migration rule rewrites first
  - Fix: Keep this call as it is, because the inner rule converts it first, then run `better-effect check --fix` again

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
- A latch is a gate with plain methods, where only the wait is async
  - Fix: Write `gate({ startOpen })`, call its methods directly, and wait with `await g.wait({ signal })`; see `#concurrency`
- This file has no import that selects the source of `gate`
  - Fix: Run `migrate-imports` with `migrate-concurrency` to add `gate` in the configured style before rewriting the latch
- The latch `{{name}}` is used in a way that this rewrite cannot follow: {{reason}}
  - Fix: Rewrite each use of `{{name}}` by hand with `gate` from `@better-effect/sync`; see `#concurrency`
- The `orElse` fallback is not a plain value
  - Fix: Rewrite it by hand as `() => value`; see `#timeout`
- This timeout has a shape without an automatic rewrite
  - Fix: Write `timeout(op, ms, { orElse })` by hand with the duration in milliseconds; see `#timeout`
- The fiber escapes this block (stored, returned or passed on)
  - Fix: Write the child with `scope` and `s.spawn` yourself; see `#concurrency`
- This option has no direct counterpart
  - Fix: Write the concurrency by hand, because `allSettled` has a different result shape; see `#concurrency`
- An argument still holds an Effect call that another migration rule rewrites first
  - Fix: Keep this call as it is, because the inner rule converts it first, then run `better-effect check --fix` again

## migrate-error-handling

Severity: error. Autofix: applied by `--fix`. Presets: migrate-from-effect.

- Effect's error combinator has a direct counterpart
  - Fix: Replace the Effect combinator with `recover`; see `#error-handling`
- An Effect fallback has a direct better-effect form
  - Fix: Replace it with `orElse`; see `#error-handling`
- An Effect error mapping has a direct better-effect form
  - Fix: Replace it with `mapError`; see `#error-handling`
- An Effect either has a direct better-effect form
  - Fix: Replace it with `asResult`; see `#error-handling`
- A handler that fails again needs an op
  - Fix: Return an op that calls `fail(error)` from the handler; see `#error-handling`
- Effect's cause handler becomes a settle body
  - Fix: Use `use(settle(op))`, then branch on `kind` (`ok`, `failure`, `defect`, `aborted`); see `#compensation-settle`
- `Effect.exit` is `settle`
  - Fix: Use `use(settle(op))` and read `kind`; see `#error-handling`
- `catchIf` is a handler that fails again when the predicate is false
  - Fix: Write `orElse` with that branch; see `#error-handling`
- This use of the exit value has no automatic rewrite
  - Fix: Switch on `kind` (`ok`, `failure`, `defect`, `aborted`) instead; see `#error-handling`
- This handler reads the cause structure, which is flat here
  - Fix: Switch on `kind` of the result and read the member that `kind` names yourself; see `#compensation-settle`
- Rendering a thrown value as text needs no cause
  - Fix: Write `x instanceof Error ? x.stack ?? x.message : String(x)` (⚑ S4-08, default a); see `#error-handling`
- A cause has no counterpart here
  - Fix: Read the thrown value from the `defect` member of `settle(op)` and write the text by hand; see `#error-handling`
- An argument still holds an Effect call that another migration rule rewrites first
  - Fix: Keep this call as it is, because the inner rule converts it first, then run `better-effect check --fix` again

## migrate-gen

Severity: error. Autofix: applied by `--fix`. Presets: migrate-from-effect.

- A generator is an Effect-style op body
  - Fix: Write `op<Spec>('loadUser')(async ({ use }) => ...)` with `await use(...)`, a named `Effect.fn` keeps its span string as the op name; see `#generators`
- This generator only runs synchronously and has no async step
  - Fix: Write a plain `function` that throws the tagged error; see `#generators`
- The Effect type has a counterpart
  - Fix: Replace the Effect type with `Op<A, E, R>` and read its parts with `ValueOf`, `ErrorOf` and `Deps`; see `#generators`
- The spec is written with type queries
  - Fix: Replace each `typeof` type query with the resolved type
- This `yield` position has no automatic rewrite
  - Fix: Write `await use(x)` by hand; see `#generators`
- This generator call has extra arguments or options with no automatic rewrite
  - Fix: Convert the generator by hand and apply the extra step to the resulting `op`; see `#generators`
- An inner generator or pipeline is not converted yet
  - Fix: Keep this call as it is, because the inner one is rewritten first, then run `better-effect check --fix` again
- The spec of this op waits on a callee that is not an op yet: {{callees}}
  - Fix: Run `better-effect check --fix` again; a callee that this report still names after that run never becomes an op, so write it as an `op` by hand and give a callback parameter its `Op` type; see `#generators`
- The op context destructures a member the body never reads, or a member that hides a name of an enclosing scope
  - Fix: Drop the members the body never reads, and give a member that hides an outer name (a nested op inside an op) a fresh name such as `use2`; see `#generators`

## migrate-imports

Severity: error. Autofix: applied by `--fix`. Presets: migrate-from-effect.

- A better-effect name is used but not imported
  - Fix: Import `{{name}}` from `{{source}}`
- The effect import `{{name}}` has no references left
  - Fix: Remove `{{name}}` from the import
- `{{api}}` has no automatic migration
  - Fix: Rewrite `{{api}}` by hand; see `#{{anchor}}`
- `{{api}}` is used as a value, and only a call of it migrates automatically
  - Fix: Write an arrow function that calls `{{api}}` with all its arguments, then run `better-effect check --fix` again; see `#{{anchor}}`
- `{{api}}` has no automatic migration
  - Fix: Rewrite `{{api}}` by hand with the replacement of `{{module}}`: {{replacement}}; see `#{{anchor}}`
- `{{api}}` has no automatic migration
  - Fix: Rewrite `{{api}}` by hand: {{replacement}}; see `#not-yet-covered`
- `{{api}}` has no automatic migration
  - Fix: Rewrite it by hand: build one module-level `wire(map)` and run each op with `run(op, deps)` over the deps it builds (DL-221); see `#runtime-lazy`
- The effect module `{{module}}` has no automatic path ({{fate}})
  - Fix: Rewrite the use of `{{module}}` by hand; see `#not-yet-covered`
- A default import of effect cannot be migrated automatically
  - Fix: Replace the default `import` with named imports by hand; see `#imports`
- A re-export from effect cannot be migrated automatically
  - Fix: Write the `export ... from` re-export from the better-effect package by hand; see `#imports`
- The name `{{name}}` is retired and has no better-effect import
  - Fix: Replace `{{name}}` with the counterpart that the guide lists for it; see `#imports`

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
  - Fix: Use `traced('name', op)` for spans and `deps.log.child(attributes)` for annotations by hand; see `#logging`
- This log call has a shape with no automatic rewrite
  - Fix: Write `deps.log.info(message)` by hand; see `#logging`
- An Effect counter belongs to the metric registry of the Effect runtime
  - Fix: Create it with `metrics.getMeter(name).{{method}}(...)` from `@opentelemetry/api` and write `counter.add(n)`; the meter has the package name where Effect used the service name, and the counter records nothing until the app registers an OpenTelemetry SDK; see `#rule-migrate-logging`
- The counter `{{name}}` is used in a way that this rewrite cannot follow: {{reason}}
  - Fix: Create it by hand with `metrics.getMeter(name).{{method}}(...)` from `@opentelemetry/api` and write `counter.add(n, attributes)` for each update; it records nothing until the app registers an OpenTelemetry SDK; see `#rule-migrate-logging`
- The counter `{{name}}` has computed options and no automatic rewrite: {{reason}}
  - Fix: Create it by hand with `metrics.getMeter(name).createCounter(...)` from `@opentelemetry/api` when its `incremental` option is `true`, and with `metrics.getMeter(name).createUpDownCounter(...)` when it is not, then write `counter.add(n, attributes)` for each update; it records nothing until the app registers an OpenTelemetry SDK; see `#rule-migrate-logging`
- This code uses the metric `{{name}}`, and the call that makes the metric cannot be followed
  - Fix: Replace the metric with its instrument of `@opentelemetry/api`, then write `counter.add(n, attributes)` for a counter, `gauge.record(value, attributes)` with the new total for a gauge, and `histogram.record(value, attributes)` for a histogram; it records nothing until the app registers an OpenTelemetry SDK; see `#rule-migrate-logging`
- An argument still holds an Effect call that another migration rule rewrites first
  - Fix: Keep this call as it is, because the inner rule converts it first, then run `better-effect check --fix` again

## migrate-option

Severity: error. Autofix: applied by `--fix`. Presets: migrate-from-effect.

- Effect Option has a representation as an optional value or a tagged union
  - Fix: Use `T | undefined` when `T` excludes `undefined`; write `{ kind: 'some'; value: T } | { kind: 'none' }` when it includes it; see `#rule-migrate-option`
- This Option constructor has a direct representation
  - Fix: Write `T` for `some` and `undefined` for `none` in a plain representation; use `{ kind: 'some' as const, value: T }` and `{ kind: 'none' as const }` for a tagged representation; see `#rule-migrate-option`
- This Option test has a direct representation
  - Fix: Compare a plain value with `undefined`; check `kind === 'some'` to test for a tagged value and `kind === 'none'` to test for absence; see `#rule-migrate-option`
- This Option match has a direct conditional form
  - Fix: Keep both branches in `condition ? onNone() : onSome(value)`; see `#rule-migrate-option`
- This Option fallback has a direct value form
  - Fix: Use `value ?? fallback` for a plain value and `condition ? value : fallback` when `null` is a value; see `#rule-migrate-option`
- This Option bridge from a nullable value has a direct representation
  - Fix: Write `value ?? undefined` for a plain representation; test the value and build the tagged union for a tagged representation; see `#rule-migrate-option`
- This Option extractor has a direct value form
  - Fix: Use the value itself for `getOrUndefined` and `value ?? null` for `getOrNull` on a plain value; read `value` after a `kind` test for a tagged value; see `#rule-migrate-option`
- This Option use has a shape without a safe automatic rewrite
  - Fix: Rewrite each reported use of `Option`, `some`, `none`, `isSome`, `isNone`, `match`, `getOrElse`, `fromNullishOr`, `fromUndefinedOr`, `fromNullOr`, `getOrUndefined` and `getOrNull` by hand; see `#rule-migrate-option`
- The type does not establish which Option representation is safe
  - Fix: Use `T | undefined` when `T` excludes `undefined`; write `{ kind: 'some'; value: T } | { kind: 'none' }` when it includes it; see `#rule-migrate-option`
- Option truthiness also treats present falsy values as absent
  - Fix: Compare a plain value with `undefined` and a tagged union with `kind === 'some'`; see `#rule-migrate-option`
- Type information is needed to choose an Option representation
  - Fix: Run type-aware linting for `migrate-option` before applying this rewrite; see `#rule-migrate-option`

## migrate-pipe

Severity: error. Autofix: applied by `--fix`. Presets: migrate-from-effect.

- A pipe chain has a direct form as nested data-first calls
  - Fix: Write this `pipe` chain as nested data-first calls; see `#pipe`
- This pipeline argument is not an Effect member and cannot be nested
  - Fix: Rewrite this `pipe` argument as a nested data-first call by hand; see `#pipe`
- This pipeline shape (spread or optional call) cannot be rewritten
  - Fix: Rewrite this `pipe` call as nested data-first calls by hand; see `#pipe`

## migrate-promise-interop

Severity: error. Autofix: applied by `--fix`. Presets: migrate-from-effect.

- Effect's promise lifters have no counterpart
  - Fix: Wrap the call once in an inline `airlock({ classify, retryOnError: false })` that names the failure; see `#promise-interop`
- Effect.callback is replaced by a Promise executor inside an airlock
  - Fix: Call `resolve` for a value and `reject` for an error, and classify tagged failures; see `#promise-interop`
- The cancellation signal is not passed to `{{name}}`
  - Fix: Add `{ signal }` to the call, and take `signal` in the callback, to cancel the real request; see `#promise-interop`
- `resume` receives an effect that is not a plain succeed, fail or die
  - Fix: Call `resolve` with the value yourself inside the executor; see `#promise-interop`
- The catch mapping returns an effect, but `classify` must return an error value
  - Fix: Return the error object itself from `classify`; see `#promise-interop`
- The callback returns a finalizer that is not `Effect.sync`
  - Fix: Add `signal.addEventListener('abort', cleanup)` by hand; see `#promise-interop`

## migrate-resources

Severity: error. Autofix: applied by `--fix`. Presets: migrate-from-effect.

- Acquire and release of Effect have a counterpart
  - Fix: Write `await using x = await use(resource(acquire, release))` and read the value as `x.value`; see `#resources`
- A finalizer of Effect has no counterpart
  - Fix: Write `try { ... } finally { await use(shield(cleanup)); }`; see `#resources`
- A scope finalizer has no counterpart
  - Fix: Put a resource with a no-op acquire in its place: `await using f = await use(resource(op('registerCleanup')(async () => undefined), release))`; see `#resources`
- A scope is the body of an op
  - Fix: Drop `Effect.scoped`, because `await using` releases at the end of the body; see `#resources`
- `release` receives only the value, never the exit
  - Fix: Check the `kind` of the `Result` inside the using code (`ok`, `failure`, `defect`, `aborted`) and release by value; see `#resources`
- The release is not a function literal, so its effect cannot be seen
  - Fix: Write `resource(acquire, (x) => { ... })` with an `async` body; see `#resources`
- This resource call has a shape with no automatic rewrite
  - Fix: Write `await using x = await use(resource(acquire, release))` by hand; see `#resources`
- An argument still holds an Effect call that another migration rule rewrites first
  - Fix: Keep this call as it is, because the inner rule converts it first, then run `better-effect check --fix` again

## migrate-run

Severity: error. Autofix: applied by `--fix`. Presets: migrate-from-effect.

- Effect's runner rejects on failure, while `run` never rejects
  - Fix: Write `unwrap(await run(op, deps))` where the caller relied on the rejection; see `#running`
- The exit value of Effect is a cause tree, while `run` returns a flat result read by `kind`
  - Fix: Use `run` and switch on `kind` (`ok`, `failure`, `defect`, `aborted`); see `#running`
- A factory map is not a deps object
  - Fix: Create the deps with `wire(map)` and run the op with them; see `#running`
- `run` takes the deps as its second argument
  - Fix: Write `run(op, deps)` instead of providing them with `Effect.provide`; see `#running`
- The layer list in `Effect.provide` cannot supply a deps object
  - Fix: Pass the built services by hand in `provide(op, { db, log })`; see `#running`
- The operand of the synchronous runner is already a plain function
  - Fix: Replace the synchronous runner call with a direct call, as in `fn()`; see `#running`
- This use of the exit value has no automatic rewrite
  - Fix: Switch on `kind` (`ok`, `failure`, `defect`, `aborted`) instead; see `#running`
- The flipped failure is not awaited where it is run, so no failure read can be written
  - Fix: Write `await run(op, {})` and read `error` when `kind` is `'failure'` yourself; see `#running`
- An op is async and cannot be run synchronously
  - Fix: Make the caller async and write `unwrap(await run(op, {}))`; see `#running`
- The migration removes the `@effect/vitest` plugin that runs this test
  - Fix: Write a plain `it` that holds `assertOk(await run(program, deps, { clock }))`; see `#running`
- This file uses no form of the `@effect/vitest` plugin, only names of the runner
  - Fix: Import these names from `vitest`; see `#running`
- The plugin form `{{form}}` has no automatic rewrite
  - Fix: Write it by hand with `it` and the hooks of `vitest`; see `#running`
- `run` has no background fork
  - Fix: Run the op inside `scope` with `s.spawn`; see `#running`
- The operand is still an `Effect.gen`
  - Fix: Keep this call as it is, because `migrate-gen` converts the operand first, then run this rule again

## migrate-schedule

Severity: error. Autofix: applied by `--fix`. Presets: migrate-from-effect.

- Effect's schedule options map to explicit `retry` options
  - Fix: Write `times`, `delay` and `retryOnError` in the retry options; see `#retry`
- A retry around a deadline needs the `idempotent` mark
  - Fix: Add the `idempotent` mark to the call after you check that it is safe to repeat; see `#retry`
- Effect's `repeat` options map to `repeat(op, { times, delay })`
  - Fix: Write `repeat(op, { times, delay })` with the count and the wait; see `#retry`
- A fake error forces this retry
  - Fix: Use `retryIf` on the value and delete the fake error; see `#retry-on-value`
- The check retries through an error
  - Fix: Rewrite the check into `retryIf` on the value
- This schedule has no `retry` counterpart yet
  - Fix: Write `times` and `delay` in the retry options by hand; see `#retry`
- The predicate `{{predicate}}` cannot be read as a choice between error classes, and a wrong guess could stop a retry that is needed
  - Fix: Give the failures that are safe to retry a class of their own by hand, and name it, as in `retryOnError: ['Unavailable']`; see `#retry`
- This duration is not a constant
  - Fix: Pass the number of milliseconds as `delay`, computed by hand; see `#retry`

## migrate-schema

Severity: error. Autofix: applied by `--fix`. Presets: migrate-from-effect.

- An Effect struct schema has a direct counterpart
  - Fix: Write `z.object({ ... })` from `zod/mini`; see `#rule-migrate-schema`
- An Effect string schema has a direct counterpart
  - Fix: Write `z.string()`; see `#rule-migrate-schema`
- An optional key is an optional schema in the shape
  - Fix: Write `z.optional(schema)`; see `#rule-migrate-schema`
- A custom message is the `error` parameter of the schema
  - Fix: Pass the message as the `error` option, as in `z.string({ error: 'message' })`; see `#rule-migrate-schema`
- A message for a missing key is an `error` callback that looks at the input
  - Fix: Write `z.string({ error: (issue) => (issue.input === undefined ? 'missing key message' : 'type message') })`; see `#rule-migrate-schema`
- This annotation has no counterpart
  - Fix: Write the `z` schema by hand without this annotation; see `#rule-migrate-schema`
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
- This filter is an async or generator function: it returns a promise or an iterator, never `true` or a message
  - Fix: Write a synchronous test, as in `z.refine<T>(test, { error: 'message' })`, and move async work out of the schema into the op that calls `decode(schema)(input)`; an exception the test throws still propagates as a defect; see `#rule-migrate-schema`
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
  - Fix: Delete the formatter and read `issues` directly; see `#rule-migrate-schema`
- The first issue message is read from `issues` directly
  - Fix: Write `error.issues[0]?.message`; see `#rule-migrate-schema`
- Formatting the whole issue list can expose the rejected input
  - Fix: Write `formatIssues(error.issues, { includeInput: true })` and check that the input is not secret; see `#rule-migrate-schema`
- This formatter is used as a value
  - Fix: Call `formatIssues(issues)` by hand; see `#rule-migrate-schema`
- A transformation, class or brand has no automatic rewrite
  - Fix: Write a `z.codec` by hand and read the report entry; see `#rule-migrate-schema`
- A tagged struct schema is an object schema with a `kind` literal
  - Fix: Write `z.object({ kind: z.literal('Circle'), ... })` from `zod/mini`; see `#rule-migrate-schema`
- A tagged union schema is a discriminated union on `kind`
  - Fix: Write `z.discriminatedUnion('kind', [Circle, Square])` from `zod/mini`; see `#rule-migrate-schema`
- This tagged schema has no automatic rewrite: it needs a different literal tag for each member, and plain fields with no `kind` and no `_tag`
  - Fix: Write `z.object({ kind: z.literal('Circle'), ... })` by hand, and `z.discriminatedUnion('kind', [...])` for a union; see `#rule-migrate-schema`
- This tagged schema keeps `_tag`, because `kind` is not safe here: it, or a schema of the same union, is exported, decoded, encoded, used as a value or not mapped, or a comment or another `z` is in the way
  - Fix: Write the `kind` schema by hand, with a `z.codec` that maps `_tag` to `kind` where the other side still sends `_tag`; see `#rule-migrate-schema`
- A `Model.Class` has no automatic rewrite yet
  - Fix: Write the sibling schemas by hand: `User = z.object({ ... })`, `UserInsert = z.omit(User, { id: true })`, `UserUpdate = z.partial(UserInsert)`, `UserJson = z.omit(User, { passwordHash: true })`, from `zod/mini`; see `#rule-migrate-schema`

## migrate-services

Severity: error. Autofix: applied by `--fix`. Presets: migrate-from-effect.

- A service class is a plain interface in the deps object
  - Fix: Declare an interface and read it as `deps.<key>`; see `#services-wire`
- The static layer becomes a factory entry
  - Fix: Write an exported map entry `{ key: factory }` for `wire`; see `#services-wire`
- A layer becomes a factory entry
  - Fix: Write `{ key: () => value }` and pass the map to `wire`; see `#services-wire`
- Merged layers are merged factory maps
  - Fix: Put the maps into one object with `...` spreads; see `#services-wire`
- The service named as the R of an effect type is a key of the deps object
  - Fix: Write `{ <key>: X }` and import `X` as a type; see `#services-wire`
- A `Layer.Layer<X>` return type is the factory map of the entry
  - Fix: Write `{ <key>: () => X }`; see `#services-wire`
- A `Layer.Layer<X, E>` return type has no factory map counterpart, because the error comes from the factory
  - Fix: Drop the `Layer.Layer<X, E>` annotation and let the type be inferred; see `#services-wire`
- A `Layer.Layer<...>` parameter holds a factory map now, and a map has no error or requirement arguments
  - Fix: Write `Record<string, (deps: never) => unknown>` as the parameter type; see `#services-wire`
- A managed runtime is a `wire` handle, built lazily on first use
  - Fix: Use `wire(factories, { onBuildFailure: 'keep' })` and `unwrap(await run(op, deps))`; see `#services-wire`
- A static layer of a service class is an exported factory constant
  - Fix: Replace the use with the factory constant named after the service and the member, and add its `import`; see `#services-wire`
- An imported service class is only a type now
  - Fix: Import it with a `type` specifier, and add the factory constants that the file uses; see `#services-wire`
- This layer use has no per-file rewrite
  - Fix: Write the dependency by hand as a factory `function`; see `#services-wire`
- This service member has no counterpart on an interface
  - Fix: Move the member to a plain `function` by hand; see `#services-wire`
- An argument still holds an Effect call that another migration rule rewrites first
  - Fix: Keep this call as it is, because the inner rule converts it first, then run `better-effect check --fix` again

## migrate-tagged-error

Severity: error. Autofix: applied by `--fix`. Presets: migrate-from-effect.

- This failure class extends Effect's tagged error
  - Fix: Write `class X extends NamedError('X')<Fields> {}` from `@better-effect/core`; see `#tagged-errors`
- This class extends Effect's untagged error
  - Fix: Write `class X extends NamedError('X')<Fields> {}` with the class name as tag; see `#tagged-errors`
- A tagged data class has no counterpart
  - Fix: Write a plain class with `readonly kind = 'T'` and readonly fields set in the constructor; see `#tagged-errors`
- A data class has no counterpart
  - Fix: Write a plain `class` with `readonly` fields set in the `constructor`; see `#tagged-errors`
- The old class compared by structure, the plain class compares by reference
  - Fix: Compare the fields with `===` where equality matters; see `#tagged-errors`
- An anonymous class has no name to use as the tag
  - Fix: Name the class, then write `NamedError('Name')`; see `#tagged-errors`
- The fields of this data class are not an object type literal
  - Fix: Write the fields as `readonly` properties and a `constructor` by hand; see `#tagged-errors`
- A schema-backed error has no automatic rewrite
  - Fix: Write a `NamedError` class plus a plain decoder; see `#tagged-errors`
- A failure is told apart by `name`, not by the old `_tag` field
  - Fix: Compare `e.name === 'Name'` where the old code compared `_tag`, and write `switch (e.name)` for a switch; see `#tagged-errors`
- This failure is serialised as a whole, and the new failure has `name` where the old one had `_tag`
  - Fix: Write the encoder by hand so that it reads `name` where the old one read `_tag`; see `#tagged-errors`

## migrate-time

Severity: error. Autofix: applied by `--fix`. Presets: migrate-from-effect.

- A duration is a number of milliseconds, not an Effect value
  - Fix: Write the millisecond value, e.g. `5_000`; see `#time`
- The ambient clock is `now()` in the op context
  - Fix: Use `now()` instead of `Clock.currentTimeMillis`; see `#time`
- Random numbers come from `random()` in the op context
  - Fix: Use `random()` instead of `Random.next`, with plain arithmetic for a range; see `#time`
- A pinned clock layer is a fake clock passed to the run
  - Fix: Use `fakeClock({ now, sleep: 'real' })` and `run(op, deps, { clock })`; see `#time`
- A seed is a fake random passed to the run, and it draws other values than Effect did
  - Fix: Use `run(op, deps, { random: fakeRandom({ seed }) })` and update the expected values; see `#time`
- TestClock moves with async mover calls
  - Fix: Write `await clock.advance(ms)` to move by a delta and `await clock.setTime(time)` to move to a time; see `#time`
- This duration text is not a plain literal of the duration grammar
  - Fix: Wrap it in `parseDurationMs(text)` from the generated duration helper; see `#time`
- This duration has no automatic rewrite
  - Fix: Write the number of milliseconds by hand, e.g. `5_000`; see `#time`
- This clock use has no automatic rewrite
  - Fix: Create `const clock = fakeClock({ now, sleep })` and pass `{ clock }` as the third argument of `run`; see `#time`
- This random use has no automatic rewrite
  - Fix: Write it by hand over `random()` from the op context; see `#time`
- The clock is provided to a runner that is not migrated yet
  - Fix: Keep this call as it is, because `migrate-run` converts the runner first, then run this rule again

## name-your-ops

Severity: error. Autofix: editor suggestion. Presets: recommended, strict, migrate-from-effect.

- An op is defined without a name, so its span, its stack frame and `liveOps` cannot say which op it is
  - Fix: name it where it is defined, `op<Spec>('chargeCard')(async ({ use, fail, deps, signal }) => ...)`; use `traced('name', x)` only for an extra span
- The constant that holds the op already has a good name
  - Fix: use `{{name}}` as the name of the op

## naming-convention

Severity: error. Autofix: none. Presets: recommended-type-checked, strict-type-checked. A configured third-party rule.

- A boolean property starts with `is`, or an initialism is written as a word (`Json`, `Url`)
  - Fix: Name the state without `is` (`closed`, not `isClosed`), and write the initialism in capitals (`toJSON`, `baseURL`)

## no-ambient-clock

Severity: warn. Autofix: editor suggestion. Presets: recommended, strict, migrate-from-effect.

- `Date.now`, `new Date`, `setTimeout`, `setInterval` or `Math.random` inside an op cannot be controlled in tests
  - Fix: Replace the ambient call with `now()` for the time, `await sleep(ms)` for a wait and `random()` for a random number, all from the op context
- `crypto.randomUUID` inside an op makes an ID that tests cannot predict
  - Fix: Declare `deps: { ids: IdSource }` on the op with `IdSource` from `@better-effect/core`, call `deps.ids.randomUUID()`, wire `cryptoIds` from `@better-effect/core` in the app, pass `fakeIds({ seed: 1 })` from `@better-effect/test` in tests, and do not write your own ID wrapper; see `#rule-no-ambient-clock`
- `crypto.getRandomValues` inside an op makes random bytes that tests cannot predict
  - Fix: Declare `deps: { ids: IdSource }` on the op with `IdSource` from `@better-effect/core`, call `deps.ids.randomBytes(length)` for a new `Uint8Array`, wire `cryptoIds` from `@better-effect/core` in the app, pass `fakeIds({ seed: 1 })` from `@better-effect/test` in tests, and do not write your own ID wrapper; see `#rule-no-ambient-clock`
- The op context has a clock that tests can control
  - Fix: Use `now()` from the op context
- The op context has a random source that tests can seed
  - Fix: Use `random()` from the op context

## no-ambient-deps

Severity: warn. Autofix: none. Presets: recommended, strict, migrate-from-effect.

- An op reads `{{name}}`, a global or module-level singleton, instead of its deps, so the compiler cannot see the dependency
  - Fix: add it to the app's `deps.ts` and to the op's declared deps and read it from `deps`

## no-array-constructor

Severity: error. Autofix: none. Presets: strict-type-checked. A configured third-party rule.

- `new Array(...)` is ambiguous, because one number sets the length and other values become items
  - Fix: Write an array literal, as in `[a, b]`

## no-array-delete

Severity: error. Autofix: none. Presets: strict-type-checked. A configured third-party rule.

- `delete` on an array item leaves a hole and keeps the length
  - Fix: Use `items.splice(index, 1)`

## no-async-promise-executor

Severity: error. Autofix: none. Presets: recommended, strict. A configured third-party rule.

- The executor of `new Promise` is `async`, so a throw inside it is not a rejection and the promise stays pending
  - Fix: Remove `async` from the executor

## no-base-to-string

Severity: error. Autofix: none. Presets: strict-type-checked. A configured third-party rule.

- A value without its own `toString` becomes `[object Object]` in a string
  - Fix: Write the fields you need, as in `user.name`

## no-catch-all-in-op

Severity: error. Autofix: editor suggestion. Presets: recommended, strict, migrate-from-effect.

- A bare `catch` turns every error, including defects, into a typed failure
  - Fix: use `recover` and list the error names you handle; let defects pass through
- This catch handles every error
  - Fix: add a check on `name` and rethrow the rest

## no-comments

Severity: error. Autofix: applied by `--fix`. Presets: none.

- This comment is not a workaround link or a tool directive, and our code carries no other comments
  - Fix: Delete the comment and put what it says into a name, as in `const retryDelay = 100`
- This workaround comment is not exactly "workaround: \<https URL or #issue>"
  - Fix: Write `// workaround: #<issue>` and nothing else on the line
- This tool directive gives no reason
  - Fix: Add `-- <why the directive applies here>` after it
- This doc comment is not on an exported declaration of the public entry
  - Fix: Delete the `/** */` block; internal code, members and bodies carry no doc comments (DL-217)
- This doc comment of a public export does not have its allowed shape, which is one summary sentence, optional @deprecated or @internal, and one @see link, with the summary and the link optional next to `@mirrors <target>`: {{problem}}
  - Fix: Write one summary sentence and `@see <https link to the doc page>`, which a block with `@mirrors <target>` does not need; move examples and other prose to the doc page
- The @mirrors tag of this doc comment is not one `@mirrors <target>` with no text after the target: {{problem}}
  - Fix: Write `@mirrors <target>` once with no text after the target, as in `@mirrors @standard-schema/spec`; a block with this tag needs no summary and no `@see`

## no-conflicting-dep-names

Severity: error. Autofix: none. Presets: none.

- The dep `{{name}}` is declared with different types in one package: {{places}}, so one `wire` map cannot serve all of them and a reader cannot trust the name
  - Fix: rename one of the deps in its `deps` object so each name has one type

## no-confusing-void-expression

Severity: error. Autofix: none. Presets: strict-type-checked. A configured third-party rule.

- A call that returns nothing is used as a value
  - Fix: Move the call into a statement of its own, as in `log(message);`

## no-deprecated

Severity: error. Autofix: none. Presets: strict-type-checked. A configured third-party rule.

- The code uses an API that is marked `@deprecated`
  - Fix: Use the replacement that the `@deprecated` note names

## no-detached-work

Severity: error. Autofix: none. Presets: recommended, strict, migrate-from-effect.

- Work is started outside the structured scope (`queueMicrotask`, `setTimeout` or `setImmediate` callbacks that call ops, `void run(...)`), so nobody waits for it or cancels it
  - Fix: Use `waitUntil(op)` on the op context so the app owns the work; where no op context exists, give `run` a `waitUntil` sink

## no-duplicate-enum-values

Severity: error. Autofix: none. Presets: strict-type-checked. A configured third-party rule.

- Two members of an enum have the same value
  - Fix: Give each member its own value, as in `Open = 1, Closed = 2`

## no-duplicate-error-name

Severity: error. Autofix: none. Presets: recommended, strict, migrate-from-effect.

- Two failure classes carry the same `name` string, so they merge in `recover` and on the wire
  - Fix: rename one class; the `name` equals the class name

## no-duplicate-type-constituents

Severity: error. Autofix: none. Presets: strict-type-checked. A configured third-party rule.

- A union or an intersection lists the same type twice
  - Fix: Remove the second copy, as in `A | B` instead of `A | B | A`

## no-duration-string

Severity: error. Autofix: applied by `--fix`. Presets: recommended, strict, migrate-from-effect.

- A duration is written as a string such as `"5 seconds"`, but durations are plain milliseconds
  - Fix: Write the number of milliseconds, for example `5_000`

## no-dynamic-delete

Severity: error. Autofix: none. Presets: strict-type-checked. A configured third-party rule.

- `delete` with a computed key removes a property that the type still lists
  - Fix: Use a `Map` and call `map.delete(key)`

## no-dynamic-span-name

Severity: warn. Autofix: none. Presets: strict.

- A span name is built at run time, so cardinality explodes in the tracing backend
  - Fix: use a literal name and put ids in `attributes`

## no-effect-data-shape

Severity: error. Autofix: none. Presets: recommended, strict, migrate-from-effect.

- An object or comparison uses an Effect data shape (`_tag` of `'Some'`, `'None'`, `'Left'`, `'Right'`, `'Success'` or `'Failure'`), but better-effect uses plain data
  - Fix: Use `T | undefined` for a missing value, a `Result` (`ok` / `err`) for success and failure, and `{ kind }` for your own variants

## no-effect-import

Severity: error. Autofix: none. Presets: migrate-from-effect.

- This file still imports Effect (`effect`, `@effect/*`)
  - Fix: Run `better-effect upgrade`

## no-empty

Severity: error. Autofix: none. Presets: recommended, strict, migrate-from-effect. A configured third-party rule.

- A block is empty; an empty `catch` swallows the error and the outcome is lost
  - Fix: Handle the error: convert it with `recover`, keyed by error `name`

## no-empty-object-type

Severity: error. Autofix: none. Presets: strict-type-checked. A configured third-party rule.

- The type `{}` accepts every value except `null` and `undefined`
  - Fix: Replace `{}` with the type you mean, as in `Record<string, never>` for an object with no keys

## no-error-reporting-fields

Severity: warn. Autofix: none. Presets: recommended, strict, migrate-from-effect.

- This error class carries the reporting field `{{field}}`, but how an error is reported is decided at the edge, not on the error
  - Fix: remove the field and add the error to the `exitCode` map of process-main, kept complete with `satisfies`

## no-escaping-lease-value

Severity: warn. Autofix: none. Presets: recommended, strict, migrate-from-effect.

- `lease.value` is stored or returned past the lease block, so it may be disposed when used
  - Fix: Keep every use of `lease.value` inside the lease block

## no-eval

Severity: error. Autofix: none. Presets: recommended, strict. A configured third-party rule.

- `eval` runs a string as code, which the type checker, the debugger and type stripping cannot see
  - Fix: Pass a function instead of a code string; read data with `JSON.parse`

## no-explicit-any

Severity: error. Autofix: none. Presets: strict-type-checked. A configured third-party rule.

- `any` turns the type checker off for this value
  - Fix: Use `unknown` and narrow the value before you read it

## no-extra-non-null-assertion

Severity: error. Autofix: none. Presets: strict-type-checked. A configured third-party rule.

- Two `!` assertions stand in a row, and the second one does nothing
  - Fix: Remove both `!` and narrow the value

## no-extraneous-class

Severity: error. Autofix: none. Presets: strict-type-checked. A configured third-party rule.

- A class is empty, or holds only static members, so it is used as a namespace
  - Fix: Replace the class with functions and constants of the module, as in `export const parse = ...`

## no-fail-without-return

Severity: error. Autofix: applied by `--fix`. Presets: recommended, strict, migrate-from-effect.

- `fail(...)` is not returned, so the code below it still runs and the op may end ok
  - Fix: Write `return fail(...)`

## no-floating-op

Severity: error. Autofix: applied by `--fix`. Presets: recommended, strict, migrate-from-effect.

- The result of `use`, `fail`, `settle` or `run` is dropped, or an op is built and never run, so its failure is lost
  - Fix: Put `await` in front of it
- The result of `use`, `fail`, `settle` or `run` is dropped, or an op is built and never run, so its failure is lost
  - Fix: Put `await` in front of it; in a callback that returns `void`, run each op with `await use(<op>)` in a `for...of` loop
- This op is returned, not run, so the outer op ends ok with an op that nobody runs
  - Fix: Write `return await use(<op>)`; an op body that hands out an op on purpose disables this rule with a reason
- A promise chain on the result of `use` is dropped, and its `.then`, `.catch` or `.finally` handler can swallow a defect
  - Fix: Await `use(<op>)` on its own and use its value after that; read a typed failure with `settle`, and let a defect reach the caller
- This op is built but never run
  - Fix: Wrap it as `await use(<expr>)`

## no-floating-promises

Severity: error. Autofix: none. Presets: recommended-type-checked, strict-type-checked. A configured third-party rule.

- A promise is created and neither awaited nor handled
  - Fix: Put `await` in front of the promise, and start a program with `runMain` from `@better-effect/core`

## no-floating-spawn

Severity: error. Autofix: none. Presets: recommended, strict, migrate-from-effect.

- `s.spawn(...)` is used on a scope handle that outlives the scope body (stored, returned, used in a timer or callback), so the child has no owner to wait for it
  - Fix: Spawn only inside the `scope` callback and keep `s` local

## no-for-in-array

Severity: error. Autofix: none. Presets: strict-type-checked. A configured third-party rule.

- `for...in` over an array walks the keys as strings, and not the items
  - Fix: Use `for (const item of items)`

## no-foreign-fail

Severity: error. Autofix: none. Presets: recommended, strict, migrate-from-effect.

- this `fail(...)` belongs to op '{{outer}}' and runs inside op '{{inner}}', so it ends the run as a defect
  - Fix: use this op's own `fail` and declare the error in this op's spec
- this `use(...)` belongs to op '{{outer}}' and runs inside op '{{inner}}', so a failure of its sub-op ends the run as a defect
  - Fix: use this op's own `use` and declare the errors and deps of the sub-op in this op's spec

## no-generated-empty-object-type

Severity: error. Autofix: none. Presets: strict-type-checked. A configured third-party rule.

- A type operation resolves to `{}`, which accepts almost every value
  - Fix: Write the intended type, as in `Record<string, never>`

## no-generator-ops

Severity: error. Autofix: none. Presets: recommended, strict, migrate-from-effect.

- An op body is a generator (`function*`, `yield*`), but op bodies are plain async functions
  - Fix: Rewrite it as `async` with `await use(...)`
- An Effect generator (`Effect.gen`, `Effect.fn`) is still in the code, but op bodies are plain async functions
  - Fix: Run `better-effect upgrade`; the `migrate-gen` rule converts the generator

## no-generic-airlock

Severity: error. Autofix: none. Presets: none.

- The exported function `{{fn}}` runs its parameter `{{callback}}` through an airlock, so the library call stays in the caller and the border checks nothing
  - Fix: wrap the library call itself in the airlock; use `settleSync` / `settle` in a caller that must run any callback

## no-generic-error

Severity: error. Autofix: none. Presets: recommended, strict, migrate-from-effect.

- A bare `new Error(...)` in app code has no name to recover by and no typed fields
  - Fix: Declare `class X extends NamedError('X')<{ ... }> {}` in the same file, under a short name that says what went wrong, and `fail(new X(...))`; `new TypeError(...)` / `new AggregateError(...)` stay allowed, and tests are exempt
- `class {{name}} extends {{base}}` has no literal `name` and no typed fields, so callers cannot match it exhaustively
  - Fix: Replace `extends {{base}}` with `extends NamedError('{{name}}')<{ ... }>` and put the class fields in the type argument. Import `NamedError` from `@better-effect/core`

## no-hand-rolled-cache

Severity: error. Autofix: none. Presets: recommended, strict, migrate-from-effect.

- `{{entry}}` is returned only while its stored time `{{time}}` is younger than the clock, so this op holds a hand-written time-to-live cache, which only a cache that other processes share (a file store) may keep, with an inline disable that gives the reason (DL-368)
  - Fix: move the load into an op factory and wrap it in `memo` from `@better-effect/cache`: `const loadUser = memo((id: string) => fetchUser(id), { key: (id) => id, ttl: 60_000 })`, where `fetchUser` returns an op

## no-handle-in-op-body

Severity: warn. Autofix: none. Presets: recommended, strict, migrate-from-effect.

- `memo`, `batch`, `lazy`, `resourceMap` or `wire` is created inside an op, so every run builds a new cache
  - Fix: Create it once in a `wire` factory

## no-ignored-outcome

Severity: warn. Autofix: editor suggestion. Presets: recommended, strict, migrate-from-effect.

- The result of `run` or `settle` is dropped or never checked on `kind`, so a failure, an abort or a defect is lost
  - Fix: check `kind` of the result before you use the value
- A test drops the result of `run` or `settle`
  - Fix: wrap the awaited call in `assertOk(...)`

## no-implied-eval

Severity: error. Autofix: none. Presets: recommended-type-checked, strict-type-checked. A configured third-party rule.

- A string is passed where a function is expected, so it is run as code
  - Fix: Pass a function, as in `() => work()`, instead of a string

## no-instanceof-failure

Severity: error. Autofix: applied by `--fix`. Presets: recommended, strict, migrate-from-effect.

- `instanceof` on a tagged failure breaks when the failure crossed a process or a second package copy
  - Fix: compare `e.name === 'Name'`

## no-instant-network-retry

Severity: warn. Autofix: none. Presets: recommended, strict, migrate-from-effect.

- A retry of a network call has no delay, so a failing service is hit again at once
  - Fix: Add `delay: <milliseconds>` to the retry options

## no-invalid-void-type

Severity: error. Autofix: none. Presets: strict-type-checked. A configured third-party rule.

- `void` stands outside a return type, where it says nothing about the value
  - Fix: Use `undefined` instead of `void`

## no-io-outside-op

Severity: error. Autofix: none. Presets: none.

- The function `{{fn}}` does I/O outside an op, so no cancellation, timeout or retry can reach `{{call}}`
  - Fix: make `{{fn}}` an op: `op('<name>')(async ({ signal }) => { … {{call}} … })`, and start it with `run(<op>)` at the edge (`runMain` at program start)

## no-leaked-secret

Severity: error. Autofix: none. Presets: recommended, strict, migrate-from-effect.

- `reveal(x)` is used in a log, template string, `JSON.stringify`, span attribute or failure, which would print the secret
  - Fix: call `reveal` only at the last step, at the boundary that needs the raw value
- `reveal(...)` is called in a file that is not listed in `allowRevealIn`
  - Fix: move the `reveal(...)` call into a file listed in `allowRevealIn`

## no-leaky-failure-body

Severity: warn. Autofix: none. Presets: strict, strict-type-checked.

- A numeric status shorthand sends every field of `{{tag}}`, which has the sensitive field `{{field}}`
  - Fix: write a mapper that picks only the public fields of `{{tag}}`

## no-magic-option-values

Severity: warn. Autofix: none. Presets: none.

- The option `{{name}}` is set to an inline number, so nobody can find or tune it in one place
  - Fix: move the number into a named `const` next to the use and pass the `const`; 0 and 1 may stay inline
- The deadline of `timeout` is an inline number, so nobody can find or tune it in one place
  - Fix: move the number into a named `const` next to the use and pass the `const`; 0 and 1 may stay inline

## no-manual-cause

Severity: error. Autofix: applied by `--fix`. Presets: strict.

- This code reads the cause of `{{result}}` by hand, so a new failed `Result` kind can be missed
  - Fix: call `causeOf({{result}})` from `@better-effect/core`

## no-manual-release

Severity: warn. Autofix: editor suggestion. Presets: recommended, strict, migrate-from-effect.

- `release()`, `dispose()` or `[Symbol.dispose]()` is called by hand on a lease, permit or resource, so cleanup may run twice or be skipped
  - Fix: Declare it with `await using` and let the scope release it
- The block that declares the binding already releases it
  - Fix: Delete the manual `release()` call

## no-meaningless-void-operator

Severity: error. Autofix: none. Presets: strict-type-checked. A configured third-party rule.

- The `void` operator is applied to a value that is already `undefined`
  - Fix: Remove the `void` operator

## no-misused-new

Severity: error. Autofix: none. Presets: strict-type-checked. A configured third-party rule.

- An interface declares `constructor`, or a class declares `new`, and neither one builds an object
  - Fix: Declare a class with a `constructor`

## no-misused-promises

Severity: error. Autofix: none. Presets: recommended-type-checked, strict-type-checked. A configured third-party rule.

- A promise is passed where a plain value or a synchronous callback is expected
  - Fix: Put `await` on the promise before the call

## no-misused-spread

Severity: error. Autofix: none. Presets: strict-type-checked. A configured third-party rule.

- A spread of a string, a promise, a `Map` or a class instance does not copy what it seems to copy
  - Fix: Convert the value first, as in `Object.fromEntries(map)`

## no-mixed-breakers

Severity: error. Autofix: none. Presets: recommended, strict, migrate-from-effect.

- This package imports the breaker of `{{found}}` and also the breaker of `{{other}}` at {{where}}, so two breakers can trip on the same calls with different rules
  - Fix: remove the import of `{{found}}` and wrap these calls with the breaker of `{{other}}`, so the package keeps one breaker

## no-mixed-enums

Severity: error. Autofix: none. Presets: strict-type-checked. A configured third-party rule.

- An enum mixes number members and string members
  - Fix: Give every member a value of one type, as in `Low = 1, High = 2`

## no-mixed-rate-limiters

Severity: error. Autofix: none. Presets: recommended, strict, migrate-from-effect.

- This package imports the rate limiter of `{{found}}` and also the rate limiter of `{{other}}` at {{where}}, so the same calls can be limited twice with different rules
  - Fix: remove the import of `{{found}}` and limit these calls with the rate limiter of `{{other}}`, so the package keeps one rate limiter

## no-name-class-mismatch

Severity: error. Autofix: editor suggestion. Presets: recommended, strict, migrate-from-effect.

- The class name and the string given to `NamedError` differ, so logs and `name` disagree
  - Fix: make the string given to `NamedError` equal to the class name
- A failure class extends an error class directly
  - Fix: Use `NamedError(name)` as the base class instead of the error class
- This class still extends an Effect tagged error
  - Fix: Rewrite it to `NamedError(name)`
- The string given to `NamedError` differs from the class name
  - Fix: Replace the string given to `NamedError` with the class name
- The class does not extend `NamedError`
  - Fix: Use `NamedError('<ClassName>')<{}>` as the base class

## no-namespace

Severity: warn. Autofix: none. Presets: recommended, strict. A configured third-party rule.

- A namespace is declared, but only erasable syntax is allowed
  - Fix: Replace the `namespace` with a module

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
  - Fix: Write the function in the source, as in `(x) => x + 1`, and pass it

## no-non-null-asserted-nullish-coalescing

Severity: error. Autofix: none. Presets: strict-type-checked. A configured third-party rule.

- A `!` before `??` says that the value is never missing, so the fallback looks dead
  - Fix: Remove the `!` before `??`

## no-non-null-asserted-optional-chain

Severity: error. Autofix: none. Presets: strict-type-checked. A configured third-party rule.

- A `!` after an optional chain claims that the chain is never `undefined`
  - Fix: Remove the `!` and handle the `undefined` case

## no-non-null-assertion

Severity: error. Autofix: none. Presets: strict-type-checked. A configured third-party rule.

- A `!` tells the compiler that a value is present, and nothing checks it
  - Fix: Check the value with `if (value === undefined)` before you use it

## no-nonexhaustive-switch

Severity: error. Autofix: applied by `--fix`. Presets: recommended, strict, migrate-from-effect.

- A `switch` on an error's `name` or on `kind` has no exhaustive default, so a new failure falls through silently
  - Fix: add `default: return x satisfies never;`

## no-ok-flag-union

Severity: warn. Autofix: none. Presets: none.

- The type `{{name}}` is a local result type on an `ok` flag, so a failure, a defect and an abort all read as `ok: false`, and plain data is told apart by `kind`, not `ok`
  - Fix: use `Result` from `@better-effect/core`

## no-orphan-promise

Severity: error. Autofix: none. Presets: recommended, strict, migrate-from-effect, recommended-type-checked, strict-type-checked.

- A promise is started inside an op and not awaited, returned or given to a scope, so cancel cannot reach it (`void p` and `.catch(() => {})` do not count)
  - Fix: Put `await` in front of it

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
  - Fix: Use `await use(all([...]))`
- Run the ops through the core combinator instead of the `Promise` one
  - Fix: Replace the call with `use(<combinator>([...]))` of the matching core combinator

## no-promise-executor-return

Severity: error. Autofix: none. Presets: strict. A configured third-party rule.

- The executor of `new Promise` returns a value, which is ignored, so the promise is never resolved with it
  - Fix: Call `resolve(value)` inside a block body and return nothing

## no-race-with-sleep

Severity: warn. Autofix: none. Presets: strict.

- `{{race}}` is a hand-written timeout, so callers never see a `TimeoutLimitError`
  - Fix: Replace `{{race}}` with `{{replacement}}`. Add `TimeoutLimitError` to the op's `errors`
- `{{race}}` is a hand-written timeout, so callers never see a `TimeoutLimitError`
  - Fix: Replace `{{race}}` with `{{replacement}}`, with the same delay in place of `…`. Add `TimeoutLimitError` to the op's `errors`

## no-raw-library-call

Severity: warn. Autofix: none. Presets: recommended, strict, migrate-from-effect.

- Inside an op, a promise from an npm package is awaited directly, so its errors are untyped and the signal is not passed
  - Fix: Wrap it in the library's airlock so errors are typed and the signal is passed: create `airlocks/<lib>.ts` from the recipe in the agent guide

## no-raw-throw

Severity: error. Autofix: none. Presets: none.

- a `throw` statement is banned: `panic` is the one place that throws, so every throw is easy to find
  - Fix: return the failure with `fail` in an op

## no-redundant-type-constituents

Severity: error. Autofix: none. Presets: strict-type-checked. A configured third-party rule.

- A member of a union or an intersection has no effect, because another member covers it
  - Fix: Remove the member that has no effect, as in `unknown` instead of `unknown | string`

## no-renamed-api

Severity: error. Autofix: applied by `--fix`. Presets: recommended, strict, migrate-from-effect.

- `{{from}}` is the old name of `{{to}}`
  - Fix: Write `{{to}}`

## no-repo-paths

Severity: error. Autofix: none. Presets: none.

- `{{path}}` names `{{folder}}`, a top-level folder of the repository, as a path segment, so the package depends on the layout of the repository
  - Fix: move `{{path}}` to the repository config and pass it in as an option
- `{{path}}` names `{{file}}`, a file at the root of the repository, so the package depends on the layout of the repository
  - Fix: pass the location of `{{file}}` in as an argument from the repository config

## no-require-imports

Severity: error. Autofix: none. Presets: strict-type-checked. A configured third-party rule.

- `require()` loads a module in a way that an ES module cannot use
  - Fix: Use an `import` statement

## no-result-in-factory

Severity: error. Autofix: none. Presets: recommended, strict, migrate-from-effect.

- A `wire` factory returns a `Result` (`ok(...)`, `err(...)` or a `{ kind }` object), which would be stored as the dependency itself
  - Fix: Use `fail` of the factory context to raise the failure instead of returning a `Result`
- A `wire` factory returns an op, which would be stored as the dependency and never run
  - Fix: Run it with `await use(op)` of the factory context and return its value

## no-retry-if

Severity: error. Autofix: applied by `--fix`. Presets: recommended, strict, migrate-from-effect, recommended-type-checked, strict-type-checked.

- `retryIf` decides on the returned value, but the types show this predicate takes the error
  - Fix: Rename the key to `retryOnError`
- `retryIf` decides on the returned value, but the types show this predicate takes the error, and as written it does not fit `retryOnError`
  - Fix: Move the predicate to `retryOnError`, widen its parameter to every error of the op and return a `boolean`
- `retryIf` decides on the returned value, but the types show this predicate takes the error, and `retryOnError` is already set
  - Fix: Move this check into `retryOnError` and remove `retryIf`

## no-runtime-sniffing

Severity: error. Autofix: none. Presets: none.

- `{{name}}` reads the name or version of the runtime, so the code depends on which runtime runs it instead of on what the runtime can do
  - Fix: check for the feature itself, as in `typeof Uint8Array.fromBase64 === 'function'`

## no-settled-as-catch

Severity: error. Autofix: none. Presets: none.

- `Promise.allSettled` with one item is a hidden `catch`: it folds bugs and aborts into the same rejected result as an expected failure
  - Fix: put the call in an `airlock` in `src/airlocks/`, start the op that it returns with `run`, and read the `kind` of the result
- `Promise.allSettled` with one item in an op body is a hidden `catch`: it folds bugs and aborts into the same rejected result as an expected failure
  - Fix: put the call in an `airlock` in `src/airlocks/`, await `use(settle(load))` with `load` as the op that it returns, and read the `kind` of the result
- `Promise.allSettled` with one item in an `airlock` callback hides the error: `classify` never sees it, and no retry starts
  - Fix: await the call itself in the callback of the `airlock`, and map its error in the `classify` option
- `Promise.allSettled` around one `use` call is a hidden `catch`: it folds bugs and aborts into the same rejected result as an expected failure
  - Fix: wrap the op in `settle`, as in `await use(settle(load))`, and read the `kind` of the result
- `Promise.allSettled` around one `run` call hides its result: `run` already resolves to a result for a failure, an abort and a defect
  - Fix: await the `run` call itself and read the `kind` of its result
- `Promise.allSettled` around a `new Promise` that only resolves with a synchronous call is a hidden `catch`
  - Fix: call `settleSync` with a function that makes the call, as in `settleSync(() => JSON.parse(text))`, and read the `kind` of the result

## no-shadow

Severity: error. Autofix: none. Presets: strict-type-checked. A configured third-party rule.

- A variable hides a variable of an outer scope that has the same name
  - Fix: Rename the inner variable, as in `innerCount` inside the scope of `count`

## no-shared-op-state

Severity: warn. Autofix: none. Presets: recommended, strict, migrate-from-effect.

- An op writes to state that outlives one run, so a retry or a memo re-run sees half-finished data
  - Fix: keep the state in a `const` inside the op body

## no-signal-swallow

Severity: warn. Autofix: editor suggestion. Presets: recommended, strict, migrate-from-effect.

- This catch or ignored result eats an abort, so a cancelled run carries on as if nothing happened
  - Fix: Rethrow the abort in the handler with `if (signal.aborted) throw error;`
- Rethrow the abort before the catch block handles the error
  - Fix: Add `if (signal.aborted) throw error;` as the first statement of the catch block

## no-suspicious-duration

Severity: warn. Autofix: editor suggestion. Presets: recommended, strict, migrate-from-effect.

- A number under 50 is passed as milliseconds, which is almost always seconds
  - Fix: Write the value in ms, for example `30_000`
- The number reads as seconds
  - Fix: Replace it with the value in milliseconds, for example `30_000`
- The number is meant in milliseconds
  - Fix: Add the unit comment `/* ms */` right after the number

## no-tag-on-data

Severity: warn. Autofix: none. Presets: strict, strict-type-checked.

- A `_tag` union is used for plain data, and errors here are told apart by `name`, not `_tag`
  - Fix: use a `kind` field for data unions

## no-this-alias

Severity: error. Autofix: none. Presets: strict-type-checked. A configured third-party rule.

- `this` is stored in a variable to reach it from a nested function
  - Fix: Use an arrow function, as in `() => this.value`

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
- A `panic` of a failure that the op declares ends the run as a defect, so `recover` and `retryOnError` never see it
  - Fix: Return it with `return ctx.fail(new X(...))`

## no-throwing-parse

Severity: warn. Autofix: editor suggestion. Presets: recommended, strict, migrate-from-effect.

- `v.parse` throws, so bad input becomes a defect
  - Fix: Use `await use(decode(schema)(input))` to get a typed `ParseError`
- A typed `ParseError` replaces the thrown library error
  - Fix: Use `await use(decode(schema)(input))`

## no-top-level-await

Severity: error. Autofix: none. Presets: none.

- `await` or `for await` runs at module top level in a package we publish, which breaks `require()` of our ESM on Node 22.12 and later
  - Fix: move the `await` into a function that the caller awaits

## no-traced-single-op

Severity: warn. Autofix: applied by `--fix`. Presets: recommended, strict, migrate-from-effect.

- `withSpan` wraps one named op, which already makes its own span, so the trace shows the same work twice
  - Fix: remove `withSpan`; the op name already gives you a span

## no-unannotated-factory

Severity: error. Autofix: editor suggestion. Presets: recommended, strict, migrate-from-effect.

- A `wire` factory reads its deps without a type annotation, so the compiler cannot infer the chain
  - Fix: Add `satisfies Factories<AppDeps>` to the map
- The map has no type that anchors inference of its factories
  - Fix: Add `satisfies Factories<AppDeps>` after the map

## no-unbounded-capacity

Severity: warn. Autofix: none. Presets: strict.

- `Infinity` capacity on a channel, topic or semaphore hides a memory risk
  - Fix: Replace `Infinity` with a number

## no-unbounded-repeat

Severity: warn. Autofix: none. Presets: recommended, strict, migrate-from-effect.

- `repeat` has no `times` and no `until`, so only the signal can end it
  - Fix: Add `times` to the repeat options

## no-unchecked-path

Severity: error. Autofix: none. Presets: none.

- `{{call}}` gets its path from `{{source}}`, which a user supplies, so `..` and a link can reach a file outside the intended folder
  - Fix: Call `resolveWithin(root, input)` from `airlocks/fs.ts` on the value and pass the path it returns to `{{call}}`. Guide: https://github.com/better-effect/effect/blob/main/docs/migration/file-system-airlocks.md#resolvewithin

## no-undeclared-use

Severity: error. Autofix: none. Presets: recommended, strict, migrate-from-effect, recommended-type-checked, strict-type-checked.

- use: error not declared: {{name}}
  - Fix: declare it in the `errors` of the op's spec
- use: dep not declared: {{name}}
  - Fix: declare it in the `deps` of the op's spec

## no-underscore-tag

Severity: error. Autofix: applied by `--fix`. Presets: recommended, strict, migrate-from-effect.

- A `_tag` field is declared on an error class or read from an error, but errors here are told apart by the platform `name` field
  - Fix: declare the class with `class NotFound extends NamedError('NotFound')<{ id: string }> {}`, compare `e.name === 'NotFound'`, and key `recover` by `name`
- This reads `_tag`
  - Fix: read `name` instead

## no-undisposed-handle

Severity: error. Autofix: applied by `--fix`. Presets: recommended, strict, migrate-from-effect.

- A resource, lease or permit is bound with `const`, so it is never released
  - Fix: Use `await using x = ...` for a resource and a lease, and `using x = ...` for a permit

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

Severity: error. Autofix: none. Presets: recommended, strict, migrate-from-effect, recommended-type-checked, strict-type-checked.

- `failures` was widened (`as any`, `Record<string, ...>`), which switches off the one-entry-per-tag check
  - Fix: remove the `as any` cast and add the missing tag entry to `failures`

## no-unnecessary-boolean-literal-compare

Severity: error. Autofix: none. Presets: strict-type-checked. A configured third-party rule.

- A boolean is compared with `true` or `false`
  - Fix: Use the boolean itself, as in `if (ready)`

## no-unnecessary-condition

Severity: error. Autofix: none. Presets: strict-type-checked. A configured third-party rule.

- The types say that this check always has the same result
  - Fix: Remove the check; when the value can be missing, add `undefined` to its type

## no-unnecessary-template-expression

Severity: error. Autofix: none. Presets: strict-type-checked. A configured third-party rule.

- A template literal adds nothing to the string inside it
  - Fix: Use the value itself, as in `name`

## no-unnecessary-type-arguments

Severity: error. Autofix: none. Presets: strict-type-checked. A configured third-party rule.

- A type argument is equal to the default of its type parameter
  - Fix: Remove the type argument, as in `load()` instead of `load<string>()`

## no-unnecessary-type-assertion

Severity: error. Autofix: none. Presets: strict-type-checked. A configured third-party rule.

- An assertion does not change the type of the value
  - Fix: Remove the assertion, as in `value` instead of `value as string`

## no-unnecessary-type-constraint

Severity: error. Autofix: none. Presets: strict-type-checked. A configured third-party rule.

- A type parameter extends `any` or `unknown`, which every type already does
  - Fix: Write `<T>` without the constraint

## no-unnecessary-type-conversion

Severity: error. Autofix: none. Presets: strict-type-checked. A configured third-party rule.

- A value is converted to the type that it already has
  - Fix: Remove the conversion, as in `name` instead of `String(name)`

## no-unnecessary-type-parameters

Severity: error. Autofix: none. Presets: strict-type-checked. A configured third-party rule.

- A type parameter is used only once, so it links nothing
  - Fix: Replace the type parameter with its constraint, as in `unknown`

## no-unsafe-argument

Severity: error. Autofix: none. Presets: strict-type-checked. A configured third-party rule.

- A value of type `any` is passed as an argument, so the parameter type is not checked
  - Fix: Check the value first with `decode(schema)(input)`

## no-unsafe-assignment

Severity: error. Autofix: none. Presets: strict-type-checked. A configured third-party rule.

- A value of type `any` is assigned to a variable, so the type checker stops there
  - Fix: Declare the variable as `unknown` and narrow it

## no-unsafe-call

Severity: error. Autofix: none. Presets: strict-type-checked. A configured third-party rule.

- A value of type `any` is called, so the arguments and the result are not checked
  - Fix: Give the function a type, as in `(id: string) => number`

## no-unsafe-class-instance-assignment

Severity: error. Autofix: none. Presets: strict-type-checked. A configured third-party rule.

- A value that the constructor of the class did not create is used as an instance of that class
  - Fix: Create the value with `new`, as in `new User(name)`

## no-unsafe-declaration-merging

Severity: error. Autofix: none. Presets: strict-type-checked. A configured third-party rule.

- A class and an interface share one name, so the compiler merges them and does not check that the fields are set
  - Fix: Rename the interface and write `implements` on the class

## no-unsafe-enum-assignment

Severity: error. Autofix: none. Presets: strict-type-checked. A configured third-party rule.

- A value that is not a member of the enum is used where the enum type is expected
  - Fix: Use a member of the enum, as in `Status.Open`

## no-unsafe-enum-comparison

Severity: error. Autofix: none. Presets: strict-type-checked. A configured third-party rule.

- An enum value is compared with a value that is not of that enum
  - Fix: Compare with a member of the enum, as in `Status.Open`

## no-unsafe-finally

Severity: error. Autofix: none. Presets: recommended, strict. A configured third-party rule.

- A `return`, `throw`, `break` or `continue` in `finally` replaces the outcome of the `try`, so a failure or an abort is lost
  - Fix: Move the statement out of `finally`, and keep `finally` for cleanup that must always run

## no-unsafe-function-type

Severity: error. Autofix: none. Presets: strict-type-checked. A configured third-party rule.

- The type `Function` accepts every callable, so the arguments and the result are not checked
  - Fix: Write the signature, as in `(id: string) => number`

## no-unsafe-member-access

Severity: error. Autofix: none. Presets: strict-type-checked. A configured third-party rule.

- A property is read from a value of type `any`, so a wrong name is not reported
  - Fix: Check the value first with `decode(schema)(input)`

## no-unsafe-return

Severity: error. Autofix: none. Presets: strict-type-checked. A configured third-party rule.

- A function returns a value of type `any`, so its callers are not checked
  - Fix: Check the value before the `return`

## no-unsafe-transient

Severity: error. Autofix: none. Presets: recommended, strict, migrate-from-effect.

- `retryOnError` accepts every failure, so it also retries failures whose class declares `transient = false`
  - Fix: remove `retryOnError` to retry only the failures `isTransient` accepts
- `retryOnError` can retry `{{name}}`, which declares `transient = false`, so a retry could repeat a side effect that is not safe to run twice
  - Fix: name only classes that declare `transient = true`
- `retryOnError` retries the deadlock or serialization failure `{{name}}` on an airlock that wraps one SQL statement, so a retry could repeat one statement of a lost transaction
  - Fix: move the retry of `{{name}}` to the airlock that wraps the whole transaction

## no-unsafe-type-assertion

Severity: error. Autofix: none. Presets: strict-type-checked. A configured third-party rule.

- An `as` assertion narrows a type, so a failure can be dropped from the error type and the compiler does not notice
  - Fix: Use `await use(decode(schema)(input))` to check the value at run time

## no-unsafe-unary-minus

Severity: error. Autofix: none. Presets: strict-type-checked. A configured third-party rule.

- A minus sign is applied to a value that is not a number or a `bigint`
  - Fix: Convert the value first, as in `-Number(text)`

## no-untyped-failure

Severity: error. Autofix: none. Presets: strict, strict-type-checked.

- The op '{{name}}' declares its failures as `{{declared}}`, so callers cannot handle each failure by name
  - Fix: Replace `{{declared}}` with a union of failure classes in the op spec, written as `errors: NotFound | Timeout`. Guide: https://github.com/better-effect/effect/blob/main/docs/rules/lint-rules.md#no-untyped-failure

## no-unused-deps

Severity: warn. Autofix: editor suggestion. Presets: recommended, strict, migrate-from-effect.

- The spec of this op declares a dep that its body never reads, so every caller has to provide something the op does not use
  - Fix: remove the dep from the `deps` of the spec

## no-unused-expressions

Severity: error. Autofix: none. Presets: strict-type-checked. A configured third-party rule.

- An expression statement computes a value that nothing uses
  - Fix: Remove the statement; a lone `use(op)` needs `await` in front of it

## no-unused-vars

Severity: error. Autofix: none. Presets: strict-type-checked. A configured third-party rule.

- A variable, an import or a parameter is never used
  - Fix: Remove the unused name, as in `import { used }` instead of `import { used, unused }`

## no-unwrap-as-throw

Severity: error. Autofix: applied by `--fix`. Presets: none.

- `unwrap` is called on a failed `Result` built in place, which is a throw that `no-raw-throw` cannot see
  - Fix: call `panic(<error>)` with the value itself
- `unwrap` wraps a failure that is not an `Error` in `UnwrapError`, and `panic` throws it as it is
  - Fix: replace the call with `panic(<value>)`

## no-use-in-stream-callback

Severity: warn. Autofix: applied by `--fix`. Presets: recommended, strict, migrate-from-effect.

- `use(...)` inside a stream element callback ties the element to the body and loses the per-element signal
  - Fix: return the op instead of calling `use`

## no-useless-constructor

Severity: error. Autofix: none. Presets: strict-type-checked. A configured third-party rule.

- A constructor does nothing that the class does not do without it
  - Fix: Delete the `constructor`

## no-useless-default-assignment

Severity: error. Autofix: none. Presets: strict-type-checked. A configured third-party rule.

- A default value is never used, because the value is never `undefined`
  - Fix: Remove the default value, as in `{ size }` instead of `{ size = 1 }`

## no-weakmap-side-table

Severity: error. Autofix: none. Presets: none.

- a module-level `new {{name}}` is a side table: it is module state, and a second copy of the package or another realm does not share it (DL-226)
  - Fix: put the data in a non-enumerable, non-writable property keyed by `Symbol.for('@better-effect/<pkg>/<name>')`, copying a frozen object first
- this directive turns `no-weakmap-side-table` off without an owner decision id
  - Fix: add after `--` the `DL-<n>` decision that needs the value to stay invisible

## no-wildcard-module-syntax

Severity: error. Autofix: none. Presets: recommended, strict, migrate-from-effect.

- `{{kind}} ... from '{{source}}'` takes a whole module under one name, so a reader cannot see which names this file uses
  - Fix: Import the names you use, as in `import { name } from '{{source}}'`, for example `import { z } from 'zod/mini'`
- `{{kind}} from '{{source}}'` re-exports a whole module, so a reader cannot see which names this file exports
  - Fix: Replace the wildcard with the names you mean, as in `export { name } from '{{source}}'`

## no-wire-deps

Severity: error. Autofix: applied by `--fix`. Presets: migrate-from-effect.

- The wiring is the op, so a `wire()` result has no `.deps` (DL-221)
  - Fix: Replace `run(app.deps)` with `run(app)`
- The wiring is the op, so a `wire()` result has no `.deps` (DL-221)
  - Fix: Replace `use(app.deps)` with `use(app)`
- The wiring is the op, so a `wire()` result has no `.deps` (DL-221)
  - Fix: Replace `app.deps` with `app`

## no-wrapper-object-types

Severity: error. Autofix: none. Presets: strict-type-checked. A configured third-party rule.

- `String`, `Number` and `Boolean` name wrapper objects and not the primitive values
  - Fix: Use the lowercase type, as in `string`

## no-zod-classic-in-mini

Severity: error. Autofix: none. Presets: recommended, strict, migrate-from-effect.

- This file imports `{{source}}` next to `zod/mini`, so classic zod and the mini form are both bundled
  - Fix: use `import { z } from "zod/mini"` and function-form schemas such as `z.string().check(z.minLength(1))`; see `#rule-no-zod-classic-in-mini`
- `.{{method}}()` is a method of classic zod, and a `zod/mini` schema does not have it
  - Fix: write the function form `{{form}}`; see `#rule-no-zod-classic-in-mini`

## only-throw-error

Severity: error. Autofix: none. Presets: recommended-type-checked, strict-type-checked. A configured third-party rule.

- A value that is not an `Error` is thrown, so `recover` cannot match it by `name`
  - Fix: Throw `new Error(...)` instead

## prefer-as-const

Severity: error. Autofix: none. Presets: strict-type-checked. A configured third-party rule.

- A literal type repeats the literal value
  - Fix: Write `as const` instead of the literal type

## prefer-literal-enum-member

Severity: error. Autofix: none. Presets: strict-type-checked. A configured third-party rule.

- An enum member is computed from an expression, so its value cannot be read from the source
  - Fix: Write a literal value, as in `Read = 1`

## prefer-namespace-keyword

Severity: error. Autofix: none. Presets: strict-type-checked. A configured third-party rule.

- A namespace is declared with the old `module` keyword
  - Fix: Move the code into a file of its own and use `export`

## prefer-promise-reject-errors

Severity: error. Autofix: none. Presets: recommended-type-checked, strict-type-checked. A configured third-party rule.

- A promise is rejected with a value that is not an `Error`, so `recover` cannot match it by `name`
  - Fix: Pass an `Error` to `reject`

## prefer-readonly

Severity: error. Autofix: none. Presets: strict-type-checked. A configured third-party rule.

- A private member is never assigned again after the constructor
  - Fix: Add `readonly` to the member

## prefer-reduce-type-parameter

Severity: error. Autofix: none. Presets: strict-type-checked. A configured third-party rule.

- The result type of `reduce` is set with an assertion on the initial value
  - Fix: Pass the type as a type argument, as in `reduce<Totals>(...)`

## prefer-return-this-type

Severity: error. Autofix: none. Presets: strict-type-checked. A configured third-party rule.

- A method returns `this` but declares the class as its return type, so a subclass loses its own type
  - Fix: Declare the return type as `this`

## prefer-zod-mini

Severity: warn. Autofix: none. Presets: recommended, strict.

- This file imports classic zod from `{{source}}` in a project that uses `zod/mini`
  - Fix: use `import { z } from "zod/mini"` and function-form schemas such as `z.string().check(z.minLength(1))`; see `#rule-prefer-zod-mini`

## preserve-caught-error

Severity: warn. Autofix: none. Presets: strict. A configured third-party rule.

- A `throw` inside `catch` drops the caught error, so the original failure is lost
  - Fix: Pass the caught error as `{ cause: error }` to the new error

## promise-function-async

Severity: error. Autofix: none. Presets: strict-type-checked. A configured third-party rule.

- A function returns a promise and is not `async`, so it can also throw before it returns
  - Fix: Add `async` to the function

## race-semantics

Severity: warn. Autofix: none. Presets: migrate-from-effect.

- `race` here means the first to settle; in code that came from Effect it meant the first to succeed
  - Fix: Use `any` for the first success; keep `race` only where the first to settle is meant

## related-getter-setter-pairs

Severity: error. Autofix: none. Presets: strict-type-checked. A configured third-party rule.

- A getter returns a type that its setter does not accept
  - Fix: Make the getter and the setter use one type, as in `get size(): number` and `set size(value: number)`

## require-await

Severity: error. Autofix: none. Presets: strict-type-checked. A configured third-party rule.

- An `async` function has no `await`
  - Fix: Remove `async`; inside an op body, add the missing `await` before `use(...)`

## restrict-plus-operands

Severity: error. Autofix: none. Presets: strict-type-checked. A configured third-party rule.

- `+` joins two values of different types
  - Fix: Convert the values to one type first, as in `String(count)`

## restrict-template-expressions

Severity: error. Autofix: none. Presets: strict-type-checked. A configured third-party rule.

- A template literal holds a value that is not a string
  - Fix: Convert the value first, as in `String(count)`

## return-await

Severity: error. Autofix: none. Presets: recommended-type-checked, strict-type-checked. A configured third-party rule.

- A promise is returned without `await` inside `try`, so the `catch` never sees its rejection
  - Fix: Await the promise inside `try`, and return it without `await` elsewhere

## see-link-resolves

Severity: error. Autofix: none. Presets: none.

- This @see link is not a page URL of the docs site: {{link}}
  - Fix: Write `@see {{origin}}/api/<package>/<export>` with https, that origin, no query, no fragment and no trailing slash
- This @see link points to a doc page that does not exist: {{link}}
  - Fix: Create the page with `pnpm nx run tools:doc-pages -- --package <folder>`

## strict-boolean-expressions

Severity: error. Autofix: none. Presets: strict-type-checked. A configured third-party rule.

- A condition relies on truthiness and can mistake an empty string or zero for a missing value, while nullable booleans and objects are allowed
  - Fix: Compare the value explicitly, as in `if (items.length > 0)` in place of `if (items.length)`

## suggest-extract

Severity: warn. Autofix: none. Presets: strict.

- The wrapper combination `{{combination}}` appears {{count}} times
  - Fix: move it into a named policy in `policies.ts` and use that policy
- The library call `{{callee}}` appears {{count}} times outside an airlock
  - Fix: create an airlock for the library: copy the recipe for that library from the agent guide into `airlocks/` (in a monorepo, into the workspace library of airlocks), and call that airlock. The rule reads names, not types: a call named `is` plus a capital letter on the `typescript` package, such as `ts.isIdentifier`, and a member listed in the `pureMembers` option are not counted

## switch-exhaustiveness-check

Severity: error. Autofix: none. Presets: recommended-type-checked, strict-type-checked. A configured third-party rule.

- A `switch` over a union has no case for one member, so a new failure falls through
  - Fix: Add the missing `case`

## transient-flag

Severity: error. Autofix: none. Presets: recommended, strict, migrate-from-effect.

- `{{name}}` can be returned by an airlock `classify` and does not declare `transient`, so nobody has decided whether the call may be repeated
  - Fix: Declare `readonly transient = true` in the class when a repeat is safe and may succeed, else `readonly transient = false`
- The deadlock or serialization failure `{{name}}` has `transient = true`, so each airlock that classifies into it retries it by default, and an airlock that wraps one SQL statement would repeat one statement of a lost transaction
  - Fix: Declare `readonly transient = false` in `{{name}}`, and name it in the `retryOnError` of the airlock that wraps the whole transaction, as in `retryOnError: ['{{name}}']`

## triple-slash-reference

Severity: error. Autofix: none. Presets: strict-type-checked. A configured third-party rule.

- A triple-slash reference loads types outside the import graph
  - Fix: Use an `import type` statement

## unbound-method

Severity: error. Autofix: none. Presets: strict-type-checked. A configured third-party rule.

- A method is read without its object, so `this` is lost when it is called
  - Fix: Call the method on its object, as in `() => user.save()`

## unified-signatures

Severity: error. Autofix: none. Presets: strict-type-checked. A configured third-party rule.

- Two overloads differ in one parameter only
  - Fix: Write one signature with a union parameter, as in `(id: string | number) => void`

## unwrap-at-edges

Severity: error. Autofix: editor suggestion. Presets: recommended, strict, migrate-from-effect.

- `unwrap(...)` is called inside an op body; it throws the failure, and a throw inside an op is a defect, so the typed failure is lost
  - Fix: write `await use(sub)` inside an op; keep `unwrap(await run(op, deps, { signal }))` for edges: a route handler, a fetch function, a script main function, a test
- `unwrap(...)` is called inside the callback of `{{door}}`; it throws the failure, and `{{door}}` takes each throw as an error of the wrapped call, so the typed failure is lost
  - Fix: check `result.kind` outside the callback of `{{door}}`, where the failure keeps its type, and keep only the third-party call inside it
- `unwrap(...)` is called outside the border folders (`{{borders}}`), so a typed failure becomes a throw away from the border
  - Fix: move the call into a file under `{{borders}}` and export that function from there
- `unwrap(...)` cannot be judged here: the border folder of this project is unknown because `{{config}}` {{reason}}
  - Fix: make `{{config}}` valid JSON; comments are allowed in it
- This `unwrap` wraps `await run(...)` inside an op
  - Fix: write `await use(sub)` instead

## use-unknown-in-catch-callback-variable

Severity: error. Autofix: none. Presets: recommended-type-checked, strict-type-checked. A configured third-party rule.

- The parameter of a `.catch` callback is typed `any`, so nothing forces a check before it is used
  - Fix: Write the parameter as `(error: unknown)` and narrow it by `name`
