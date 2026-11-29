/*
# Feature: yagni-effect/migrate-gen (packages/eslint-plugin-yagni-effect, src/rules/migrate-gen.ts)

Task T-313. Rule kind: migration. Mode: syntax, plus typed suggestions where type information exists. Fix: auto when the generator is self-contained, otherwise suggest (typed) or manual.

Target (core.d.ts section 3): `op<Spec>()(async ({ use, fail, deps, signal, now, sleep }) => body)`, with `Spec = { errors?: ...; deps?: ... }`.

What the rule owns (D-YE-05): every `Effect.gen(function* () {...})`, `Effect.fn('name')(function* (...) {...})` and `Effect.fnUntraced(function* (...) {...})`, the `yield*` expressions inside them and each yield's leaf, and the types `Effect.Effect<A, E, R>`, `Effect.Success`, `Effect.Error`, `Effect.Services`. Other rules skip nodes inside generators, except whole sub-expressions that are calls they own (inner-first).

Rewrite of a `yield*` operand `x`:
- `Clock.currentTimeMillis` becomes `now()`.
- `Effect.succeed(v)` becomes `v`; `Effect.sync(f)` becomes `f()`; `Effect.fail(e)` and `new X(...)` of a class that extends a tagged base become `return fail(e)` / `return fail(new X(...))`; `Effect.sleep(d)` becomes `await sleep(<ms>)` (durations per D-YE-21).
- An identifier that starts with an upper-case letter and is not called is a service tag: `yield* RouterConfig` becomes `deps.routerConfig` (key = lowerCamel of the class name, a leading acronym fully lower-cased: `SQSClient` gives `sqsClient`, D-YE-03). `yield* (yield* S).member` becomes `await use(deps.s.member)`.
- Any other operand becomes `await use(x)`.

Spec is built from type queries so it stays syntax-only and type-correct (D-YE-04): `errors` is the union of `ErrorOf<typeof ref>` / `ErrorOf<ReturnType<typeof fn>>` for used operands and of the classes passed to `fail`; `deps` is the intersection of `Deps<...>` queries plus `{ key: Service }` entries for service tags. A spec key with no members is omitted; with no members at all the call is `op()`.

Context members are destructured only when used, always in the order `use, fail, deps, signal, now, sleep` (`random` is never produced). The span name of `Effect.fn('name')` is dropped, no comment is left (D-YE-07).

Imports are not edited here (D-YE-06). Examples omit them.

Message ids: `autoGen` (auto), `autoEffectType` (auto), `suggestInlineSpec` (typed suggestion id `inlineSpec`), `pendingInner` (no fix, inner-first), `manualGenShape` (no fix). Guide anchor `#generators`.

How to read this file: each scenario is a gherkin block followed by fenced `ts` blocks (source, then expected output). Unit tests are generated from this BDD description.

Background:
```gherkin
Background:
  Given the rule `yagni-effect/migrate-gen` is enabled at severity error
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
const one = op()(async () => { return 1; });
```

```gherkin
@rule:migrate-gen @fix:auto @map:Effect.fn @D-YE-07 @D-YE-05 @pr55:src/signature.ts:59
Scenario: Effect.fn with parameters becomes a function returning an op, span name dropped
  Given the source below
  When the rule runs with --fix
  Then the parameters move to an outer arrow function and the span name `'verify'` is gone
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
const verify = (input: In) => op<{ errors: Rejected }>()(async ({ fail, now }) => {
  const t = now();
  if (!ok(input, t)) return fail(new Rejected({ reason: 'x' }));
  return t;
});
```

```gherkin
@rule:migrate-gen @fix:auto @map:Effect.fnUntraced @D-YE-05
Scenario: Effect.fnUntraced is handled like Effect.fn without a name
  Given the source below
  When the rule runs with --fix
  Then the output is the second block
```
```ts
const double = Effect.fnUntraced(function* (n: number) { return n * 2; });
```
```ts
const double = (n: number) => op()(async () => { return n * 2; });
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
op<{ errors: ErrorOf<ReturnType<typeof verify>> | ErrorOf<typeof load>; deps: Deps<ReturnType<typeof verify>> & Deps<typeof load> }>()(async ({ use }) => {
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
op<{ deps: { routerConfig: RouterConfig } }>()(async ({ deps }) => {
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
op<{ deps: { sqsClient: SQSClient } }>()(async ({ deps }) => {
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
op<{ errors: ErrorOf<SigningSecret['get']>; deps: { signingSecret: SigningSecret } }>()(async ({ use, deps }) => {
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
op<{ errors: Gone }>()(async ({ fail, sleep }) => {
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
op<{ errors: Neg }>()(async ({ fail, now }) => {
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
op<{ errors: ErrorOf<ReturnType<typeof send>>; deps: Deps<ReturnType<typeof send>> }>()(async ({ use }) => {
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
op<{ errors: ErrorOf<typeof a>; deps: Deps<typeof a> }>()(async ({ use }) => {
  try { await use(a); } finally { cleanup(); }
});
```

```gherkin
@rule:migrate-gen @fix:auto @map:Effect.gen @D-YE-05
Scenario: parameter destructuring of Effect.fn is kept
  Given `Effect.fn` with a destructured parameter and a default
  When the rule runs with --fix
  Then the parameter list text is copied unchanged to the arrow function
```
```ts
const f = Effect.fn('f')(function* ({ id, n = 1 }: In) { return id + n; });
```
```ts
const f = ({ id, n = 1 }: In) => op()(async () => { return id + n; });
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
op<{ errors: RetryableOutcome | ErrorOf<Delivery['send']>; deps: { delivery: Delivery } }>()(async ({ use, fail, deps }) => {
  const delivery = deps.delivery;
  let last = NOT_ATTEMPTED;
  last = await use(delivery.send(req));
  if (isRetryable(last)) return fail(new RetryableOutcome({ outcome: last }));
  return last;
});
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
op<{ errors: Rejected | DiscoveryFailed; deps: { routerConfig: RouterConfig } }>()(async ({ use }) => { return await use(verify(x)); });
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

## Manual and pending

```gherkin
@rule:migrate-gen @fix:manual @map:Effect.fn @D-YE-05
Scenario: Effect.fn with pipeable extra arguments
  Given `Effect.fn('x')(function* () {...}, Effect.catchTag('A', h))`
  When the rule runs
  Then it reports `manualGenShape` at 1:1 with guide link `#generators` and offers no fix
```
```ts
const x = Effect.fn('x')(function* () { return 1; }, Effect.catchTag('A', h));
```

```gherkin
@rule:migrate-gen @fix:manual @map:Effect.gen @D-YE-05
Scenario: this inside the generator
  Given a generator whose body reads `this`
  When the rule runs
  Then it reports `manualGenShape` and offers no fix, because the arrow function would change `this` binding semantics in the guide's view
```
```ts
class S { run() { return Effect.gen(function* () { return this.v; }.bind(this)); } }
```

```gherkin
@rule:migrate-gen @fix:manual @map:Effect.gen @D-YE-05
Scenario: yield without a star and yield in an unsupported position
  Given a bare `yield x` and `foo(yield* a)` where the yield is an argument of an unknown call
  When the rule runs
  Then each reports `manualGenShape` and the generator is not rewritten
```
```ts
Effect.gen(function* () { const v = yield x; return foo(yield* a); });
```

```gherkin
@rule:migrate-gen @fix:manual @map:Effect.gen @D-YE-05
Scenario: yield star inside a nested arrow function stays and is reported
  Given a callback inside the generator that itself contains `yield*` through a nested `Effect.gen`
  When the rule runs
  Then the nested generator is converted first (inner-first) and a `yield*` that remains directly inside a plain arrow is reported `manualGenShape`
```
```ts
Effect.gen(function* () { items.forEach((i) => { void (function* () { yield* step(i); })(); }); });
```

```gherkin
@rule:migrate-gen @fix:manual @map:Effect.gen @D-YE-05
Scenario: async generator function
  Given `Effect.gen(async function* () {...})`
  When the rule runs
  Then it reports `manualGenShape` and offers no fix
```
```ts
Effect.gen(async function* () { return 1; });
```

```gherkin
@rule:migrate-gen @fix:manual @map:Effect.gen @D-YE-05
Scenario: an options object as first argument
  Given `Effect.gen({ self: this }, function* () {...})`
  When the rule runs
  Then it reports `manualGenShape` and offers no fix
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
Effect.gen(function* () { const a = yield* op()(async () => { return 1; }); });
```
```ts
op()(async ({ use }) => { const a = await use(op()(async () => { return 1; })); });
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
@rule:migrate-gen @fix:auto @D-YE-01
Scenario Outline: Same output in oxlint, ESLint and rslint
  Given the source `Effect.gen(function* () { return yield* Effect.succeed(1); })`
  When the rule runs with --fix in <host>
  Then the output is `op()(async () => { return 1; })` byte for byte
  Examples:
    | host   |
    | oxlint |
    | eslint |
    | rslint |
```

Unit tests are generated from this BDD description.
*/

