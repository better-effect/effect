/*
# Feature: yagni-effect/migrate-resources (packages/lint, src/rules/migrate-resources.ts)

Task T-779 (phase 3 re-plan; the resources half split out of `migrate-resources-logging`, which is superseded; logging moved to `migrate-logging`). Rule kind: migration. Mode: syntax. Fix: automatic everywhere (DV-21, T-05); a shape that cannot be converted keeps its text and reports a fallback line (DL-24, R-01). Rule name in configs: `@better-effect/migrate-resources`.

Target (C-RES, `ai-plans/bdd/core/resource.feature.md`): `resource(acquire, release, { releaseDeadline? })` yields an op of a `Resource<T>` (`{ value }` plus async disposal) bound with `await using` (LIFO release when the block ends, once, also on failure, defect and abort); `release(value)` receives only the value (D-39), may be async, and its error is a defect. Plain `try/finally` is used where there is no acquired value (`ensuring`). The block where the old program closed its scope becomes the `await using` block (T-05); references to the acquired value become `<name>.value`.

Rewrites:
- `Effect.acquireUseRelease(acquire, (x) => use(x), (x) => release(x))` becomes an op body: `await using x = await use(resource(acquire, (x2) => { <release body> }))` then `return await use(<use body with x replaced by x.value>)`; a release parameter named like the binding becomes `x2`, so it does not shadow it (T-1391). The spec is built from type queries over acquire and use (D-YE-04). The release callback is converted when it is an arrow function whose body is `Effect.sync(() => body)` (body kept as statements), `Effect.promise(() => call)` (an `async` release that awaits the call) or either wrapped in `Effect.ignore(...)` (the release error is swallowed: `try { body } catch {}`, so a release failure never masks the result of the old code).
- `Effect.acquireRelease(acquire, release)` bound inside an op body (after migrate-gen: `const c = await use(Effect.acquireRelease(...))`) becomes `await using c = await use(resource(acquire, release))`; later references to `c` become `c.value`.
- `Effect.ensuring(x, cleanup)` becomes `try { return await use(x); } finally { await use(shield(cleanup)); }` inside an op body: the finalizer of Effect cannot be interrupted, so the cleanup runs inside `shield`.
- `Effect.addFinalizer(f)` inside a scoped body becomes a resource with a no-op acquire: `await using finalizer = await use(resource(op('<file>_L<line>')(async () => undefined), () => { <body of f> }))` (the no-op acquire is a named op, SP-15; names `finalizer`, `finalizer2`, ... in source order); it releases in LIFO order with the other resources.
- `Effect.scoped(body)` becomes `body`: the op body is the scope, every `await using` inside it is released when it ends.
- A `use` function with a block body (T-1332, router `src/cli/aws-secrets.ts` `write`) is converted when its statements end with one `return <effect>` and no earlier statement returns: the statements stay in order with the resource binding read as `x.value`, and the returned effect is run with `return await use(<effect>)`. The spec queries are taken from the returned effect. A block body that returns early (an `if` with a `return`), has no final `return <effect>`, or binds the resource name again cannot be read this way and falls back (`fallbackResourceShape`).
- A release whose body is an effect-valued call that swallows its own failure is converted too (T-1314): `call.pipe(Effect.ignore)`, `Effect.ignore(call)` and, after the error-handling rule ran first, `orElse(call, () => undefined)`. The release becomes `async (x) => { void await use(settle(shield(call))); }` (T-1321): `run` would be flagged by `no-nested-run` inside the op body, so the release reaches the run context through the `use` of the enclosing op body (the call's deps are then passed by `use`, and its deps join the op spec), `shield` lets the call finish, and `settle` turns its failure or defect into a value, so the swallowing is kept and the release cannot fail; the leading `void` states that the outcome is dropped on purpose (a bare `await` is flagged by `no-ignored-outcome`; a `catch` would be flagged by `no-signal-swallow`). A call without the swallowing, a longer pipeline, or an `orElse` whose fallback is not `undefined` still falls back (`fallbackRelease`).
- A release that reads the exit argument (`(dir, exit) => ...`) cannot be converted, because `release` receives only the value (D-39): `fallbackReleaseExit`. A release that is not an arrow function (an identifier or a call: its result may be an effect) cannot be converted either: `fallbackRelease`. Both keep the text.
- Inner-first (D-YE-05): the arguments are rewritten by their own rules before this rule applies; imports are added by migrate-imports (D-YE-06), so `resource`, `shield` and `op` are not imported here.

Message ids and texts (what is wrong, then Fix):
- `autoResource`: "Acquire and release of Effect have a counterpart. Fix: `await using x = await use(resource(acquire, release))`; read the value as `x.value`."
- `autoEnsuring`: "A finalizer of Effect has no counterpart. Fix: `try { ... } finally { await use(shield(cleanup)); }`."
- `autoFinalizer`: "A scope finalizer has no counterpart. Fix: bind a resource with a no-op acquire: `await using f = await use(resource(op('name')(async () => undefined), release))`."
- `autoScoped`: "A scope is the body of an op. Fix: drop `Effect.scoped`; `await using` releases at the end of the body."
- `fallbackReleaseExit`: "`release` receives only the value, never the exit. Fix: decide inside the using code (`try`/`catch`) and release by value."
- `fallbackRelease`: "The release is not a function literal, so its effect cannot be seen. Fix: write `resource(acquire, (x) => { ... })` with a plain or async body."

Guide anchor `#resources`. How to read this file: each scenario is a gherkin block followed by fenced `ts` blocks (source, then expected output). Unit tests are generated from this BDD description.

Background:
```gherkin
Background:
  Given the rule `@better-effect/migrate-resources` is enabled at severity error
  And the file under lint is `src/sample.ts` with `Effect`, `Exit` imported from effect
  And the host is any of oxlint, ESLint 10 or rslint
```

## Auto

```gherkin
@rule:migrate-resources @fix:auto @phase3 @DV-21 @T-05 @map:Effect.acquireUseRelease @pr55:src/cli/aws-secrets.ts:48
Scenario: acquireUseRelease with an ignored release
  Given the temp-directory pattern whose release removes the directory and swallows its own failure
  When the rule runs with --fix
  Then it reports `autoResource` at 1:1 with link `#resources` and the output is the second block
  And the acquire is wrapped in `resource(...)` bound with `await using`, the release is a function that swallows errors, and the use code reads `dir.value`
  And the spec errors union the errors of acquire and use through type queries
```
```ts
Effect.acquireUseRelease(makeTemp, (dir) => write(dir), (dir) => Effect.ignore(Effect.sync(() => rm(dir))));
```
```ts
op<{ errors: ErrorOf<typeof makeTemp> | ErrorOf<ReturnType<typeof write>>; deps: Deps<typeof makeTemp> & Deps<ReturnType<typeof write>> }>('sample_L1')(async ({ use }) => {
  await using dir = await use(resource(makeTemp, (dir2) => { try { rm(dir2); } catch {} }));
  return await use(write(dir.value));
});
```

```gherkin
@rule:migrate-resources @fix:auto @phase3 @DV-21 @map:Effect.acquireUseRelease
Scenario: a release that is a sync effect
  Given a release `(f) => Effect.sync(() => f.close())`
  When the rule runs with --fix
  Then the `Effect.sync` wrapper is removed and the body becomes the statements of the release function
```
```ts
Effect.acquireUseRelease(open, (f) => read(f), (f) => Effect.sync(() => f.close()));
```
```ts
op<{ errors: ErrorOf<typeof open> | ErrorOf<ReturnType<typeof read>>; deps: Deps<typeof open> & Deps<ReturnType<typeof read>> }>('sample_L1')(async ({ use }) => {
  await using f = await use(resource(open, (f2) => { f2.close(); }));
  return await use(read(f.value));
});
```

```gherkin
@rule:migrate-resources @fix:auto @phase3 @DV-21 @map:Effect.acquireUseRelease
Scenario: a release that returns a promise-yielding effect becomes an async release
  Given a release `(c) => Effect.promise(() => c.end())`
  When the rule runs with --fix
  Then the release function is `async` and awaits the call
```
```ts
Effect.acquireUseRelease(connect, (c) => query(c), (c) => Effect.promise(() => c.end()));
```
```ts
op<{ errors: ErrorOf<typeof connect> | ErrorOf<ReturnType<typeof query>>; deps: Deps<typeof connect> & Deps<ReturnType<typeof query>> }>('sample_L1')(async ({ use }) => {
  await using c = await use(resource(connect, async (c2) => { await c2.end(); }));
  return await use(query(c.value));
});
```

```gherkin
@rule:migrate-resources @fix:auto @phase3 @DV-21 @map:Effect.ensuring
Scenario: ensuring runs the cleanup shielded in a finally block
  Given `Effect.ensuring(x, cleanup)`
  When the rule runs with --fix
  Then it reports `autoEnsuring` and the output is a try/finally op body whose cleanup runs inside `shield`
  And the spec deps include the deps of the cleanup
```
```ts
Effect.ensuring(x, cleanup);
```
```ts
op<{ errors: ErrorOf<typeof x>; deps: Deps<typeof x> & Deps<typeof cleanup> }>('sample_L1')(async ({ use }) => {
  try { return await use(x); } finally { await use(shield(cleanup)); }
});
```

```gherkin
@rule:migrate-resources @fix:auto @phase3 @DV-21 @T-05 @map:Effect.acquireRelease
Scenario: acquireRelease inside an op body binds an await using resource
  Given `Effect.acquireRelease(open, release)` bound to a const inside an op body (already converted by migrate-gen) and used later
  When the rule runs with --fix
  Then the binding becomes `await using conn = await use(resource(open, ...))`
  And later references to `conn` read `conn.value`
```
```ts
const job = op<{ errors: ErrorOf<typeof open>; deps: Deps<typeof open> }>()(async ({ use }) => {
  const conn = await use(Effect.acquireRelease(open, (c) => Effect.sync(() => c.end())));
  return conn.id;
});
```
```ts
const job = op<{ errors: ErrorOf<typeof open>; deps: Deps<typeof open> }>()(async ({ use }) => {
  await using conn = await use(resource(open, (c) => { c.end(); }));
  return conn.value.id;
});
```

```gherkin
@rule:migrate-resources @fix:auto @phase3 @DV-21 @T-05 @map:Effect.addFinalizer @map:Effect.scoped
Scenario: scoped body with a resource and a finalizer
  Given `Effect.scoped(...)` around an op body that binds an `Effect.acquireRelease` and registers `Effect.addFinalizer`
  When the rule runs with --fix
  Then it reports `autoScoped`, `autoResource` and `autoFinalizer`
  And `Effect.scoped(` is removed, the finalizer is a resource with a no-op acquire named `finalizer`, and both release in reverse order of acquisition
```
```ts
const job = Effect.scoped(op<{ errors: ErrorOf<typeof open>; deps: Deps<typeof open> }>()(async ({ use }) => {
  const conn = await use(Effect.acquireRelease(open, (c) => Effect.sync(() => c.end())));
  await use(Effect.addFinalizer(() => Effect.sync(() => audit(conn))));
  return await use(query(conn));
}));
```
```ts
const job = op<{ errors: ErrorOf<typeof open>; deps: Deps<typeof open> }>()(async ({ use }) => {
  await using conn = await use(resource(open, (c) => { c.end(); }));
  await using finalizer = await use(resource(op('sample_L4')(async () => undefined), () => { audit(conn.value); }));
  return await use(query(conn.value));
});
```

```gherkin
@rule:migrate-resources @fix:auto @phase3 @DV-21 @T-05 @map:Effect.scoped
Scenario: scoped around an identifier is the identifier
  Given `Effect.scoped(job)` where `job` is an op
  When the rule runs with --fix
  Then only the wrapper is removed
```
```ts
export const main = Effect.scoped(job);
```
```ts
export const main = job;
```

```gherkin
@rule:migrate-resources @fix:auto @phase3 @DV-21 @T-874 @map:Effect.acquireUseRelease @e2e:sample/src/resource.ts:13
Scenario: a release that is an already migrated op call becomes an async release
  Given a release `(f) => op()(async () => { f.close(); })` (the inner rule converted `Effect.sync` first)
  When the rule runs with --fix
  Then the `op()(...)` wrapper is removed and its async body becomes the body of an `async` release function
```
```ts
Effect.acquireUseRelease(open, (f) => read(f), (f) => op()(async () => { f.close(); }));
```
```ts
op<{ errors: ErrorOf<typeof open> | ErrorOf<ReturnType<typeof read>>; deps: Deps<typeof open> & Deps<ReturnType<typeof read>> }>('sample_L1')(async ({ use }) => {
  await using f = await use(resource(open, async (f2) => { f2.close(); }));
  return await use(read(f.value));
});
```

```gherkin
@rule:migrate-resources @fix:auto @phase3 @DV-21 @T-1052 @map:Effect.acquireUseRelease @e2e:sample/src/resource.ts:13
Scenario: a release or acquire that is a named function op becomes a plain release (valid, named form)
  Given a release `(f) => op('close_L1')(async () => { f.close(); })` and an acquire `op('open_L1')(async () => makeFile())` (migrate-combinators names ops, SP-15)
  When the rule runs with --fix
  Then the named function body is read like the arrow body: the `op()(...)` wrapper is removed and its block body becomes the body of an `async` release function
  And the named acquire stays as written inside `resource(...)`
```
```ts
Effect.acquireUseRelease(op('open_L1')(async () => makeFile()), (f) => read(f), (f) => op('close_L1')(async () => { f.close(); }));
```
```ts
op<{ errors: ErrorOf<ReturnType<typeof read>>; deps: Deps<ReturnType<typeof read>> }>('sample_L1')(async ({ use }) => {
  await using f = await use(resource(op('open_L1')(async () => makeFile()), async (f2) => { f2.close(); }));
  return await use(read(f.value));
});
```

```gherkin
@rule:migrate-resources @fix:none @phase3 @DV-21 @T-1052 @map:Effect.acquireUseRelease
Scenario: other op shapes as a release still fall back (invalid)
  Given a release whose op thunk is not a plain async zero-parameter function: a synchronous function, a generator, or one that takes a parameter
  When the rule runs with --fix
  Then it reports `fallbackRelease` for each and keeps the text
```
```ts
Effect.acquireUseRelease(open, use, (f) => op()(function close_L1() { f.close(); }));
Effect.acquireUseRelease(open, use, (f) => op()(async function* close_L2() { f.close(); }));
Effect.acquireUseRelease(open, use, (f) => op('close_L3')(async (extra) => { f.close(); }));
```

```gherkin
@rule:migrate-resources @fix:auto @phase3 @DV-21 @T-1052 @map:Effect.acquireUseRelease
Scenario: an op release whose body uses `this` keeps its arrow thunk (exceptional)
  Given a release `(f) => op()(async () => { this.log(f); })` (migrate-combinators keeps the arrow when the body uses `this`, because a function expression would rebind it)
  When the rule runs with --fix
  Then the arrow thunk is still read and the async release keeps `this` in its body
```
```ts
Effect.acquireUseRelease(open, (f) => read(f), (f) => op()(async () => { this.log(f); }));
```
```ts
op<{ errors: ErrorOf<typeof open> | ErrorOf<ReturnType<typeof read>>; deps: Deps<typeof open> & Deps<ReturnType<typeof read>> }>('sample_L1')(async ({ use }) => {
  await using f = await use(resource(open, async (f2) => { this.log(f2); }));
  return await use(read(f.value));
});
```

```gherkin
@rule:migrate-resources @fix:auto @phase3 @DV-21 @T-874 @map:Effect.acquireUseRelease @e2e:sample/src/resource.ts:13
Scenario: the use step is an identifier, the binding comes from the release parameter
  Given `use` is a function reference (`consume`) and the release is a function literal with one parameter
  When the rule runs with --fix
  Then the binding takes the release parameter name and the use step is called with `<binding>.value`
```
```ts
Effect.acquireUseRelease(open, consume, (f) => Effect.sync(() => f.close()));
```
```ts
op<{ errors: ErrorOf<typeof open> | ErrorOf<ReturnType<typeof consume>>; deps: Deps<typeof open> & Deps<ReturnType<typeof consume>> }>('sample_L1')(async ({ use }) => {
  await using f = await use(resource(open, (f2) => { f2.close(); }));
  return await use(consume(f.value));
});
```

```gherkin
@rule:migrate-resources @fix:auto @phase3 @DV-21 @T-874 @map:Effect.acquireUseRelease @e2e:sample/src/resource.ts:13
Scenario: the use step is named `use`, the op context member is renamed
  Given the identifier `use` of the user code would collide with the context member `use`
  When the rule runs with --fix
  Then the context member is destructured as `use: useOp` and every generated call uses `useOp`
```
```ts
Effect.acquireUseRelease(open, use, (f) => Effect.sync(() => f.close()));
```
```ts
op<{ errors: ErrorOf<typeof open> | ErrorOf<ReturnType<typeof use>>; deps: Deps<typeof open> & Deps<ReturnType<typeof use>> }>('sample_L1')(async ({ use: useOp }) => {
  await using f = await useOp(resource(open, (f2) => { f2.close(); }));
  return await useOp(use(f.value));
});
```

```gherkin
@rule:migrate-resources @fix:auto @phase3 @DV-21 @T-883 @map:Effect.acquireUseRelease
Scenario: an inline op acquire, a use parameter and a release arrow that returns an op call
  Given `Effect.acquireUseRelease(op()(async () => { events.push('open'); return { events }; }), use, (h) => op()(async () => { h.events.push('close'); }))` where `use` is a function parameter
  When the rule runs with --fix
  Then it reports `autoResource` at 2:1 (not a fallback) and the output is the second block
  And the inline acquire is copied as written and adds nothing to the spec (a parameterless op thunk cannot fail with a typed error or need services), so the spec reads only the use step
  And `use` is taken by the user code, so the op context member is renamed `use: useOp`; the release arrow becomes the async release `async (h) => { h.events.push('close'); }`
```
```ts
Effect.acquireUseRelease(op()(async () => { events.push('open'); return { events }; }), use, (h) => op()(async () => { h.events.push('close'); }));
```
```ts
op<{ errors: ErrorOf<ReturnType<typeof use>>; deps: Deps<ReturnType<typeof use>> }>('sample_L1')(async ({ use: useOp }) => {
  await using h = await useOp(resource(op()(async () => { events.push('open'); return { events }; }), async (h2) => { h2.events.push('close'); }));
  return await useOp(use(h.value));
});
```

```gherkin
@rule:migrate-resources @fix:auto @phase3 @DV-21 @T-1332 @map:Effect.acquireUseRelease @pr55:src/cli/aws-secrets.ts:43
Scenario: a use function with a block body that computes a value and returns the effect
  Given `Effect.acquireUseRelease(makeTemp, (dir) => { const file = join(dir, 'secret.txt'); return write(file); }, (dir) => Effect.sync(() => rm(dir)))` written as an expression, not as a statement
  When the rule runs with --fix
  Then it reports `autoResource` at 2:1 (not `fallbackResourceShape`) and the output is the second block
  And the statements before the return stay in order, reading `dir` as `dir.value`, and the returned effect runs with `return await use(...)`
  And the spec reads its type queries from the returned effect (`write(file)`), like the expression-body form
```
```ts
Effect.acquireUseRelease(makeTemp, (dir) => { const file = join(dir, 'secret.txt'); return write(file); }, (dir) => Effect.sync(() => rm(dir)));
```
```ts
op<{ errors: ErrorOf<typeof makeTemp> | ErrorOf<ReturnType<typeof write>>; deps: Deps<typeof makeTemp> & Deps<ReturnType<typeof write>> }>('sample_L2')(async ({ use }) => {
  await using dir = await use(resource(makeTemp, (dir2) => { rm(dir2); }));
  const file = join(dir.value, 'secret.txt');
  return await use(write(file));
});
```

```gherkin
@rule:migrate-resources @fix:auto @phase3 @DV-21 @T-1332 @map:Effect.acquireUseRelease
Scenario: a block body use that only returns the effect, inside a service member
  Given `{ write: (id) => Effect.acquireUseRelease(makeTemp, (dir) => { return put(id, dir); }, (dir) => Effect.sync(() => rm(dir))) }`, the shape of an `OperatorSecrets` member
  When the rule runs with --fix
  Then the member becomes an op named by file and line (a function value takes no binding name), so the enclosing object holds no unconverted `acquireUseRelease`
```
```ts
const secrets = { write: (id) => Effect.acquireUseRelease(makeTemp, (dir) => { return put(id, dir); }, (dir) => Effect.sync(() => rm(dir))) };
```
```ts
const secrets = { write: (id) => op<{ errors: ErrorOf<typeof makeTemp> | ErrorOf<ReturnType<typeof put>>; deps: Deps<typeof makeTemp> & Deps<ReturnType<typeof put>> }>('sample_L2')(async ({ use }) => {
  await using dir = await use(resource(makeTemp, (dir2) => { rm(dir2); }));
  return await use(put(id, dir.value));
}) };
```

## Fallback reports (code stays valid)

```gherkin
@rule:migrate-resources @fix:none @phase3 @DL-24 @D-39 @map:Effect.acquireUseRelease
Scenario: a release that reads the exit argument
  Given `(dir, exit) => ...` as the release callback
  When the rule runs with --fix
  Then it reports `fallbackReleaseExit` at 1:1 with the hint "release receives only the value" and the text does not change
```
```ts
Effect.acquireUseRelease(open, use, (dir, exit) => Exit.isFailure(exit) ? keep(dir) : rm(dir));
```

```gherkin
@rule:migrate-resources @fix:none @phase3 @DL-24 @map:Effect.acquireUseRelease @map:Effect.acquireRelease
Scenario: a release that is not a function literal
  Given the release is an identifier and, in a second call, a call expression
  When the rule runs with --fix
  Then each reports `fallbackRelease` and the text does not change
```
```ts
Effect.acquireUseRelease(open, use, closeIt);
Effect.acquireUseRelease(open, use, makeCloser(cfg));
```

```gherkin
@rule:migrate-resources @fix:none @phase3 @DL-24 @T-1332 @map:Effect.acquireUseRelease
Scenario: a block body use that cannot be read as statements and one final return
  Given three `acquireUseRelease` calls whose `use` has a block body: one returns early inside an `if`, one has no `return <effect>` at the end, one binds `dir` again in a nested function
  When the rule runs with --fix
  Then each reports `fallbackResourceShape` and the text does not change
```
```ts
Effect.acquireUseRelease(open, (dir) => { if (dir.empty) { return none; } return read(dir); }, (dir) => Effect.sync(() => rm(dir)));
Effect.acquireUseRelease(open, (dir) => { log(dir); }, (dir) => Effect.sync(() => rm(dir)));
Effect.acquireUseRelease(open, (dir) => { const twice = (dir) => dir + dir; return read(twice(dir)); }, (dir) => Effect.sync(() => rm(dir)));
```

## Valid, idempotency, host parity

```gherkin
@rule:migrate-resources @fix:none @DV-21
Scenario: already migrated
  Given `await using r = await use(resource(open, close))`
  When the rule runs
  Then it reports 0 diagnostics
```
```ts
const f = op()(async ({ use }) => { await using r = await use(resource(open, close)); return r.value; });
```

```gherkin
@rule:migrate-resources @fix:none @DV-21
Scenario: resource helpers of another library
  Given `acquireUseRelease` and `ensuring` are members of a local object, not of effect
  When the rule runs
  Then there is no report
```
```ts
const pool = { acquireUseRelease: (a: unknown) => a, ensuring: (a: unknown) => a };
pool.acquireUseRelease(1);
pool.ensuring(2);
```

```gherkin
@rule:migrate-resources @fix:none @DV-21
Scenario: Idempotent second pass
  Given the output of every auto scenario above
  When the rule runs with --fix a second time
  Then it reports 0 diagnostics and the text does not change
```

```gherkin
@rule:migrate-resources @fix:auto @D-YE-01
Scenario Outline: Same output in oxlint, ESLint and rslint
  Given the source `Effect.ensuring(x, cleanup)`
  When the rule runs with --fix in <host>
  Then the output is the try/finally op of the `ensuring` scenario byte for byte
  Examples:
    | host   |
    | oxlint |
    | eslint |
    | rslint |
```

## Named ops (SP-15, DL-50, DV-37, T-1054)

Every op this rule writes (`acquireUseRelease`, `ensuring`) is named where it is defined, in its final SP-15 form, `op<Spec>('name')(async (ctx) => …)`: the name is the string argument of `op` and the body stays an arrow. The shared block renderer `opBlock` (`migrate-combinators/suggest.ts`) takes the name from its caller. The name is, in order: the string of a `withSpan('name')` wrapped around the whole call, the const the op is initialised to, the const that holds the arrow function whose body is the op, the property key the op is the value of; otherwise the fallback site name `<file stem>_L<line>`. A name that the body already mentions as an identifier gets the suffix `Op`. A body that uses `this` or `arguments` stays an arrow and is named like any other op. Naming is shared with migrate-combinators (`kit/op-naming.ts`).

```gherkin
@rule:migrate-resources @fix:auto @SP-15 @DL-50 @DV-37 @map:Effect.acquireUseRelease
Scenario: acquireUseRelease initialised to a const is named by it
  Given `const load = Effect.acquireUseRelease(open, (g) => read(g), (g) => Effect.sync(() => g.close()))` in `src/sample.ts`
  When the rule runs with --fix
  Then the op is named `'load'`
```
```ts
const load = Effect.acquireUseRelease(open, (g) => read(g), (g) => Effect.sync(() => g.close()));
```
```ts
const load = op<{ errors: ErrorOf<typeof open> | ErrorOf<ReturnType<typeof read>>; deps: Deps<typeof open> & Deps<ReturnType<typeof read>> }>('load')(async ({ use }) => {
  await using g = await use(resource(open, (g2) => { g2.close(); }));
  return await use(read(g.value));
});
```

```gherkin
@rule:migrate-resources @fix:auto @SP-15 @DL-50 @DV-37 @map:Effect.acquireUseRelease
Scenario: a binding name the body already mentions gets the Op suffix
  Given `const f = Effect.acquireUseRelease(open, (f) => read(f), ...)`, whose written body mentions `f`
  When the rule runs with --fix
  Then the op is named `'fOp'`
```
```ts
const f = Effect.acquireUseRelease(open, (f) => read(f), (f) => Effect.sync(() => f.close()));
```
```ts
const f = op<{ errors: ErrorOf<typeof open> | ErrorOf<ReturnType<typeof read>>; deps: Deps<typeof open> & Deps<ReturnType<typeof read>> }>('fOp')(async ({ use }) => {
  await using f = await use(resource(open, (f2) => { f2.close(); }));
  return await use(read(f.value));
});
```

```gherkin
@rule:migrate-resources @fix:auto @SP-15 @DL-50 @DV-37 @map:Effect.ensuring
Scenario: ensuring in an arrow-bound const takes the const name
  Given `const guarded = () => Effect.ensuring(x, cleanup)`
  When the rule runs with --fix
  Then the op is named `'guarded'`
```
```ts
const guarded = () => Effect.ensuring(x, cleanup);
```
```ts
const guarded = () => op<{ errors: ErrorOf<typeof x>; deps: Deps<typeof x> & Deps<typeof cleanup> }>('guarded')(async ({ use }) => {
  try { return await use(x); } finally { await use(shield(cleanup)); }
});
```

```gherkin
@rule:migrate-resources @fix:auto @SP-15 @DL-50 @DV-37 @map:Effect.ensuring
Scenario: ensuring as an object property value takes the property key
  Given `const jobs = { run: Effect.ensuring(x, cleanup) }`
  When the rule runs with --fix
  Then the op is named `'run'`
```
```ts
const jobs = { run: Effect.ensuring(x, cleanup) };
```
```ts
const jobs = { run: op<{ errors: ErrorOf<typeof x>; deps: Deps<typeof x> & Deps<typeof cleanup> }>('run')(async ({ use }) => {
  try { return await use(x); } finally { await use(shield(cleanup)); }
}) };
```

```gherkin
@rule:migrate-resources @fix:auto @SP-15 @DL-50 @DV-37 @map:Effect.ensuring
Scenario: an op without a binding gets the file and line name of its call
  Given `Effect.ensuring(x, cleanup);` on line 3 of `src/sample.ts`
  When the rule runs with --fix
  Then the op is named `'sample_L3'`
```
```ts
const first = 1;
Effect.ensuring(x, cleanup);
```
```ts
const first = 1;
op<{ errors: ErrorOf<typeof x>; deps: Deps<typeof x> & Deps<typeof cleanup> }>('sample_L3')(async ({ use }) => {
  try { return await use(x); } finally { await use(shield(cleanup)); }
});
```

```gherkin
@rule:migrate-resources @fix:auto @SP-15 @DL-50 @DV-37 @map:Effect.ensuring
Scenario: an op whose body uses this keeps its arrow
  Given `Effect.ensuring(load(this.id), cleanup)`
  When the rule runs with --fix
  Then the op body stays the arrow `async ({ use }) => { ... }` and the op is still named like any other
```
```ts
Effect.ensuring(load(this.id), cleanup);
```
```ts
op<{ errors: ErrorOf<ReturnType<typeof load>>; deps: Deps<ReturnType<typeof load>> & Deps<typeof cleanup> }>('sample_L2')(async ({ use }) => {
  try { return await use(load(this.id)); } finally { await use(shield(cleanup)); }
});
```

```gherkin
@rule:migrate-resources @fix:none @DL-62 @DL-56 @SP-13 @map:Effect.acquireUseRelease
Scenario: the exit-release hint reads the result by kind
  Given the catalogue text of `fallbackReleaseExit`
  Then its fix tells to check the `kind` of the `Result` inside the using code and to release by value
  And it still points at `#resources`
```

```gherkin
@rule:migrate-resources @fix:none @DL-62 @SP-13
Scenario: no message of the rule names the retired outcome type
  Given every message of every row of migrate-resources, what and fix
  Then none of them contains the word "outcome" in any case (exceptional: a guard over every message id, so a later text cannot bring it back)
```

```gherkin
@rule:migrate-resources @fix:none @DL-56 @SP-13 @map:Effect.acquireUseRelease
Scenario: every release that reads the exit argument reports and keeps its text
  Given two calls whose release callbacks take `(dir, exit)`
  When the rule runs with --fix
  Then each reports `fallbackReleaseExit` and the text does not change, so a second run finds the same two reports (idempotent)
```
```ts
Effect.acquireUseRelease(open, use, (dir, exit) => Exit.isFailure(exit) ? keep(dir) : rm(dir));
Effect.acquireUseRelease(open, use, (dir, exit) => Exit.isSuccess(exit) ? rm(dir) : keep(dir));
```

```gherkin
@rule:migrate-resources @fix:auto @phase3 @DV-21 @T-1314 @map:Effect.acquireUseRelease @e2e:router/src/cli/aws-secrets.ts:43
Scenario: a release that is a helper call piped into ignore becomes an async release running the call
  Given a release `(dir) => removeDir(dir).pipe(Effect.ignore)` where `removeDir` returns an effect
  When the rule runs with --fix
  Then it reports `autoResource` and the release becomes `async (dir) => { void await use(settle(shield(removeDir(dir)))); }`
  And the use code reads `dir.value`
```
```ts
Effect.acquireUseRelease(makeTemp, (dir) => write(dir), (dir) => removeDir(dir).pipe(Effect.ignore));
```
```ts
op<{ errors: ErrorOf<typeof makeTemp> | ErrorOf<ReturnType<typeof write>>; deps: Deps<typeof makeTemp> & Deps<ReturnType<typeof write>> & Deps<ReturnType<typeof removeDir>> }>('sample_L1')(async ({ use }) => {
  await using dir = await use(resource(makeTemp, async (dir2) => { void await use(settle(shield(removeDir(dir2)))); }));
  return await use(write(dir.value));
});
```

```gherkin
@rule:migrate-resources @fix:auto @phase3 @DV-21 @T-1314 @map:Effect.acquireUseRelease
Scenario: the same release written as Effect.ignore(call) or as the converted orElse(call, () => undefined)
  Given releases `(dir) => Effect.ignore(removeDir(dir))` and `(dir) => orElse(removeDir(dir), () => undefined)`
  When the rule runs with --fix
  Then both give the same async release running the call through `use(shield(...))` with the failure swallowed
```
```ts
Effect.acquireUseRelease(makeTemp, (dir) => write(dir), (dir) => Effect.ignore(removeDir(dir)));
Effect.acquireUseRelease(makeTemp, (dir) => write(dir), (dir) => orElse(removeDir(dir), () => undefined));
```
```ts
op<{ errors: ErrorOf<typeof makeTemp> | ErrorOf<ReturnType<typeof write>>; deps: Deps<typeof makeTemp> & Deps<ReturnType<typeof write>> & Deps<ReturnType<typeof removeDir>> }>('sample_L1')(async ({ use }) => {
  await using dir = await use(resource(makeTemp, async (dir2) => { void await use(settle(shield(removeDir(dir2)))); }));
  return await use(write(dir.value));
});
op<{ errors: ErrorOf<typeof makeTemp> | ErrorOf<ReturnType<typeof write>>; deps: Deps<typeof makeTemp> & Deps<ReturnType<typeof write>> & Deps<ReturnType<typeof removeDir>> }>('sample_L5')(async ({ use }) => {
  await using dir = await use(resource(makeTemp, async (dir2) => { void await use(settle(shield(removeDir(dir2)))); }));
  return await use(write(dir.value));
});
```

```gherkin
@rule:migrate-resources @fix:none @phase3 @DV-21 @T-1314 @map:Effect.acquireUseRelease
Scenario: a release call that does not swallow its failure still falls back (invalid)
  Given releases that return the call bare, map it, pipe it through more than `ignore`, or fall back to a value other than `undefined`
  When the rule runs with --fix
  Then each reports `fallbackRelease` and the text does not change
```
```ts
Effect.acquireUseRelease(open, use, (dir) => removeDir(dir));
Effect.acquireUseRelease(open, use, (dir) => removeDir(dir).pipe(Effect.map(done)));
Effect.acquireUseRelease(open, use, (dir) => removeDir(dir).pipe(Effect.retry(policy), Effect.ignore));
Effect.acquireUseRelease(open, use, (dir) => orElse(removeDir(dir), () => 0));
```

```gherkin
@rule:migrate-resources @fix:none @phase3 @DV-21 @T-1314 @map:Effect.acquireUseRelease
Scenario: an ignored call release that also reads the exit argument keeps reporting the exit (exceptional)
  Given a release `(dir, exit) => removeDir(dir).pipe(Effect.ignore)`
  When the rule runs with --fix
  Then it reports `fallbackReleaseExit` and keeps the text
```
```ts
Effect.acquireUseRelease(open, use, (dir, exit) => removeDir(dir).pipe(Effect.ignore));
```

```gherkin
@rule:migrate-resources @fix:none @phase3 @DV-21 @T-1314
Scenario: the converted release is left alone by a second run (idempotent)
  Given the output of the first scenario inside an op body
  When the rule runs again
  Then nothing is reported
```
```ts
op()(async ({ use }) => { await using dir = await use(resource(makeTemp, async (dir) => { void await use(settle(shield(removeDir(dir)))); })); return dir.value; });
```

Unit tests are generated from this BDD description.
*/

