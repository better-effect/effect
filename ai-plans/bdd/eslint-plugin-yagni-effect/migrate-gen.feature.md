# Feature: yagni-effect/migrate-gen (packages/lint, src/rules/migrate-gen.ts)

Task T-777 (phase 3 re-plan; supersedes T-313/T-314/T-315). Rule kind: migration. Mode: syntax, plus a typed editor suggestion where type information exists (kept: it is an editor helper, not part of the migration). Fix: automatic everywhere; a generator shape with no safe rewrite keeps its text and reports a fallback line (DL-24, R-01). Rule name in configs: `@better-effect/migrate-gen`.

Target (`ai-plans/bdd/core/op.feature.md`): `op<Spec>()(async ({ use, fail, deps, signal, now, sleep }) => body)`, with `Spec = { errors?: ...; deps?: ... }` DECLARED from the old effect's own type (DV-12, T-01); native `async`/`await` instead of generators (DV-13).

New in phase 3:
- `Effect.fn('name')(function* ...)` keeps the string as the name of the op: `op('name')(async ({ use }) => { ... })`. The span is not created (Q-P3-06 open, DV-23: spans come from `traced`), but stack frames and `name-your-ops` see the name (QG-02). The string is used as written (`'cli.verify'` stays `'cli.verify'`), it is not turned into an identifier. `Effect.gen` and an anonymous `Effect.fnUntraced` are named from their binding or site (SP-15, T-1053a); a NAMED generator function passed to `Effect.fnUntraced` keeps its name.
- A generator that is sync-proven (see the section below) becomes a plain function and `yield* new X()` becomes `throw new X()` (migration-automatic section 2.6, T-01).
- Unsupported shapes are fallback reports with valid code, never manual items.

What the rule owns (D-YE-05): every `Effect.gen(function* () {...})`, `Effect.fn('name')(function* (...) {...})` and `Effect.fnUntraced(function* (...) {...})`, the `yield*` expressions inside them and each yield's leaf, and the types `Effect.Effect<A, E, R>`, `Effect.Success`, `Effect.Error`, `Effect.Services`. Other rules skip nodes inside generators, except whole sub-expressions that are calls they own (inner-first).

Rewrite of a `yield*` operand `x`:
- `Clock.currentTimeMillis` becomes `now()`.
- `Effect.succeed(v)` becomes `v`; `Effect.sync(f)` becomes `f()`; `Effect.fail(e)` and `new X(...)` of a class that extends a tagged base become `return fail(e)` / `return fail(new X(...))`; `Effect.sleep(d)` becomes `await sleep(<ms>)` (durations per D-YE-21).
- An identifier that starts with an upper-case letter and is not called is a service tag: `yield* RouterConfig` becomes `deps.routerConfig` (key = lowerCamel of the class name, a leading acronym fully lower-cased: `SQSClient` gives `sqsClient`, D-YE-03). `yield* (yield* S).member` becomes `await use(deps.s.member)`.
- Any other operand becomes `await use(x)`.

Spec is built from type queries so it stays syntax-only and type-correct (D-YE-04): `errors` is the union of `ErrorOf<typeof ref>` / `ErrorOf<ReturnType<typeof fn>>` for used operands and of the classes passed to `fail`; `deps` is the intersection of `Deps<...>` queries plus `{ key: Service }` entries for service tags. A spec key with no members is omitted; with no members at all the call is `op()`.

Context members are destructured only when used, always in the order `use, fail, deps, signal, now, sleep` (`random` is never produced). The span name of `Effect.fn('name')` is not kept as a span; it becomes the name of the op (see above, DV-23); no comment is left.

Imports are not edited here (D-YE-06). Examples omit them.

Option `memoExports` (T-1261, T-1000 part 5; type `RuleHints` of `@better-effect/lint`): `{ memoExports?: string[] }`, default none; the CLI importer scan fills it, per reading file, with the LOCAL names that this file binds to cache constructions exported by another module (the same list migrate-cache gets, T-1188/T-1189). A `yield*` operand that is a listed identifier, or an identifier declared in this file as `const name = Cache.make(...)` / `Cache.makeWith(...)` (T-887), is a memo read: it reads the memoised function, which is not an op. It becomes the plain name (`const cache = yield* makeItemCache` gives `const cache = makeItemCache`) and adds nothing to the spec (`Deps` of a memoised function is `never`, which would collapse the deps intersection). A later operand that calls the bound local (`yield* cache(key)`) is typed from the memo, never from the body local: `ErrorOf<ReturnType<typeof makeItemCache>>` / `Deps<ReturnType<typeof makeItemCache>>`. An unlisted name that is not declared as a construction in the file is an ordinary operand. Entries are strings, other keys and shapes are a schema error. The rule never reads other files.

Message ids and texts (what is wrong, then Fix):
- `autoGen`: "A generator is an Effect-style op body. Fix: `op<Spec>('name')(async ({ use }) => ...)` with `await use(...)`; a named `Effect.fn` keeps its span string as the op name."
- `autoSyncFunction`: "This generator only runs synchronously and has no async step. Fix: a plain function that throws the tagged error."
- `autoEffectType`: "The Effect type has a counterpart. Fix: `Op<A, E, R>`, `ValueOf`, `ErrorOf`, `Deps`."
- `suggestInlineSpec` (typed suggestion id `inlineSpec`): "The spec is written with type queries. Fix: inline the resolved types."
- `fallbackYield`: "This `yield` position has no automatic rewrite. Fix: write `await use(x)` by hand."
- `fallbackGenShape`: "This generator call has extra arguments or options with no automatic rewrite. Fix: convert the generator by hand and apply the extra step to the resulting op."
- `pendingInner`: "An inner generator is not converted yet. Fix: none needed here; the inner one is rewritten first, then run this rule again."

Guide anchor `#generators`.