import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report, reportAt, reportWithSuggestions } from '../support/cases.ts';
import { migrateGenRule } from '../../src/rules/migrate-gen.ts';

// The scenarios omit imports; the Background says `Effect`, `Clock`, `Duration` are imported from effect.
// This header is prepended to code and output of every case (so reports sit on line 2).
const HEADER = "import { Clock, Duration, Effect } from 'effect';\n";
const withHeader = (code: string): string => `${HEADER}${code}`;
const lines = (...rows: string[]): string => rows.join('\n');

const valid: ValidCase[] = [
  {
    name: '[migrate-gen] a plain generator that is not an Effect.gen argument',
    code: withHeader(lines('function* ids() { yield 1; }', 'for (const i of ids()) use(i);')),
  },
  {
    name: '[migrate-gen] an already migrated op',
    code: withHeader('const one = op()(async () => { return 1; });'),
  },
];

/** One auto scenario: a single `autoGen` report and the rewritten source. */
function auto(title: string, code: string, output: string): InvalidCase {
  return {
    name: `[migrate-gen] ${title}`,
    code: withHeader(code),
    errors: [report('autoGen')],
    output: withHeader(output),
  };
}

/** One manual scenario: `manualGenShape` reports and no fix. */
function manual(title: string, code: string, count = 1): InvalidCase {
  return {
    name: `[migrate-gen] ${title}`,
    code: withHeader(code),
    errors: Array.from({ length: count }, () => report('manualGenShape')),
    output: null,
  };
}