import { describe, expect, it } from '@rstest/core';
import { CATALOGUE, rowOf } from '../../src/catalogue.ts';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report, reportAt } from '../support/cases.ts';
import { migrateResourcesRule } from '../../src/rules/migrate-resources.ts';
import { rules } from '../../src/rules/index.ts';

// The scenarios omit imports; the Background lists what is imported from effect. This header is prepended to
// code and output of the cases that need it (reports then sit one line lower). Imports are not edited by the
// rule (D-YE-06), so the header is identical in the output.
const HEADER = "import { Effect, Exit } from 'effect';\n";
const withHeader = (code: string): string => `${HEADER}${code}`;
const lines = (...rows: string[]): string => rows.join('\n');

const valid: ValidCase[] = [
  {
    name: '[migrate-resources] the converted call release is left alone by a second run',
    code: withHeader(
      'op()(async ({ use }) => { await using dir = await use(resource(makeTemp, async (dir) => { void await use(settle(shield(removeDir(dir)))); })); return dir.value; });',
    ),
  },
  {
    name: '[migrate-resources] already migrated',
    code: withHeader(
      'const f = op()(async ({ use }) => { await using r = await use(resource(open, close)); return r.value; });',
    ),
  },
  {
    name: '[migrate-resources] resource helpers of another library',
    code: withHeader(
      lines(
        'const pool = { acquireUseRelease: (a: unknown) => a, ensuring: (a: unknown) => a };',
        'pool.acquireUseRelease(1);',
        'pool.ensuring(2);',
      ),
    ),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[migrate-resources] a release that is a helper call piped into ignore becomes an async release running the call',
    filename: 'src/sample.ts',
    code: withHeader(
      'Effect.acquireUseRelease(makeTemp, (dir) => write(dir), (dir) => removeDir(dir).pipe(Effect.ignore));',
    ),
    errors: [report('autoResource')],
    output: withHeader(
      lines(
        "op<{ errors: ErrorOf<typeof makeTemp> | ErrorOf<ReturnType<typeof write>>; deps: Deps<typeof makeTemp> & Deps<ReturnType<typeof write>> & Deps<ReturnType<typeof removeDir>> }>('sample_L2')(async ({ use }) => {",
        '  await using dir = await use(resource(makeTemp, async (dir2) => { void await use(settle(shield(removeDir(dir2)))); }));',
        '  return await use(write(dir.value));',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-resources] the same release written as Effect.ignore(call) or as orElse(call, () => undefined)',
    filename: 'src/sample.ts',
    code: withHeader(
      lines(
        'Effect.acquireUseRelease(makeTemp, (dir) => write(dir), (dir) => Effect.ignore(removeDir(dir)));',
        'Effect.acquireUseRelease(makeTemp, (dir) => write(dir), (dir) => orElse(removeDir(dir), () => undefined));',
      ),
    ),
    errors: [reportAt('autoResource', 2, 1), reportAt('autoResource', 3, 1)],
    output: withHeader(
      lines(
        "op<{ errors: ErrorOf<typeof makeTemp> | ErrorOf<ReturnType<typeof write>>; deps: Deps<typeof makeTemp> & Deps<ReturnType<typeof write>> & Deps<ReturnType<typeof removeDir>> }>('sample_L2')(async ({ use }) => {",
        '  await using dir = await use(resource(makeTemp, async (dir2) => { void await use(settle(shield(removeDir(dir2)))); }));',
        '  return await use(write(dir.value));',
        '});',
        "op<{ errors: ErrorOf<typeof makeTemp> | ErrorOf<ReturnType<typeof write>>; deps: Deps<typeof makeTemp> & Deps<ReturnType<typeof write>> & Deps<ReturnType<typeof removeDir>> }>('sample_L3')(async ({ use }) => {",
        '  await using dir = await use(resource(makeTemp, async (dir2) => { void await use(settle(shield(removeDir(dir2)))); }));',
        '  return await use(write(dir.value));',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-resources] a block body use with a statement before the final return keeps the statements and reads the binding as value',
    filename: 'src/sample.ts',
    code: withHeader(
      "Effect.acquireUseRelease(makeTemp, (dir) => { const file = join(dir, 'secret.txt'); return write(file); }, (dir) => Effect.sync(() => rm(dir)));",
    ),
    errors: [report('autoResource')],
    output: withHeader(
      lines(
        "op<{ errors: ErrorOf<typeof makeTemp> | ErrorOf<ReturnType<typeof write>>; deps: Deps<typeof makeTemp> & Deps<ReturnType<typeof write>> }>('sample_L2')(async ({ use }) => {",
        '  await using dir = await use(resource(makeTemp, (dir2) => { rm(dir2); }));',
        "  const file = join(dir.value, 'secret.txt');",
        '  return await use(write(file));',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-resources] a block body use inside a service member becomes an op named by file and line',
    filename: 'src/sample.ts',
    code: withHeader(
      'const secrets = { write: (id) => Effect.acquireUseRelease(makeTemp, (dir) => { return put(id, dir); }, (dir) => Effect.sync(() => rm(dir))) };',
    ),
    errors: [report('autoResource')],
    output: withHeader(
      lines(
        "const secrets = { write: (id) => op<{ errors: ErrorOf<typeof makeTemp> | ErrorOf<ReturnType<typeof put>>; deps: Deps<typeof makeTemp> & Deps<ReturnType<typeof put>> }>('sample_L2')(async ({ use }) => {",
        '  await using dir = await use(resource(makeTemp, (dir2) => { rm(dir2); }));',
        '  return await use(put(id, dir.value));',
        '}) };',
      ),
    ),
  },
  {
    name: '[migrate-resources] a block body use that returns early, has no final return or binds the resource name again falls back (exceptional)',
    code: withHeader(
      lines(
        'Effect.acquireUseRelease(open, (dir) => { if (dir.empty) { return none; } return read(dir); }, (dir) => Effect.sync(() => rm(dir)));',
        'Effect.acquireUseRelease(open, (dir) => { log(dir); }, (dir) => Effect.sync(() => rm(dir)));',
        'Effect.acquireUseRelease(open, (dir) => { const twice = (dir) => dir + dir; return read(twice(dir)); }, (dir) => Effect.sync(() => rm(dir)));',
      ),
    ),
    errors: [
      reportAt('fallbackResourceShape', 2, 1),
      reportAt('fallbackResourceShape', 3, 1),
      reportAt('fallbackResourceShape', 4, 1),
    ],
  },
  {
    name: '[migrate-resources] a release call that does not swallow its failure still falls back',
    code: withHeader(
      lines(
        'Effect.acquireUseRelease(open, use, (dir) => removeDir(dir));',
        'Effect.acquireUseRelease(open, use, (dir) => removeDir(dir).pipe(Effect.map(done)));',
        'Effect.acquireUseRelease(open, use, (dir) => removeDir(dir).pipe(Effect.retry(policy), Effect.ignore));',
        'Effect.acquireUseRelease(open, use, (dir) => orElse(removeDir(dir), () => 0));',
      ),
    ),
    errors: [
      reportAt('fallbackRelease', 2, 1),
      reportAt('fallbackRelease', 3, 1),
      reportAt('fallbackRelease', 4, 1),
      reportAt('fallbackRelease', 5, 1),
    ],
    output: null,
  },
  {
    name: '[migrate-resources] an ignored call release that also reads the exit argument keeps reporting the exit',
    code: withHeader(
      'Effect.acquireUseRelease(open, use, (dir, exit) => removeDir(dir).pipe(Effect.ignore));',
    ),
    errors: [reportAt('fallbackReleaseExit', 2, 1)],
    output: null,
  },
  {
    name: '[migrate-resources] every release that reads the exit argument reports and keeps its text',
    code: withHeader(
      lines(
        'Effect.acquireUseRelease(open, use, (dir, exit) => Exit.isFailure(exit) ? keep(dir) : rm(dir));',
        'Effect.acquireUseRelease(open, use, (dir, exit) => Exit.isSuccess(exit) ? rm(dir) : keep(dir));',
      ),
    ),
    errors: [reportAt('fallbackReleaseExit', 2, 1), reportAt('fallbackReleaseExit', 3, 1)],
    output: null,
  },
  {
    name: '[migrate-resources] a release that is an already migrated op call becomes an async release',
    filename: 'src/sample.ts',
    code: withHeader(
      'Effect.acquireUseRelease(open, (f) => read(f), (f) => op()(async () => { f.close(); }));',
    ),
    errors: [report('autoResource')],
    output: withHeader(
      lines(
        "op<{ errors: ErrorOf<typeof open> | ErrorOf<ReturnType<typeof read>>; deps: Deps<typeof open> & Deps<ReturnType<typeof read>> }>('sample_L2')(async ({ use }) => {",
        '  await using f = await use(resource(open, async (f2) => { f2.close(); }));',
        '  return await use(read(f.value));',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-resources] the use step is an identifier, the binding comes from the release parameter',
    filename: 'src/sample.ts',
    code: withHeader(
      'Effect.acquireUseRelease(open, consume, (f) => Effect.sync(() => f.close()));',
    ),
    errors: [report('autoResource')],
    output: withHeader(
      lines(
        "op<{ errors: ErrorOf<typeof open> | ErrorOf<ReturnType<typeof consume>>; deps: Deps<typeof open> & Deps<ReturnType<typeof consume>> }>('sample_L2')(async ({ use }) => {",
        '  await using f = await use(resource(open, (f2) => { f2.close(); }));',
        '  return await use(consume(f.value));',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-resources] the use step is named use, the op context member is renamed',
    filename: 'src/sample.ts',
    code: withHeader('Effect.acquireUseRelease(open, use, (f) => Effect.sync(() => f.close()));'),
    errors: [report('autoResource')],
    output: withHeader(
      lines(
        "op<{ errors: ErrorOf<typeof open> | ErrorOf<ReturnType<typeof use>>; deps: Deps<typeof open> & Deps<ReturnType<typeof use>> }>('sample_L2')(async ({ use: useOp }) => {",
        '  await using f = await useOp(resource(open, (f2) => { f2.close(); }));',
        '  return await useOp(use(f.value));',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-resources] acquireUseRelease with an ignored release',
    filename: 'src/sample.ts',
    code: withHeader(
      'Effect.acquireUseRelease(makeTemp, (dir) => write(dir), (dir) => Effect.ignore(Effect.sync(() => rm(dir))));',
    ),
    errors: [reportAt('autoResource', 2, 1)],
    output: withHeader(
      lines(
        "op<{ errors: ErrorOf<typeof makeTemp> | ErrorOf<ReturnType<typeof write>>; deps: Deps<typeof makeTemp> & Deps<ReturnType<typeof write>> }>('sample_L2')(async ({ use }) => {",
        '  await using dir = await use(resource(makeTemp, (dir2) => { try { rm(dir2); } catch {} }));',
        '  return await use(write(dir.value));',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-resources] a release that is a sync effect',
    filename: 'src/sample.ts',
    code: withHeader(
      'Effect.acquireUseRelease(open, (f) => read(f), (f) => Effect.sync(() => f.close()));',
    ),
    errors: [report('autoResource')],
    output: withHeader(
      lines(
        "op<{ errors: ErrorOf<typeof open> | ErrorOf<ReturnType<typeof read>>; deps: Deps<typeof open> & Deps<ReturnType<typeof read>> }>('sample_L2')(async ({ use }) => {",
        '  await using f = await use(resource(open, (f2) => { f2.close(); }));',
        '  return await use(read(f.value));',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-resources] a release that returns a promise-yielding effect becomes an async release',
    filename: 'src/sample.ts',
    code: withHeader(
      'Effect.acquireUseRelease(connect, (c) => query(c), (c) => Effect.promise(() => c.end()));',
    ),
    errors: [report('autoResource')],
    output: withHeader(
      lines(
        "op<{ errors: ErrorOf<typeof connect> | ErrorOf<ReturnType<typeof query>>; deps: Deps<typeof connect> & Deps<ReturnType<typeof query>> }>('sample_L2')(async ({ use }) => {",
        '  await using c = await use(resource(connect, async (c2) => { await c2.end(); }));',
        '  return await use(query(c.value));',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-resources] ensuring runs the cleanup shielded in a finally block',
    filename: 'src/sample.ts',
    code: withHeader('Effect.ensuring(x, cleanup);'),
    errors: [report('autoEnsuring')],
    output: withHeader(
      lines(
        "op<{ errors: ErrorOf<typeof x>; deps: Deps<typeof x> & Deps<typeof cleanup> }>('sample_L2')(async ({ use }) => {",
        '  try { return await use(x); } finally { await use(shield(cleanup)); }',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-resources] acquireRelease inside an op body binds an await using resource',
    code: withHeader(
      lines(
        'const job = op<{ errors: ErrorOf<typeof open>; deps: Deps<typeof open> }>()(async ({ use }) => {',
        '  const conn = await use(Effect.acquireRelease(open, (c) => Effect.sync(() => c.end())));',
        '  return conn.id;',
        '});',
      ),
    ),
    errors: [report('autoResource')],
    output: withHeader(
      lines(
        'const job = op<{ errors: ErrorOf<typeof open>; deps: Deps<typeof open> }>()(async ({ use }) => {',
        '  await using conn = await use(resource(open, (c) => { c.end(); }));',
        '  return conn.value.id;',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-resources] scoped body with a resource and a finalizer',
    filename: 'src/sample.ts',
    code: withHeader(
      lines(
        'const job = Effect.scoped(op<{ errors: ErrorOf<typeof open>; deps: Deps<typeof open> }>()(async ({ use }) => {',
        '  const conn = await use(Effect.acquireRelease(open, (c) => Effect.sync(() => c.end())));',
        '  await use(Effect.addFinalizer(() => Effect.sync(() => audit(conn))));',
        '  return await use(query(conn));',
        '}));',
      ),
    ),
    errors: [report('autoScoped'), report('autoResource'), report('autoFinalizer')],
    output: withHeader(
      lines(
        'const job = op<{ errors: ErrorOf<typeof open>; deps: Deps<typeof open> }>()(async ({ use }) => {',
        '  await using conn = await use(resource(open, (c) => { c.end(); }));',
        "  await using finalizer = await use(resource(op('sample_L4')(async () => undefined), () => { audit(conn.value); }));",
        '  return await use(query(conn.value));',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-resources] scoped around an identifier is the identifier',
    code: withHeader('export const main = Effect.scoped(job);'),
    errors: [report('autoScoped')],
    output: withHeader('export const main = job;'),
  },
  {
    name: '[migrate-resources] an inline op acquire, a use parameter and a release arrow that returns an op call',
    filename: 'src/sample.ts',
    code: withHeader(
      "Effect.acquireUseRelease(op()(async () => { events.push('open'); return { events }; }), use, (h) => op()(async () => { h.events.push('close'); }));",
    ),
    errors: [reportAt('autoResource', 2, 1)],
    output: withHeader(
      lines(
        "op<{ errors: ErrorOf<ReturnType<typeof use>>; deps: Deps<ReturnType<typeof use>> }>('sample_L2')(async ({ use: useOp }) => {",
        "  await using h = await useOp(resource(op()(async () => { events.push('open'); return { events }; }), async (h2) => { h2.events.push('close'); }));",
        '  return await useOp(use(h.value));',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-resources] a release or acquire that is a named function op becomes a plain release',
    filename: 'src/sample.ts',
    code: withHeader(
      "Effect.acquireUseRelease(op('open_L1')(async () => makeFile()), (f) => read(f), (f) => op('close_L1')(async () => { f.close(); }));",
    ),
    errors: [reportAt('autoResource', 2, 1)],
    output: withHeader(
      lines(
        "op<{ errors: ErrorOf<ReturnType<typeof read>>; deps: Deps<ReturnType<typeof read>> }>('sample_L2')(async ({ use }) => {",
        "  await using f = await use(resource(op('open_L1')(async () => makeFile()), async (f2) => { f2.close(); }));",
        '  return await use(read(f.value));',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-resources] other op shapes as a release still fall back',
    code: withHeader(
      lines(
        'Effect.acquireUseRelease(open, use, (f) => op()(function close_L1() { f.close(); }));',
        'Effect.acquireUseRelease(open, use, (f) => op()(async function* close_L2() { f.close(); }));',
        "Effect.acquireUseRelease(open, use, (f) => op('close_L3')(async (extra) => { f.close(); }));",
      ),
    ),
    errors: [report('fallbackRelease'), report('fallbackRelease'), report('fallbackRelease')],
    output: null,
  },
  {
    name: '[migrate-resources] an op release whose body uses this keeps its arrow thunk',
    filename: 'src/sample.ts',
    code: withHeader(
      'Effect.acquireUseRelease(open, (f) => read(f), (f) => op()(async () => { this.log(f); }));',
    ),
    errors: [report('autoResource')],
    output: withHeader(
      lines(
        "op<{ errors: ErrorOf<typeof open> | ErrorOf<ReturnType<typeof read>>; deps: Deps<typeof open> & Deps<ReturnType<typeof read>> }>('sample_L2')(async ({ use }) => {",
        '  await using f = await use(resource(open, async (f2) => { this.log(f2); }));',
        '  return await use(read(f.value));',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-resources] a release that reads the exit argument',
    code: withHeader(
      'Effect.acquireUseRelease(open, use, (dir, exit) => Exit.isFailure(exit) ? keep(dir) : rm(dir));',
    ),
    errors: [reportAt('fallbackReleaseExit', 2, 1)],
    output: null,
  },
  {
    name: '[migrate-resources] a release that is not a function literal',
    code: withHeader(
      lines(
        'Effect.acquireUseRelease(open, use, closeIt);',
        'Effect.acquireUseRelease(open, use, makeCloser(cfg));',
      ),
    ),
    errors: [report('fallbackRelease'), report('fallbackRelease')],
    output: null,
  },
  {
    name: '[migrate-resources] the op takes the name of the const it is initialised to (SP-15)',
    filename: 'src/sample.ts',
    code: withHeader(
      'const load = Effect.acquireUseRelease(open, (g) => read(g), (g) => Effect.sync(() => g.close()));',
    ),
    errors: [report('autoResource')],
    output: withHeader(
      lines(
        "const load = op<{ errors: ErrorOf<typeof open> | ErrorOf<ReturnType<typeof read>>; deps: Deps<typeof open> & Deps<ReturnType<typeof read>> }>('load')(async ({ use }) => {",
        '  await using g = await use(resource(open, (g2) => { g2.close(); }));',
        '  return await use(read(g.value));',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-resources] a name the body already mentions gets the Op suffix',
    filename: 'src/sample.ts',
    code: withHeader(
      'const f = Effect.acquireUseRelease(open, (f) => read(f), (f) => Effect.sync(() => f.close()));',
    ),
    errors: [report('autoResource')],
    output: withHeader(
      lines(
        "const f = op<{ errors: ErrorOf<typeof open> | ErrorOf<ReturnType<typeof read>>; deps: Deps<typeof open> & Deps<ReturnType<typeof read>> }>('fOp')(async ({ use }) => {",
        '  await using f = await use(resource(open, (f2) => { f2.close(); }));',
        '  return await use(read(f.value));',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-resources] ensuring in an arrow-bound const takes the const name',
    filename: 'src/sample.ts',
    code: withHeader('const guarded = () => Effect.ensuring(x, cleanup);'),
    errors: [report('autoEnsuring')],
    output: withHeader(
      lines(
        "const guarded = () => op<{ errors: ErrorOf<typeof x>; deps: Deps<typeof x> & Deps<typeof cleanup> }>('guarded')(async ({ use }) => {",
        '  try { return await use(x); } finally { await use(shield(cleanup)); }',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-resources] ensuring as an object property value takes the property key',
    filename: 'src/sample.ts',
    code: withHeader('const jobs = { run: Effect.ensuring(x, cleanup) };'),
    errors: [report('autoEnsuring')],
    output: withHeader(
      lines(
        "const jobs = { run: op<{ errors: ErrorOf<typeof x>; deps: Deps<typeof x> & Deps<typeof cleanup> }>('run')(async ({ use }) => {",
        '  try { return await use(x); } finally { await use(shield(cleanup)); }',
        '}) };',
      ),
    ),
  },
  {
    name: '[migrate-resources] an op without a binding gets the file and line name of its call',
    filename: 'src/sample.ts',
    code: withHeader(lines('const first = 1;', 'Effect.ensuring(x, cleanup);')),
    errors: [reportAt('autoEnsuring', 3, 1)],
    output: withHeader(
      lines(
        'const first = 1;',
        "op<{ errors: ErrorOf<typeof x>; deps: Deps<typeof x> & Deps<typeof cleanup> }>('sample_L3')(async ({ use }) => {",
        '  try { return await use(x); } finally { await use(shield(cleanup)); }',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-resources] an op whose body uses this keeps its arrow',
    filename: 'src/sample.ts',
    code: withHeader('Effect.ensuring(load(this.id), cleanup);'),
    errors: [report('autoEnsuring')],
    output: withHeader(
      lines(
        "op<{ errors: ErrorOf<ReturnType<typeof load>>; deps: Deps<ReturnType<typeof load>> & Deps<typeof cleanup> }>('sample_L2')(async ({ use }) => {",
        '  try { return await use(load(this.id)); } finally { await use(shield(cleanup)); }',
        '});',
      ),
    ),
  },
];

runRuleCases(
  'migrate-resources',
  migrateResourcesRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

// The converted release is a form `better-effect check` accepts (T-1321, H7): every syntax rule of the
// recommended preset, `no-nested-run` first, reports nothing on the output.
const CONVERTED_RELEASE = lines(
  "import { op, resource, settle, shield } from '@better-effect/core';",
  "import type { Deps, ErrorOf } from '@better-effect/core';",
  "export const cleaned = op<{ errors: ErrorOf<typeof makeTemp> | ErrorOf<ReturnType<typeof write>>; deps: Deps<typeof makeTemp> & Deps<ReturnType<typeof write>> & Deps<ReturnType<typeof removeDir>> }>('cleaned')(async ({ use }) => {",
  '  await using dir = await use(resource(makeTemp, async (dir) => { void await use(settle(shield(removeDir(dir)))); }));',
  '  return await use(write(dir.value));',
  '});',
);
const recommendedIds: string[] = CATALOGUE.filter(
  (row) =>
    row.presets.includes('recommended') &&
    row.status === 'built' &&
    row.kind !== 'borrowed' &&
    row.needs !== 'types' &&
    rules[row.id] !== undefined,
).map((row) => row.id);

describe('migrate-resources converted release is accepted by the recommended preset', () => {
  it('[migrate-resources] the recommended preset has syntax rules to check against, no-nested-run among them', () => {
    expect(recommendedIds).toContain('no-nested-run');
  });
});

for (const id of recommendedIds) {
  const rule = rules[id];
  if (rule !== undefined) {
    runRuleCases(
      `migrate-resources output under ${id}`,
      rule,
      {
        valid: [
          {
            name: `[migrate-resources] the converted swallowing release is clean under ${id}`,
            code: CONVERTED_RELEASE,
            filename: 'src/sample.ts',
          },
        ],
        invalid: [],
      },
      { hosts: ['eslint'] },
    );
  }
}

describe('migrate-resources message text', () => {
  it('[migrate-resources] the exit-release hint reads the result by kind', () => {
    const fix = rowOf('migrate-resources')?.messages['fallbackReleaseExit']?.fix ?? '';
    expect(fix).toContain('`kind`');
    expect(fix).toContain('`Result`');
    expect(fix).toContain('#resources');
  });

  it('[migrate-resources] no message names the retired outcome type (exceptional)', () => {
    const texts = Object.values(rowOf('migrate-resources')?.messages ?? {}).flatMap((m) => [
      m.what,
      m.fix,
    ]);
    expect(texts.length).toBeGreaterThan(0);
    for (const text of texts) expect(text).not.toMatch(/outcome/i);
  });
});