How to read this file: each scenario is a gherkin block followed by fenced `ts` blocks (source, then expected output). Unit tests are generated from this BDD description.

Background:
```gherkin
Background:
  Given the rule `@better-effect/migrate-gen` is enabled at severity error
  And the file under lint is `src/sample.ts` with `Effect`, `Clock`, `Duration` imported from effect
  And the host is any of oxlint, ESLint 10 or rslint, without type information unless a scenario says "typed"
```

## Auto

```gherkin
@rule:migrate-gen @fix:auto @map:Effect.gen @D-YE-05
Scenario: a leaf-only body
  Given the source below
  When the rule runs with --fix
  Then it reports `autoGen` at 1:13 and the output is the second block
  And the empty context needs no destructuring and no spec
```
```ts
const one = Effect.gen(function* () { return 1; });
```
```ts
const one = op('one')(async () => { return 1; });
```

```gherkin
@rule:migrate-gen @fix:auto @phase3 @QG-02 @DV-12 @DV-23 @MG-01 @map:Effect.fn @D-YE-05 @pr55:src/signature.ts:59
Scenario: Effect.fn with a name becomes a function returning an op named with that string
  Given the source below
  When the rule runs with --fix
  Then the parameters move to an outer arrow function and the span name `'verify'` becomes the name of the op, `op('verify')(...)` (stack frames show `verify`; no span is created, Q-P3-06 open)
  And `Clock.currentTimeMillis` became `now()` and `yield* new Rejected(...)` became `return fail(...)`
  And the spec lists `Rejected` as the only error
```
```ts
const verify = Effect.fn('verify')(function* (input: In) {
  const t = yield* Clock.currentTimeMillis;
  if (!ok(input, t)) return yield* new Rejected({ reason: 'x' });
  return t;
});
```
```ts
const verify = (input: In) => op<{ errors: Rejected }>('verify')(async ({ fail, now }) => {
  const t = now();
  if (!ok(input, t)) return fail(new Rejected({ reason: 'x' }));
  return t;
});
```

```gherkin
@rule:migrate-gen @fix:auto @phase3 @QG-02 @DV-23 @map:Effect.fn
Scenario: Effect.fn without parameters
  Given `Effect.fn('boot')(function* () {...})`
  When the rule runs with --fix
  Then the outer function has an empty parameter list and the body is named `boot`
```
```ts
const boot = Effect.fn('boot')(function* () { return 1; });
```
```ts
const boot = () => op('boot')(async () => { return 1; });
```

```gherkin
@rule:migrate-gen @fix:auto @phase3 @QG-02 @DV-23 @map:Effect.fn
Scenario: a span name that is not an identifier is kept as written
  Given the span names `'cli.verify'` and `'fan-out'`
  When the rule runs with --fix
  Then the op names are `'cli.verify'` and `'fan-out'` (the strings, as written)
```
```ts
const a = Effect.fn('cli.verify')(function* (n: number) { return n; });
const b = Effect.fn('fan-out')(function* (n: number) { return n; });
```
```ts
const a = (n: number) => op('cli.verify')(async () => { return n; });
const b = (n: number) => op('fan-out')(async () => { return n; });
```

```gherkin
@rule:migrate-gen @fix:auto @phase3 @DV-23 @map:Effect.fnUntraced @D-YE-05
Scenario: Effect.fnUntraced with an anonymous generator is named from its binding
  Given the source below
  When the rule runs with --fix
  Then the output is the second block and the op is named after the binding `double` (SP-15)
```
```ts
const double = Effect.fnUntraced(function* (n: number) { return n * 2; });
```
```ts
const double = (n: number) => op('double')(async () => { return n * 2; });
```

```gherkin
@rule:migrate-gen @fix:auto @phase3 @QG-02 @DV-23 @map:Effect.fnUntraced
Scenario: Effect.fnUntraced with a named generator keeps the name
  Given the generator function is named `triple`
  When the rule runs with --fix
  Then the op is named `'triple'`
```
```ts
const triple = Effect.fnUntraced(function* triple(n: number) { return n * 3; });
```
```ts
const triple = (n: number) => op('triple')(async () => { return n * 3; });
```

```gherkin
@rule:migrate-gen @fix:auto @map:Effect.gen @D-YE-04 @D-YE-05
Scenario: sub-effects become await use(sub) with the spec from type queries
  Given a generator yielding a call and an identifier
  When the rule runs with --fix
  Then the spec unions the errors and intersects the deps through `ErrorOf` and `Deps` queries
  And `use` is destructured
```
```ts
Effect.gen(function* () {
  const s = yield* verify(x);
  const p = yield* load;
  return s + p;
});
```
```ts
op<{ errors: ErrorOf<ReturnType<typeof verify>> | ErrorOf<typeof load>; deps: Deps<ReturnType<typeof verify>> & Deps<typeof load> }>('sample_L2')(async ({ use }) => {
  const s = await use(verify(x));
  const p = await use(load);
  return s + p;
});
```

```gherkin
@rule:migrate-gen @fix:auto @map:Effect.gen @D-YE-03 @pr55:src/delivery.ts:96
Scenario: service yields become deps entries with lowerCamel keys
  Given a generator that yields a service tag
  When the rule runs with --fix
  Then `yield* RouterConfig` becomes `deps.routerConfig`
  And the spec gets `deps: { routerConfig: RouterConfig }`
  And `deps` is destructured
```
```ts
Effect.gen(function* () {
  const cfg = yield* RouterConfig;
  return cfg.port;
});
```
```ts
op<{ deps: { routerConfig: RouterConfig } }>('sample_L2')(async ({ deps }) => {
  const cfg = deps.routerConfig;
  return cfg.port;
});
```