const invalid: InvalidCase[] = [
  {
    name: '[migrate-gen] a leaf-only body',
    code: withHeader('const one = Effect.gen(function* () { return 1; });'),
    errors: [reportAt('autoGen', 2, 13)],
    output: withHeader('const one = op()(async () => { return 1; });'),
  },
  auto(
    'Effect.fn with parameters becomes a function returning an op, span name dropped',
    lines(
      "const verify = Effect.fn('verify')(function* (input: In) {",
      '  const t = yield* Clock.currentTimeMillis;',
      "  if (!ok(input, t)) return yield* new Rejected({ reason: 'x' });",
      '  return t;',
      '});',
    ),
    lines(
      'const verify = (input: In) => op<{ errors: Rejected }>()(async ({ fail, now }) => {',
      '  const t = now();',
      "  if (!ok(input, t)) return fail(new Rejected({ reason: 'x' }));",
      '  return t;',
      '});',
    ),
  ),
  auto(
    'Effect.fnUntraced is handled like Effect.fn without a name',
    'const double = Effect.fnUntraced(function* (n: number) { return n * 2; });',
    'const double = (n: number) => op()(async () => { return n * 2; });',
  ),
  auto(
    'sub-effects become await use(sub) with the spec from type queries',
    lines(
      'Effect.gen(function* () {',
      '  const s = yield* verify(x);',
      '  const p = yield* load;',
      '  return s + p;',
      '});',
    ),
    lines(
      'op<{ errors: ErrorOf<ReturnType<typeof verify>> | ErrorOf<typeof load>; deps: Deps<ReturnType<typeof verify>> & Deps<typeof load> }>()(async ({ use }) => {',
      '  const s = await use(verify(x));',
      '  const p = await use(load);',
      '  return s + p;',
      '});',
    ),
  ),
  auto(
    'service yields become deps entries with lowerCamel keys',
    lines(
      'Effect.gen(function* () {',
      '  const cfg = yield* RouterConfig;',
      '  return cfg.port;',
      '});',
    ),
    lines(
      'op<{ deps: { routerConfig: RouterConfig } }>()(async ({ deps }) => {',
      '  const cfg = deps.routerConfig;',
      '  return cfg.port;',
      '});',
    ),
  ),
  auto(
    'a leading acronym in the service name is fully lower-cased',
    lines('Effect.gen(function* () {', '  const c = yield* SQSClient;', '  return c;', '});'),
    lines(
      'op<{ deps: { sqsClient: SQSClient } }>()(async ({ deps }) => {',
      '  const c = deps.sqsClient;',
      '  return c;',
      '});',
    ),
  ),
  auto(
    'a member effect of a service',
    lines(
      'Effect.gen(function* () {',
      '  const secret = yield* (yield* SigningSecret).get;',
      '  return secret;',
      '});',
    ),
    lines(
      "op<{ errors: ErrorOf<SigningSecret['get']>; deps: { signingSecret: SigningSecret } }>()(async ({ use, deps }) => {",
      '  const secret = await use(deps.signingSecret.get);',
      '  return secret;',
      '});',
    ),
  ),
  auto(
    'leaf rewrites inside the body',
    lines(
      'Effect.gen(function* () {',
      '  const a = yield* Effect.succeed(x);',
      '  const b = yield* Effect.sync(f);',
      '  yield* Effect.sleep(Duration.millis(250));',
      '  if (a) return yield* Effect.fail(new Gone());',
      '  return b;',
      '});',
    ),
    lines(
      'op<{ errors: Gone }>()(async ({ fail, sleep }) => {',
      '  const a = x;',
      '  const b = f();',
      '  await sleep(250);',
      '  if (a) return fail(new Gone());',
      '  return b;',
      '});',
    ),
  ),
  {
    name: '[migrate-gen] the Effect type in a return annotation becomes Op',
    code: withHeader('function send(r: Req): Effect.Effect<Out, never, Dep> { return impl(r); }'),
    errors: [report('autoEffectType')],
    output: withHeader('function send(r: Req): Op<Out, never, Dep> { return impl(r); }'),
  },
  {
    name: '[migrate-gen] the helper types Success, Error and Services map to ValueOf, ErrorOf and Deps',
    code: withHeader(
      lines(
        'type A = Effect.Success<typeof job>;',
        'type E = Effect.Error<typeof job>;',
        'type R = Effect.Services<typeof job>;',
      ),
    ),
    errors: [report('autoEffectType'), report('autoEffectType'), report('autoEffectType')],
    output: withHeader(
      lines(
        'type A = ValueOf<typeof job>;',
        'type E = ErrorOf<typeof job>;',
        'type R = Deps<typeof job>;',
      ),
    ),
  },
  auto(
    'the context lists only used members in the fixed order',
    lines(
      'Effect.gen(function* () {',
      '  const t = yield* Clock.currentTimeMillis;',
      '  if (t < 0) return yield* new Neg();',
      '  return t;',
      '});',
    ),
    lines(
      'op<{ errors: Neg }>()(async ({ fail, now }) => {',
      '  const t = now();',
      '  if (t < 0) return fail(new Neg());',
      '  return t;',
      '});',
    ),
  ),
  auto(
    'yield inside loops and labels is a straight rewrite',
    lines(
      'Effect.gen(function* () {',
      '  outer: for (const t of ts) {',
      '    const r = yield* send(t);',
      '    if (r.done) break outer;',
      '  }',
      '});',
    ),
    lines(
      'op<{ errors: ErrorOf<ReturnType<typeof send>>; deps: Deps<ReturnType<typeof send>> }>()(async ({ use }) => {',
      '  outer: for (const t of ts) {',
      '    const r = await use(send(t));',
      '    if (r.done) break outer;',
      '  }',
      '});',
    ),
  ),
  auto(
    'try and finally around a yield',
    lines('Effect.gen(function* () {', '  try { yield* a; } finally { cleanup(); }', '});'),
    lines(
      'op<{ errors: ErrorOf<typeof a>; deps: Deps<typeof a> }>()(async ({ use }) => {',
      '  try { await use(a); } finally { cleanup(); }',
      '});',
    ),
  ),
  auto(
    'parameter destructuring of Effect.fn is kept',
    "const f = Effect.fn('f')(function* ({ id, n = 1 }: In) { return id + n; });",
    'const f = ({ id, n = 1 }: In) => op()(async () => { return id + n; });',
  ),
  auto(
    'a router-style body with closures and a retryable fake error',
    lines(
      'Effect.gen(function* () {',
      '  const delivery = yield* Delivery;',
      '  let last = NOT_ATTEMPTED;',
      '  last = yield* delivery.send(req);',
      '  if (isRetryable(last)) return yield* new RetryableOutcome({ outcome: last });',
      '  return last;',
      '});',
    ),
    lines(
      "op<{ errors: RetryableOutcome | ErrorOf<Delivery['send']>; deps: { delivery: Delivery } }>()(async ({ use, fail, deps }) => {",
      '  const delivery = deps.delivery;',
      '  let last = NOT_ATTEMPTED;',
      '  last = await use(delivery.send(req));',
      '  if (isRetryable(last)) return fail(new RetryableOutcome({ outcome: last }));',
      '  return last;',
      '});',
    ),
  ),
  auto(
    'same output in every host for succeed',
    'Effect.gen(function* () { return yield* Effect.succeed(1); })',
    'op()(async () => { return 1; })',
  ),
  manual(
    'Effect.fn with pipeable extra arguments',
    "const x = Effect.fn('x')(function* () { return 1; }, Effect.catchTag('A', h));",
  ),
  manual(
    'this inside the generator',
    'class S { run() { return Effect.gen(function* () { return this.v; }.bind(this)); } }',
  ),
  manual(
    'yield without a star and yield in an unsupported position',
    'Effect.gen(function* () { const v = yield x; return foo(yield* a); });',
    2,
  ),
  manual(
    'yield star inside a nested arrow function stays and is reported',
    'Effect.gen(function* () { items.forEach((i) => { void (function* () { yield* step(i); })(); }); });',
  ),
  manual('async generator function', 'Effect.gen(async function* () { return 1; });'),
  manual(
    'an options object as first argument',
    'Effect.gen({ self: this }, function* () { return 1; });',
  ),
  {
    name: '[migrate-gen] a pending inner generator is converted first (pass 1)',
    code: withHeader(
      'Effect.gen(function* () { const a = yield* Effect.gen(function* () { return 1; }); });',
    ),
    errors: [report('pendingInner'), report('autoGen')],
    output: withHeader(
      'Effect.gen(function* () { const a = yield* op()(async () => { return 1; }); });',
    ),
    followUp: true,
  },
  auto(
    'a pending inner generator is converted first (pass 2: an inline op contributes no type query)',
    'Effect.gen(function* () { const a = yield* op()(async () => { return 1; }); });',
    'op()(async ({ use }) => { const a = await use(op()(async () => { return 1; })); });',
  ),
];