```gherkin
@rule:migrate-gen @fix:auto @map:Effect.gen @D-YE-03 @pr55:src/handler.ts:47
Scenario: a leading acronym in the service name is fully lower-cased
  Given a service class `SQSClient`
  When the rule runs with --fix
  Then the key is `sqsClient`, not `sQSClient`
```
```ts
Effect.gen(function* () {
  const c = yield* SQSClient;
  return c;
});
```
```ts
op<{ deps: { sqsClient: SQSClient } }>('sample_L2')(async ({ deps }) => {
  const c = deps.sqsClient;
  return c;
});
```

```gherkin
@rule:migrate-gen @fix:auto @map:Effect.gen @D-YE-03 @D-YE-04 @pr55:src/handler.ts:96
Scenario: a member effect of a service
  Given `yield* (yield* SigningSecret).get`
  When the rule runs with --fix
  Then it becomes `await use(deps.signingSecret.get)`
  And the spec errors use `ErrorOf<SigningSecret['get']>` and the deps entry is added
```
```ts
Effect.gen(function* () {
  const secret = yield* (yield* SigningSecret).get;
  return secret;
});
```
```ts
op<{ errors: ErrorOf<SigningSecret['get']>; deps: { signingSecret: SigningSecret } }>('sample_L2')(async ({ use, deps }) => {
  const secret = await use(deps.signingSecret.get);
  return secret;
});
```

```gherkin
@rule:migrate-gen @fix:auto @map:Effect.gen @D-YE-05
Scenario: leaf rewrites inside the body
  Given statements yielding succeed, sync, fail and sleep
  When the rule runs with --fix
  Then `yield* Effect.succeed(x)` becomes `x`, `yield* Effect.sync(f)` becomes `f()`, `yield* Effect.fail(e)` as a statement becomes `return fail(e)`, and `yield* Effect.sleep(Duration.millis(250))` becomes `await sleep(250)`
  And `fail` and `sleep` are destructured
```
```ts
Effect.gen(function* () {
  const a = yield* Effect.succeed(x);
  const b = yield* Effect.sync(f);
  yield* Effect.sleep(Duration.millis(250));
  if (a) return yield* Effect.fail(new Gone());
  return b;
});
```
```ts
op<{ errors: Gone }>('sample_L2')(async ({ fail, sleep }) => {
  const a = x;
  const b = f();
  await sleep(250);
  if (a) return fail(new Gone());
  return b;
});
```

```gherkin
@rule:migrate-gen @fix:auto @map:Effect.Effect @D-YE-05
Scenario: the Effect type in a return annotation becomes Op
  Given a function annotated with `Effect.Effect<Out, never, Dep>`
  When the rule runs with --fix
  Then it reports `autoEffectType` and rewrites the type reference, keeping the three type arguments
```
```ts
function send(r: Req): Effect.Effect<Out, never, Dep> { return impl(r); }
```
```ts
function send(r: Req): Op<Out, never, Dep> { return impl(r); }
```

```gherkin
@rule:migrate-gen @fix:auto @map:Effect.Success @D-YE-05
Scenario: the helper types Success, Error and Services map to ValueOf, ErrorOf and Deps
  Given the type queries below
  When the rule runs with --fix
  Then each is rewritten with the same type argument
```
```ts
type A = Effect.Success<typeof job>;
type E = Effect.Error<typeof job>;
type R = Effect.Services<typeof job>;
```
```ts
type A = ValueOf<typeof job>;
type E = ErrorOf<typeof job>;
type R = Deps<typeof job>;
```

```gherkin
@rule:migrate-gen @fix:auto @map:Effect.gen @D-YE-05
Scenario: the context lists only used members in the fixed order
  Given a body that uses `now` before `fail` in source order
  When the rule runs with --fix
  Then the destructuring is `{ fail, now }`
```
```ts
Effect.gen(function* () {
  const t = yield* Clock.currentTimeMillis;
  if (t < 0) return yield* new Neg();
  return t;
});
```
```ts
op<{ errors: Neg }>('sample_L2')(async ({ fail, now }) => {
  const t = now();
  if (t < 0) return fail(new Neg());
  return t;
});
```

```gherkin
@rule:migrate-gen @fix:auto @map:Effect.gen @D-YE-05
Scenario: yield inside loops and labels is a straight rewrite
  Given a for loop with a labelled break around `yield*`
  When the rule runs with --fix
  Then the loop structure and label stay, only the yield expressions change
```
```ts
Effect.gen(function* () {
  outer: for (const t of ts) {
    const r = yield* send(t);
    if (r.done) break outer;
  }
});
```
```ts
op<{ errors: ErrorOf<ReturnType<typeof send>>; deps: Deps<ReturnType<typeof send>> }>('sample_L2')(async ({ use }) => {
  outer: for (const t of ts) {
    const r = await use(send(t));
    if (r.done) break outer;
  }
});
```

```gherkin
@rule:migrate-gen @fix:auto @map:Effect.gen @D-YE-05
Scenario: try and finally around a yield
  Given `yield*` inside try with a finally block
  When the rule runs with --fix
  Then it becomes `try { await use(a) } finally { cleanup() }`
  And the semantics note: finally runs on a typed failure too, because `use` stops the body at that await (core.d.ts `use`)
```
```ts
Effect.gen(function* () {
  try { yield* a; } finally { cleanup(); }
});
```
```ts
op<{ errors: ErrorOf<typeof a>; deps: Deps<typeof a> }>('sample_L2')(async ({ use }) => {
  try { await use(a); } finally { cleanup(); }
});
```

```gherkin
@rule:migrate-gen @fix:auto @phase3 @QG-02 @map:Effect.gen @D-YE-05
Scenario: parameter destructuring of Effect.fn is kept
  Given `Effect.fn` with a destructured parameter and a default
  When the rule runs with --fix
  Then the parameter list text is copied unchanged to the arrow function and the body is named `f`
```
```ts
const f = Effect.fn('f')(function* ({ id, n = 1 }: In) { return id + n; });
```
```ts
const f = ({ id, n = 1 }: In) => op('f')(async () => { return id + n; });
```

```gherkin
@rule:migrate-gen @fix:auto @map:Effect.gen @D-YE-05 @pr55:src/delivery.ts:141
Scenario: a router-style body with closures and a retryable fake error
  Given a generator that keeps `let` state, calls a service member and fails with a local tagged error
  When the rule runs with --fix
  Then state declarations stay, service member calls use deps, and the final `return yield* new Retryable(...)` becomes `return fail(...)`
```
```ts
Effect.gen(function* () {
  const delivery = yield* Delivery;
  let last = NOT_ATTEMPTED;
  last = yield* delivery.send(req);
  if (isRetryable(last)) return yield* new RetryableOutcome({ outcome: last });
  return last;
});
```
```ts
op<{ errors: RetryableOutcome | ErrorOf<ReturnType<Delivery['send']>>; deps: { delivery: Delivery } }>('sample_L2')(async ({ use, fail, deps }) => {
  const delivery = deps.delivery;
  let last = NOT_ATTEMPTED;
  last = await use(delivery.send(req));
  if (isRetryable(last)) return fail(new RetryableOutcome({ outcome: last }));
  return last;
});
```

## Auto: sync-proven generators become plain functions (migration-automatic section 2.6)

A generator is sync-proven when it is bound to a const in this file, every reference to that const is the operand of a synchronous runner, and its body yields only sync leaves (`Effect.succeed`, `Effect.sync`, `Effect.fail`, `new X()` of a tagged failure class) or calls of other sync-proven functions of the same file, with no service tag, no `Effect.sleep`, no `Clock` and no other operand. Such a body becomes a plain function: a `yield*` of a failure becomes `throw`, a sub-call becomes the call itself. The runner call itself is left for migrate-run (`autoRunSyncUnwrap`), which unwraps it because the operand is now a plain function.

```gherkin
@rule:migrate-gen @fix:auto @phase3 @MG-01 @DV-12 @DV-13 @map:Effect.fn @map:Effect.runSync @pr55:src/cli/endpoint.ts:91
Scenario: a generator run only by runSync becomes a plain function that throws the tagged error
  Given the generator is referenced only by `Effect.runSync`
  When the rule runs with --fix
  Then it reports `autoSyncFunction` and the output is the second block: a plain arrow function, `yield* new KeyRejected()` became `throw new KeyRejected()`
  And the `runSync` call is unchanged here (migrate-run unwraps it afterwards)
```
```ts
const requireTestModeKey = Effect.fn('requireTestModeKey')(function* (k: string) {
  if (!k.startsWith('sk_test_')) return yield* new KeyRejected();
  return k;
});
expect(() => Effect.runSync(requireTestModeKey(k))).toThrow(/x/);
```
```ts
const requireTestModeKey = (k: string) => {
  if (!k.startsWith('sk_test_')) throw new KeyRejected();
  return k;
};
expect(() => Effect.runSync(requireTestModeKey(k))).toThrow(/x/);
```

```gherkin
@rule:migrate-gen @fix:auto @phase3 @MG-01 @DV-13 @map:Effect.gen @map:Effect.runSync
Scenario: sync leaves and calls of other sync-proven functions are plain expressions
  Given a runSync-only generator that yields `Effect.succeed`, `Effect.sync` and a call of a sync-proven function of the same file
  When the rule runs with --fix
  Then `yield* Effect.succeed(x)` is `x`, `yield* Effect.sync(f)` is `f()` and the sub-call is the call itself
```
```ts
const parseKey = Effect.fn('parseKey')(function* (k: string) { return k.trim(); });
const readKey = Effect.fn('readKey')(function* (k: string) {
  const a = yield* parseKey(k);
  const b = yield* Effect.sync(() => lookup(a));
  const c = yield* Effect.succeed(b);
  return c;
});
const v = Effect.runSync(readKey(k));
```
```ts
const parseKey = (k: string) => { return k.trim(); };
const readKey = (k: string) => {
  const a = parseKey(k);
  const b = lookup(a);
  const c = b;
  return c;
};
const v = Effect.runSync(readKey(k));
```

```gherkin
@rule:migrate-gen @fix:auto @phase3 @MG-01 @DV-13 @map:Effect.fn @map:Effect.runSync @map:Effect.runPromise
Scenario: a generator also run asynchronously stays an op
  Given the generator is referenced by `Effect.runSync` and by `Effect.runPromise`
  When the rule runs with --fix
  Then it becomes a named op, not a plain function (an async runner needs an op)
```
```ts
const f = Effect.fn('f')(function* (n: number) { return n; });
const a = Effect.runSync(f(1));
const b = await Effect.runPromise(f(2));
```
```ts
const f = (n: number) => op('f')(async () => { return n; });
const a = Effect.runSync(f(1));
const b = await Effect.runPromise(f(2));
```

```gherkin
@rule:migrate-gen @fix:auto @phase3 @MG-01 @DV-13 @map:Effect.fn @map:Effect.runSync
Scenario: a runSync generator that yields a service stays an op
  Given a runSync-only generator that yields a service tag
  When the rule runs with --fix
  Then the body needs `deps`, so it becomes a named op and migrate-run decides about the runner
```
```ts
const g = Effect.fn('g')(function* () {
  const cfg = yield* RouterConfig;
  return cfg.port;
});
const p = Effect.runSync(g());
```
```ts
const g = () => op<{ deps: { routerConfig: RouterConfig } }>('g')(async ({ deps }) => {
  const cfg = deps.routerConfig;
  return cfg.port;
});
const p = Effect.runSync(g());
```