runRuleCases('migrate-gen', migrateGenRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });

// Typed mode (ESLint with projectService only; oxlint has no type information, D-YE-01).
const typedInvalid: InvalidCase[] = [
  {
    name: '[migrate-gen] typed mode offers an inlined spec',
    code: lines(
      "import { Effect } from 'effect';",
      'class Rejected {}',
      'class DiscoveryFailed {}',
      'declare const x: number;',
      'declare const verify: (x: number) => Effect<string, Rejected | DiscoveryFailed>;',
      'Effect.gen(function* () { return yield* verify(x); });',
    ),
    errors: [
      {
        ...reportWithSuggestions('autoGen', [
          {
            messageId: 'inlineSpec',
            output: lines(
              "import { Effect } from 'effect';",
              'class Rejected {}',
              'class DiscoveryFailed {}',
              'declare const x: number;',
              'declare const verify: (x: number) => Effect<string, Rejected | DiscoveryFailed>;',
              'op<{ errors: Rejected | DiscoveryFailed }>()(async ({ use }) => { return await use(verify(x)); });',
            ),
          },
        ]),
      },
    ],
    output: lines(
      "import { Effect } from 'effect';",
      'class Rejected {}',
      'class DiscoveryFailed {}',
      'declare const x: number;',
      'declare const verify: (x: number) => Effect<string, Rejected | DiscoveryFailed>;',
      'op<{ errors: ErrorOf<ReturnType<typeof verify>>; deps: Deps<ReturnType<typeof verify>> }>()(async ({ use }) => { return await use(verify(x)); });',
    ),
    followUp: true,
  },
];

runRuleCases(
  'migrate-gen',
  migrateGenRule,
  { valid: [], invalid: typedInvalid },
  { hosts: ['eslint'], typed: true },
);