```gherkin
@rule:migrate-gen @fix:auto @phase3 @MG-01 @map:Effect.fn
Scenario: a sync generator that no runSync refers to stays an op
  Given a generator with only sync leaves whose references are not runSync operands
  When the rule runs with --fix
  Then it becomes a named op
```
```ts
const h = Effect.fn('h')(function* (n: number) { return n + 1; });
export const out = h(1);
```
```ts
const h = (n: number) => op('h')(async () => { return n + 1; });
export const out = h(1);
```

## Suggest (typed)

```gherkin
@rule:migrate-gen @fix:suggest @map:Effect.gen @D-YE-01 @D-YE-04
Scenario: typed mode offers an inlined spec
  Given the source of the router example above, and a host with a type checker (ESLint with typed linting, or rslint)
  When the rule runs with suggestions applied
  Then each `autoGen` report also carries suggestion `inlineSpec` which replaces the type queries by the printed resolved types
  And the printed form is the checker's own text for the union (for example `Rejected | DiscoveryFailed`)
```
```ts
Effect.gen(function* () { return yield* verify(x); });
```
```ts
op<{ errors: Rejected | DiscoveryFailed; deps: { routerConfig: RouterConfig } }>('sample_L2')(async ({ use }) => { return await use(verify(x)); });
```

```gherkin
@rule:migrate-gen @fix:none @D-YE-01
Scenario: Typed suggestions appear only when type information exists
  Given the same source linted in oxlint (no type information) and in ESLint with typed linting
  When the rule runs with --fix and suggestions
  Then the auto fix output is identical in both
  And oxlint reports no `inlineSpec` suggestion, while ESLint does
  And a missing type checker is never an error
```

## Fallback reports (code stays valid)

Shapes with no safe rewrite keep their text and report a fallback line with a Fix (DL-24, R-01); the typecheck step of the loop and the final report list them.

```gherkin
@rule:migrate-gen @fix:none @phase3 @DL-24 @map:Effect.fn @D-YE-05
Scenario: Effect.fn with pipeable extra arguments
  Given `Effect.fn('x')(function* () {...}, Effect.catchTag('A', h))`
  When the rule runs with --fix
  Then it reports `fallbackGenShape` at 1:11 with guide link `#generators` and the text does not change
```
```ts
const x = Effect.fn('x')(function* () { return 1; }, Effect.catchTag('A', h));
```

```gherkin
@rule:migrate-gen @fix:none @phase3 @DL-24 @map:Effect.gen @D-YE-05
Scenario: this inside the generator
  Given a generator whose body reads `this`
  When the rule runs with --fix
  Then it reports `fallbackYield` and the text does not change, because the arrow function would change the `this` binding
```
```ts
class S { run() { return Effect.gen(function* () { return this.v; }.bind(this)); } }
```

```gherkin
@rule:migrate-gen @fix:none @phase3 @DL-24 @map:Effect.gen @D-YE-05
Scenario: yield without a star and yield in an unsupported position
  Given a bare `yield x` and `foo(yield* a)` where the yield is an argument of an unknown call
  When the rule runs with --fix
  Then each reports `fallbackYield` and the generator is not rewritten
```
```ts
Effect.gen(function* () { const v = yield x; return foo(yield* a); });
```

```gherkin
@rule:migrate-gen @fix:none @phase3 @DL-24 @map:Effect.gen @D-YE-05
Scenario: yield star inside a nested arrow function stays and is reported
  Given a callback inside the generator that itself contains `yield*` through a nested generator
  When the rule runs with --fix
  Then a `yield*` that remains directly inside a plain nested function is reported `fallbackYield` and nothing is rewritten around it
```
```ts
Effect.gen(function* () { items.forEach((i) => { void (function* () { yield* step(i); })(); }); });
```

```gherkin
@rule:migrate-gen @fix:none @phase3 @DL-24 @map:Effect.gen @D-YE-05
Scenario: async generator function
  Given `Effect.gen(async function* () {...})`
  When the rule runs with --fix
  Then it reports `fallbackYield` and the text does not change
```
```ts
Effect.gen(async function* () { return 1; });
```

```gherkin
@rule:migrate-gen @fix:none @phase3 @DL-24 @map:Effect.gen @D-YE-05
Scenario: an options object as first argument
  Given `Effect.gen({ self: this }, function* () {...})`
  When the rule runs with --fix
  Then it reports `fallbackGenShape` and the text does not change
```
```ts
Effect.gen({ self: this }, function* () { return 1; });
```

```gherkin
@rule:migrate-gen @fix:none @map:Effect.gen @D-YE-05
Scenario: a pending inner generator is converted first
  Given an outer generator that yields a call to an inner `Effect.gen`
  When the rule runs with --fix in pass 1
  Then the inner generator is rewritten and the outer reports `pendingInner` without a fix
  And pass 2 rewrites the outer one; an operand that is an inline `op<S>()(...)` call contributes its own spec members `S` (here none), not a type query
```
```ts
Effect.gen(function* () { const a = yield* Effect.gen(function* () { return 1; }); });
```
```ts
Effect.gen(function* () { const a = yield* op('sample_L2')(async () => { return 1; }); });
```
```ts
op('sample_L2Op')(async ({ use }) => { const a = await use(op('sample_L2')(async () => { return 1; })); });
```

## Valid

```gherkin
@rule:migrate-gen @fix:none @D-YE-05
Scenario: a plain generator that is not an Effect.gen argument
  Given `function* ids() { yield 1; }` used with for-of
  When the rule runs
  Then there is no report
```
```ts
function* ids() { yield 1; }
for (const i of ids()) use(i);
```

```gherkin
@rule:migrate-gen @fix:none @D-YE-05
Scenario: Idempotent second pass
  Given the output of every auto scenario above
  When the rule runs with --fix a second time
  Then it reports 0 diagnostics and the text does not change
```

```gherkin
@rule:migrate-gen @fix:auto @map:Clock.currentTimeMillis @D-YE-05 @gap:T-870
Scenario: a local named now keeps its name and the context member is aliased
  Given `const now = yield* Clock.currentTimeMillis` inside `Effect.gen` (e2e src/clock.ts)
  When the rule runs with --fix
  Then the destructured member is aliased as `now: ctxNow` (alias = `ctx` plus the capitalised member name) and the call reads `ctxNow()`, so `const now = ctxNow()` does not redeclare `now` (no TS2300)
```
```ts
const stamp = (label: string) => Effect.gen(function* () {
  const now: number = yield* Clock.currentTimeMillis;
  return `${label}@${now}`;
});
```
```ts
const stamp = (label: string) => op('stamp')(async ({ now: ctxNow }) => {
  const now: number = ctxNow();
  return `${label}@${now}`;
});
```

```gherkin
@rule:migrate-gen @fix:auto @map:Effect.gen @D-YE-05 @gap:T-870
Scenario: every context member whose name is taken by a body-level local is aliased
  Given a body that declares `const use = yield* load(id)` and reads `Clock.currentTimeMillis`
  When the rule runs with --fix
  Then `use` is aliased as `use: ctxUse`, the await call reads `ctxUse(load(id))`, and `now` stays unaliased because no local is named `now`
```
```ts
Effect.gen(function* () {
  const use = yield* load(id);
  const t = yield* Clock.currentTimeMillis;
  return [use, t];
});
```
```ts
op<{ errors: ErrorOf<ReturnType<typeof load>>; deps: Deps<ReturnType<typeof load>> }>('sample_L2')(async ({ use: ctxUse, now }) => {
  const use = await ctxUse(load(id));
  const t = now();
  return [use, t];
});
```

```gherkin
@rule:migrate-gen @fix:auto @map:Clock.currentTimeMillis @D-YE-05 @gap:T-870
Scenario: a nested function parameter named now does not trigger an alias
  Given `(now) => now + 1` inside the body next to `yield* Clock.currentTimeMillis`
  When the rule runs with --fix
  Then the inner parameter shadows only inside the arrow, so the context member keeps the name `now`
```
```ts
Effect.gen(function* () {
  const t = yield* Clock.currentTimeMillis;
  return [1].map((now) => now + t);
});
```
```ts
op('sample_L2')(async ({ now }) => {
  const t = now();
  return [1].map((now) => now + t);
});
```

```gherkin
@rule:migrate-gen @fix:auto @map:Effect.gen @D-YE-04 @gap:T-872
Scenario: a service local with a member call types its spec from the service class only
  Given `const store = yield* Store; return yield* store.load(id)` (e2e src/lookup.ts:9)
  When the rule runs with --fix
  Then the spec is `{ errors: ErrorOf<ReturnType<Store['load']>>; deps: { store: Store } }`: a CALL of a service member is typed through `ReturnType` (a function type has no error, so `ErrorOf<Store['load']>` is `never` and `use` rejects the operand with 'error not declared'), and no query names the body-local `store` (no TS2552). A member that is itself an effect, as in `(yield* S).get`, keeps `ErrorOf<S['get']>`
```
```ts
const load = (id: string) => Effect.gen(function* () {
  const store = yield* Store;
  return yield* store.load(id);
});
```
```ts
const load = (id: string) => op<{ errors: ErrorOf<ReturnType<Store['load']>>; deps: { store: Store } }>('load')(async ({ use, deps }) => {
  const store = deps.store;
  return await use(store.load(id));
});
```

```gherkin
@rule:migrate-gen @fix:auto @map:Effect.gen @D-YE-04 @T-888 @e2e:e2e-sample/src/lookup.ts:3
Scenario: an imported service whose last value use disappears becomes a type-only import
  Given `import { Store } from './store.ts'` where `Store` is an interface after the services rewrite, and a generator whose only value use of `Store` is `yield* Store`
  When the rule runs with --fix
  Then `yield* Store` becomes `deps.store`, the generated spec names `Store` only as a type, and the import becomes `import type { Store }` in the same fix (a value import of an interface fails under verbatimModuleSyntax, TS1484)
  And an import whose name is still read as a value elsewhere in the file stays a value import
```
```ts
import { Store } from './store.ts';
const load = (id: string) => Effect.gen(function* () {
  const store = yield* Store;
  return yield* store.load(id);
});
```
```ts
import type { Store } from './store.ts';
const load = (id: string) => op<{ errors: ErrorOf<ReturnType<Store['load']>>; deps: { store: Store } }>('load')(async ({ use, deps }) => {
  const store = deps.store;
  return await use(store.load(id));
});
```

```gherkin
@rule:migrate-gen @fix:auto @map:Effect.gen @D-YE-04 @gap:T-872
Scenario: an operand that is a call on an effect namespace adds no type query
  Given `yield* Effect.logInfo(...)` after `yield* loadOrDefault(id)` (e2e src/batch.ts:17)
  When the rule runs with --fix
  Then the operand becomes `await use(Effect.logInfo(...))` and the spec lists queries for `loadOrDefault` only: a name that another rule removes (`Effect.logInfo` becomes `deps.log.info`) never appears in `ErrorOf` / `Deps`
```
```ts
Effect.gen(function* () {
  const name = yield* loadOrDefault(id);
  yield* Effect.logInfo(`loaded ${name}`);
  return name;
});
```
```ts
op<{ errors: ErrorOf<ReturnType<typeof loadOrDefault>>; deps: Deps<ReturnType<typeof loadOrDefault>> }>('sample_L2')(async ({ use }) => {
  const name = await use(loadOrDefault(id));
  await use(Effect.logInfo(`loaded ${name}`));
  return name;
});
```

```gherkin
@rule:migrate-gen @fix:auto @map:Effect.gen @D-YE-04 @gap:T-872
Scenario: a Cache.get operand adds no type query and the other operands keep theirs
  Given `yield* makeItemCache` and `yield* Cache.get(cache, 'a')` inside a test program (e2e test/sample.test.ts, TS18046)
  When the rule runs with --fix
  Then the spec lists `makeItemCache` only, and `Cache.get(...)` stays an `await use(...)` operand for the cache rule to rewrite
```
```ts
Effect.gen(function* () {
  const cache = yield* makeItemCache;
  const first = yield* Cache.get(cache, 'a');
  return first.name;
});
```
```ts
op<{ errors: ErrorOf<typeof makeItemCache>; deps: Deps<typeof makeItemCache> }>('sample_L2')(async ({ use }) => {
  const cache = await use(makeItemCache);
  const first = await use(Cache.get(cache, 'a'));
  return first.name;
});
```

```gherkin
@rule:migrate-gen @fix:auto @D-YE-01
Scenario Outline: Same output in oxlint, ESLint and rslint
  Given the source `Effect.gen(function* () { return yield* Effect.succeed(1); })`
  When the rule runs with --fix in <host>
  Then the output is `op('sample_L1')(async () => { return 1; })` byte for byte
  Examples:
    | host   |
    | oxlint |
    | eslint |
    | rslint |
```

## Named ops (SP-15, DL-50, DV-37, T-1053a)

Every op this rule writes is named where it is defined, in its final SP-15 form, `op<Spec>('name')(async (ctx) => …)`: the name is the string argument of `op` and the body stays an arrow. `Effect.fn('name')` and a named `fnUntraced` generator keep their own name. Otherwise the name is, in order: the const the call is initialised to, the const that holds the arrow function whose body is the call, the property key the call is the value of; with none of these the fallback site name `<file stem>_L<line>`. A name the body already mentions as an identifier gets the suffix `Op`. A body that uses `this` or `arguments` would stay an arrow (named like any other op), but a generator using `this` is already a `fallbackYield` report, so no such output exists. Naming is shared with migrate-combinators (`kit/op-naming.ts`).

```gherkin
@rule:migrate-gen @fix:auto @SP-15 @DL-50 @DV-37 @map:Effect.gen
Scenario: an op that is a property value is named by its key
  Given `Effect.gen` as the value of the property `run`
  When the rule runs with --fix
  Then the op is named `'run'`
```
```ts
const api = { run: Effect.gen(function* () { return 1; }) };
```
```ts
const api = { run: op('run')(async () => { return 1; }) };
```

```gherkin
@rule:migrate-gen @fix:auto @SP-15 @DL-50 @DV-37 @map:Effect.gen
Scenario: an op returned by a named arrow takes the arrow's name
  Given `const boot = () => Effect.gen(...)`
  When the rule runs with --fix
  Then the op is named `'boot'`
```
```ts
const boot = () => Effect.gen(function* () { return 1; });
```
```ts
const boot = () => op('boot')(async () => { return 1; });
```

```gherkin
@rule:migrate-gen @fix:auto @SP-15 @DL-50 @DV-37 @map:Effect.gen
Scenario: an op with no binding gets the fallback site name
  Given `Effect.gen` passed as an argument in `src/sample.ts` on line 2
  When the rule runs with --fix
  Then the op is named `'sample_L2'`
```
```ts
Effect.retry(Effect.gen(function* () { return 1; }), policy);
```
```ts
Effect.retry(op('sample_L2')(async () => { return 1; }), policy);
```

```gherkin
@rule:migrate-gen @fix:auto @SP-15 @DL-50 @DV-37 @map:Effect.gen
Scenario: a binding the body mentions gets the suffix Op
  Given `const loop = Effect.gen(...)` whose body returns `loop`
  When the rule runs with --fix
  Then the op is named `'loopOp'`, so the body still reaches the outer `loop`
```
```ts
const loop = Effect.gen(function* () { return loop; });
```
```ts
const loop = op('loopOp')(async () => { return loop; });
```

```gherkin
@rule:migrate-gen @SP-15 @DL-50 @DV-37
Scenario: an already named op is left alone
  Given `const nap = op('nap')(async () => { return 1; })`
  When the rule runs
  Then it reports nothing
```
```ts
const nap = op('nap')(async () => { return 1; });
```

## Memo reads (T-1261, MG-11, DL-56)

A memo read inside a generator reads the memoised function; the spec is built from the memo, never from a local declared inside the op body (TS2304) and never from `Deps<typeof memo>` (= `never`, `run(op, {})` stops type-checking).

```gherkin
@rule:migrate-gen @fix:auto @MG-11 @DL-56 @T-1261 @e2e:e2e-sample/test/sample.test.ts:62
Scenario: a same-file cache construction read with yield star becomes the plain name and types the later call from the memo
  Given `const makeItemCache = Cache.makeWith(...)` in the file and a generator that reads `const cache = yield* makeItemCache` then `yield* cache('a')`
  When the rule runs with --fix
  Then the read is `const cache = makeItemCache`, the call is `await use(cache('a'))`
  And the spec is `ErrorOf<ReturnType<typeof makeItemCache>>` / `Deps<ReturnType<typeof makeItemCache>>`, without `Deps<typeof makeItemCache>` and without `cache`
```
```ts
import { Cache, Effect } from 'effect';
const makeItemCache = Cache.makeWith((id: string) => Effect.succeed(id.length), { capacity: 16 });
const program = Effect.gen(function* () {
  const cache = yield* makeItemCache;
  return yield* cache('a');
});
```
```ts
import { Cache, Effect } from 'effect';
const makeItemCache = Cache.makeWith((id: string) => Effect.succeed(id.length), { capacity: 16 });
const program = op<{ errors: ErrorOf<ReturnType<typeof makeItemCache>>; deps: Deps<ReturnType<typeof makeItemCache>> }>('program')(async ({ use }) => {
  const cache = makeItemCache;
  return await use(cache('a'));
});
```

```gherkin
@rule:migrate-gen @fix:auto @MG-11 @DL-56 @T-1261 @e2e:e2e-sample/test/sample.test.ts:62
Scenario Outline: a listed cross-file memo read becomes the plain name and types the later call from the memo
  Given the option `{ memoExports: ['<local>'] }`, the import `<import>` and a generator that reads `const cache = yield* <local>` then `yield* cache('a')`
  When the rule runs with --fix
  Then the read is `const cache = <local>` and the spec is `ErrorOf<ReturnType<typeof <local>>>` / `Deps<ReturnType<typeof <local>>>`
  Examples:
    | import                                                    | local         |
    | import { makeItemCache } from './lookup.ts';              | makeItemCache |
    | import { makeItemCache as itemCache } from './lookup.ts'; | itemCache     |
```
```ts
import { makeItemCache as itemCache } from './lookup.ts';
const program = Effect.gen(function* () {
  const cache = yield* itemCache;
  return yield* cache('a');
});
```
```ts
import { makeItemCache as itemCache } from './lookup.ts';
const program = op<{ errors: ErrorOf<ReturnType<typeof itemCache>>; deps: Deps<ReturnType<typeof itemCache>> }>('program')(async ({ use }) => {
  const cache = itemCache;
  return await use(cache('a'));
});
```

```gherkin
@rule:migrate-gen @fix:auto @MG-11 @DL-56 @T-1261
Scenario Outline: without the name in the list an imported read stays an ordinary operand
  Given the option <options>, the import `import { makeItemCache as itemCache } from './lookup.ts';` and the same generator
  When the rule runs with --fix
  Then the read is `await use(itemCache)` and the spec is built from type queries as for any operand
  And the later `cache('a')` adds no entry: `cache` is a body local, out of scope at the op spec (T-1395)
  Examples:
    | options                         |
    | none                            |
    | `{ memoExports: [] }`           |
    | `{ memoExports: ['otherCache'] }` |
```
```ts
const program = op<{ errors: ErrorOf<typeof itemCache>; deps: Deps<typeof itemCache> }>('program')(async ({ use }) => {
  const cache = await use(itemCache);
  return await use(cache('a'));
});
```

```gherkin
@rule:migrate-gen @fix:none @DL-56 @T-1261
Scenario: the option shape is validated
  Given the rule options `{ memoExports: ['makeItemCache'] }`, `{ memoExports: [] }` and `{}`
  When the configuration is loaded
  Then the host accepts each of them, and also a configuration without options
  And it rejects `{ memoExports: 'makeItemCache' }`, `{ memoExports: [1] }` and an unknown key `{ memos: [] }`
```

## Cache.get on a memo local (T-1275, MG-11, DL-56)

The Effect-era read `yield* Cache.get(cache, key)` on a local bound by a memo read is the same call as `yield* cache(key)` (migrate-cache rewrites it afterwards): the spec is typed from the memo, exactly as for the direct call. A `Cache.get` on a local that no memo read bound keeps the T-872 behaviour (an `await use(...)` operand with no spec ref).

```gherkin
@rule:migrate-gen @fix:auto @MG-11 @DL-56 @T-1275 @e2e:e2e-sample/test/sample.test.ts:56
Scenario: a Cache.get on a same-file memo local is typed from the memo
  Given `const makeItemCache = Cache.makeWith(...)` in the file and a generator that reads `const cache = yield* makeItemCache` then `yield* Cache.get(cache, 'a')` twice
  When the rule runs with --fix
  Then the read is `const cache = makeItemCache` and each get is `await use(Cache.get(cache, 'a'))` for migrate-cache to rewrite
  And the spec is `ErrorOf<ReturnType<typeof makeItemCache>>` / `Deps<ReturnType<typeof makeItemCache>>` (listed once), not `op()`
```
```ts
import { Cache, Effect } from 'effect';
const makeItemCache = Cache.makeWith((id: string) => Effect.succeed(id.length), { capacity: 16 });
const program = Effect.gen(function* () {
  const cache = yield* makeItemCache;
  const first = yield* Cache.get(cache, 'a');
  const second = yield* Cache.get(cache, 'a');
  return first + second;
});
```
```ts
import { Cache, Effect } from 'effect';
const makeItemCache = Cache.makeWith((id: string) => Effect.succeed(id.length), { capacity: 16 });
const program = op<{ errors: ErrorOf<ReturnType<typeof makeItemCache>>; deps: Deps<ReturnType<typeof makeItemCache>> }>('program')(async ({ use }) => {
  const cache = makeItemCache;
  const first = await use(Cache.get(cache, 'a'));
  const second = await use(Cache.get(cache, 'a'));
  return first + second;
});
```

```gherkin
@rule:migrate-gen @fix:auto @MG-11 @DL-56 @T-1275 @e2e:e2e-sample/test/sample.test.ts:56
Scenario Outline: a Cache.get on a listed cross-file memo local is typed from the memo
  Given the option `{ memoExports: ['<local>'] }`, the import `<import>` and the same generator reading `<local>`
  When the rule runs with --fix
  Then the spec is `ErrorOf<ReturnType<typeof <local>>>` / `Deps<ReturnType<typeof <local>>>`
  Examples:
    | import                                                    | local         |
    | import { makeItemCache } from './lookup.ts';              | makeItemCache |
    | import { makeItemCache as itemCache } from './lookup.ts'; | itemCache     |
```

```gherkin
@rule:migrate-gen @fix:auto @MG-11 @DL-56 @T-1275
Scenario: a Cache.get on a local that no memo read bound adds no spec ref
  Given the option `{ memoExports: ['makeItemCache'] }` and a generator that only reads `yield* Cache.get(store, 'a')` where `store` is a parameter
  When the rule runs with --fix
  Then the get is `await use(Cache.get(store, 'a'))` and the generic stays `op()`
```
```ts
const program = (store: Store) => op('program')(async ({ use }) => {
  const first = await use(Cache.get(store, 'a'));
  return first;
});
```
