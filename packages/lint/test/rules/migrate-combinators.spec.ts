/*
# Feature: yagni-effect/migrate-combinators (packages/lint, src/rules/migrate-combinators.ts)

Task T-771 (phase 3 re-plan; supersedes T-319, which left andThen, flatMap, fail, die, filterOrFail and flip to suggestions and manual items). Rule kind: migration. Mode: syntax. Fix: automatic everywhere (MG-01 T-02: callbacks returning effects become ops). Decision D-YE-09: value combinators and constructors outside generators: map, tap, as, asVoid, andThen, flatMap, succeed, sync, fail, die, provideService, filterOrFail, ignore, orDie, flip. Rule name in configs: `@better-effect/migrate-combinators`.

Targets (`ai-plans/bdd/core/`): `map(op, f)`, `tap(op, f)`, `orElse(op, handler)`, `provide(op, deps)`, `asResult(op)`; standalone constants and bodies become `op<Spec>()(async ({ use, fail }) => ...)` (spec by type queries `ErrorOf<typeof x>`, `ErrorOf<ReturnType<typeof f>>`, `Deps<...>`, D-YE-04). A thrown value in an op is a defect and keeps the ORIGINAL object (DV-03).

Rules of ownership:
- Only data-first calls are handled; pipes are rewritten earlier by migrate-pipe (D-YE-08).
- Code inside `Effect.gen` / `Effect.fn` is owned by migrate-gen, except whole call expressions this rule owns inside a `yield*` operand (inner-first, D-YE-05).
- A node in callback-return position (`() => Effect.succeed(x)` as the handler of `catchTag`, `timeoutOrElse`, ...) belongs to the parent combinator's rule (`ownsCallbackReturns`); this rule reports nothing there.
- A `flip` directly inside a runner belongs to migrate-run.
- Provided dependency keys are lowerCamel of the service class name (D-YE-03). Imports are not edited here except the import of the generated `flip` helper (D-YE-06).

Rewrites new in phase 3:
- `Effect.andThen(a, (x) => b(x))` and `Effect.flatMap(a, (x) => b(x))` where the callback returns an effect (a call or an identifier) become an op body: `const x = await use(a); return await use(b(x));`. A callback returning a plain value (a literal, an operator expression, a member read, an object) stays `map(a, f)`. The syntax test is a heuristic; a wrong guess is a type error that the typecheck step of the loop repairs.
- `Effect.andThen(a, b)` with an effect value (not a function) becomes `await use(a); return await use(b);`; when `b` is `Effect.fail(e)` the second statement is `return fail(e)`.
- `Effect.filterOrFail(op, pred, orFail)` becomes an op body `if (!pred(v)) return fail(orFail(v));` returning `v`; function literals are inlined and their parameter names are used for the variable.
- Standalone `Effect.fail(e)` becomes `op<{ errors: ... }>()(async ({ fail }) => fail(e))`; `Effect.die(e)` becomes `op()(async () => { throw e; })` (a defect with the original value).
- Standalone `Effect.flip(op)` becomes `flip(op)` from the generated helper `src/migrated/flip.ts` (written by the CLI from `asResult` and `fail`; this rule only adds the import).

Message ids and texts (what is wrong, then Fix):
- `autoCombinator`: "This Effect combinator has a direct counterpart. Fix: use the data-first function (`map`, `tap`, `provide`, `orElse`)."
- `autoBody`: "A callback that returns an effect becomes an op body. Fix: write `op<Spec>()(async ({ use, fail }) => { ... })` with `await use(...)`."
- `autoOp`: "A standalone failure or defect is an op. Fix: `op()(async ({ fail }) => fail(e))` or `op()(async () => { throw e; })`."
- `autoFlip`: "`flip` has no core counterpart. Fix: import the generated `flip` helper."

Guide anchors `#combinators`, `#flip`. How to read this file: each scenario is a gherkin block followed by fenced `ts` blocks (source, then expected output). Unit tests are generated from this BDD description.

Background:
```gherkin
Background:
  Given the rule `@better-effect/migrate-combinators` is enabled at severity error
  And the file under lint is `src/sample.ts` with `Effect` imported from effect
  And the host is any of oxlint, ESLint 10 or rslint
```

## Auto (kept from the earlier wave)

```gherkin
@rule:migrate-combinators @fix:auto @map:Effect.map @D-YE-09 @pr55:src/aws.ts:39
Scenario: data-first map
  Given the source below
  When the rule runs with --fix
  Then it reports `autoCombinator` at 1:1 and the output is the second block
```
```ts
Effect.map(load, (r) => r.x);
```
```ts
map(load, (r) => r.x);
```

```gherkin
@rule:migrate-combinators @fix:auto @map:Effect.tap @D-YE-09
Scenario: data-first tap
  Given the source below
  When the rule runs with --fix
  Then only the callee changes
```
```ts
Effect.tap(load, (r) => log(r));
```
```ts
tap(load, (r) => log(r));
```

```gherkin
@rule:migrate-combinators @fix:auto @map:Effect.as @D-YE-09 @pr55:src/handler.ts:100
Scenario: as and asVoid become map with a constant thunk
  Given two statements
  When the rule runs with --fix
  Then `Effect.as(x, v)` becomes `map(x, () => v)` and `Effect.asVoid(x)` becomes `map(x, () => undefined)`
```
```ts
Effect.as(emit(e), res);
Effect.asVoid(write);
```
```ts
map(emit(e), () => res);
map(write, () => undefined);
```

```gherkin
@rule:migrate-combinators @fix:auto @map:Effect.as @D-YE-09
Scenario: as with an object literal value is parenthesised
  Given the value is an object literal
  When the rule runs with --fix
  Then the thunk body is wrapped in parentheses so it is not read as a block
```
```ts
Effect.as(x, { ok: true });
```
```ts
map(x, () => ({ ok: true }));
```

```gherkin
@rule:migrate-combinators @fix:auto @map:Effect.provideService @D-YE-03 @pr55:src/targets.ts:120
Scenario: provideService uses a lowerCamel key
  Given `Effect.provideService(query, LifecycleTable, table)`
  When the rule runs with --fix
  Then it becomes `provide(query, { lifecycleTable: table })`
```
```ts
Effect.provideService(query, LifecycleTable, table);
```
```ts
provide(query, { lifecycleTable: table });
```

```gherkin
@rule:migrate-combinators @fix:auto @map:Effect.succeed @D-YE-09 @pr55:src/metrics.ts:15
Scenario: succeed and sync as standalone ops
  Given two constants outside any generator
  When the rule runs with --fix
  Then each becomes an op whose body returns the value or calls the thunk
```
```ts
const z = Effect.succeed(0);
const t = Effect.sync(() => Date.now());
```
```ts
const z = op()(async function z() { return 0; });
const t = op()(async function t() { return Date.now(); });
```

```gherkin
@rule:migrate-combinators @fix:auto @map:Effect.sync @D-YE-09 @pr55:src/metrics.ts:15
Scenario: Effect.sync around console.log stays a plain top-level log call
  Given the router's metric emitter `Effect.sync(() => console.log(line))`
  When the rule runs with --fix
  Then the body keeps `console.log(line)` untouched (it is not Effect.log, so the log-port rule does not apply)
```
```ts
const emit = (line: string) => Effect.sync(() => console.log(line));
```
```ts
const emit = (line: string) => op()(async function emit() { return console.log(line); });
```

```gherkin
@rule:migrate-combinators @fix:auto @map:Effect.ignore @D-YE-09
Scenario: ignore and orDie
  Given two statements
  When the rule runs with --fix
  Then `Effect.ignore(rm)` becomes `orElse(rm, () => undefined)` and `Effect.orDie(x)` becomes `orElse(x, (e) => { throw e; })`
```
```ts
Effect.ignore(rm);
Effect.orDie(x);
```
```ts
orElse(rm, () => undefined);
orElse(x, (e) => { throw e; });
```

```gherkin
@rule:migrate-combinators @fix:auto @phase3 @MG-01 @map:Effect.andThen @D-YE-09 @pr55:src/cli/aws-secrets.ts:50
Scenario: andThen with a function that returns a plain value
  Given `Effect.andThen(a, (x) => g(x))` where the function returns a plain value
  When the rule runs with --fix
  Then it becomes `map(a, (x) => g(x))`
```
```ts
Effect.andThen(a, (x) => x + 1);
```
```ts
map(a, (x) => x + 1);
```

## Auto (phase 3)

```gherkin
@rule:migrate-combinators @fix:auto @phase3 @MG-01 @D-02 @map:Effect.andThen @map:Effect.flatMap @pr55:src/cli/aws-secrets.ts:50
Scenario: andThen and flatMap with a function that returns an effect
  Given `Effect.andThen(a, (x) => b(x))` and `Effect.flatMap(a, (x) => b(x))`
  When the rule runs with --fix
  Then each reports `autoBody` and becomes an op body that awaits the source, then the effect the function returns
```
```ts
const t1 = Effect.andThen(a, (x) => b(x));
const t2 = Effect.flatMap(a, (x) => b(x));
```
```ts
const t1 = op<{ errors: ErrorOf<typeof a> | ErrorOf<ReturnType<typeof b>>; deps: Deps<typeof a> & Deps<ReturnType<typeof b>> }>()(async function t1({ use }) {
  const x = await use(a);
  return await use(b(x));
});
const t2 = op<{ errors: ErrorOf<typeof a> | ErrorOf<ReturnType<typeof b>>; deps: Deps<typeof a> & Deps<ReturnType<typeof b>> }>()(async function t2({ use }) {
  const x = await use(a);
  return await use(b(x));
});
```

```gherkin
@rule:migrate-combinators @fix:auto @phase3 @MG-01 @T-885 @map:Effect.flatMap @e2e:e2e-sample/src/store.ts:19
Scenario: flatMap whose function returns either of two effects becomes an op body, never a map that returns ops
  Given `Effect.flatMap(a, (item) => item === undefined ? gone(id) : found(item))` where both branches are calls (the shape left after the inner `Effect.fail` / `Effect.succeed` were converted first, so no `pendingInner` is reported)
  When the rule runs with --fix
  Then it reports `autoBody` at 1:11 and the body awaits the source, then awaits the effect the conditional picks (a conditional is effect-like when any branch is a call or an identifier)
  And no `map(a, cb)` is produced for it: a map callback that returns an op leaves a nested op (`Op<Op<..>>`, TS2322)
  And a conditional whose branches are plain values stays a `map`
```
```ts
const t = Effect.flatMap(a, (item) => item === undefined ? gone(id) : found(item));
```
```ts
const t = op<{ errors: ErrorOf<typeof a>; deps: Deps<typeof a> }>()(async function t({ use }) {
  const item = await use(a);
  return await use(item === undefined ? gone(id) : found(item));
});
```

```gherkin
@rule:migrate-combinators @fix:auto @phase3 @MG-01 @D-02 @map:Effect.andThen
Scenario: andThen with an effect value, not a function
  Given `Effect.andThen(a, next)` where `next` is an identifier of an effect
  When the rule runs with --fix
  Then the body awaits both ops in order and returns the second value
```
```ts
const t = Effect.andThen(a, next);
```
```ts
const t = op<{ errors: ErrorOf<typeof a> | ErrorOf<typeof next>; deps: Deps<typeof a> & Deps<typeof next> }>()(async function t({ use }) {
  await use(a);
  return await use(next);
});
```

```gherkin
@rule:migrate-combinators @fix:auto @phase3 @MG-01 @map:Effect.andThen @pr55:src/cli/aws-secrets.ts:50
Scenario: andThen whose second operand is a failure
  Given `Effect.andThen(stripe.remove(id), Effect.fail(new Seed()))`
  When the rule runs with --fix
  Then the body awaits the first op and returns `fail(...)` for the second
```
```ts
const t = Effect.andThen(stripe.remove(id), Effect.fail(new Seed()));
```
```ts
const t = op<{ errors: ErrorOf<ReturnType<typeof stripe.remove>> | Seed }>()(async function t({ use, fail }) {
  await use(stripe.remove(id));
  return fail(new Seed());
});
```

```gherkin
@rule:migrate-combinators @fix:auto @phase3 @MG-01 @map:Effect.filterOrFail @pr55:src/secrets.ts:42
Scenario: filterOrFail with function literals
  Given the source below
  When the rule runs with --fix
  Then the predicate parameter names the awaited value, the predicate body is inlined negated, and the thunk body is the failure
  And the spec unions `ErrorOf<typeof get>` with the new error
```
```ts
const checked = Effect.filterOrFail(get, (s) => !s.startsWith(P), () => new Unseeded());
```
```ts
const checked = op<{ errors: ErrorOf<typeof get> | Unseeded; deps: Deps<typeof get> }>()(async function checked({ use, fail }) {
  const s = await use(get);
  if (!(!s.startsWith(P))) return fail(new Unseeded());
  return s;
});
```

```gherkin
@rule:migrate-combinators @fix:auto @phase3 @MG-01 @map:Effect.filterOrFail
Scenario: filterOrFail with function references
  Given the predicate and the failure builder are identifiers
  When the rule runs with --fix
  Then they are called with the awaited value
```
```ts
const checked = Effect.filterOrFail(get, isValid, reject);
```
```ts
const checked = op<{ errors: ErrorOf<typeof get> | ReturnType<typeof reject>; deps: Deps<typeof get> }>()(async function checked({ use, fail }) {
  const v = await use(get);
  if (!isValid(v)) return fail(reject(v));
  return v;
});
```

```gherkin
@rule:migrate-combinators @fix:auto @phase3 @MG-01 @map:Effect.fail
Scenario: standalone fail becomes a failing op
  Given `Effect.fail(new Gone())` outside a generator and not a callback return
  When the rule runs with --fix
  Then it reports `autoOp` and the output is an op declaring the error
```
```ts
const gone = Effect.fail(new Gone());
```
```ts
const gone = op<{ errors: Gone }>()(async function gone({ fail }) { return fail(new Gone()); });
```

```gherkin
@rule:migrate-combinators @fix:auto @T-1003 @map:Effect.fail
Scenario: fail with a string literal declares the widened primitive
  Given `Effect.fail('nope')` outside a generator
  When the rule runs with --fix
  Then it reports `autoOp` and the spec is `{ errors: string }`, not the literal type and not omitted (an omitted spec types `fail` as never)
```
```ts
const bad = Effect.fail('nope');
```
```ts
const bad = op<{ errors: string }>()(async function bad({ fail }) { return fail('nope'); });
```

```gherkin
@rule:migrate-combinators @fix:auto @T-1003 @map:Effect.fail
Scenario: fail with a number or a negative number literal declares number
  Given `Effect.fail(42)` and `Effect.fail(-1)`
  When the rule runs with --fix
  Then each spec is `{ errors: number }`
```
```ts
const a = Effect.fail(42);
const b = Effect.fail(-1);
```
```ts
const a = op<{ errors: number }>()(async function a({ fail }) { return fail(42); });
const b = op<{ errors: number }>()(async function b({ fail }) { return fail(-1); });
```

```gherkin
@rule:migrate-combinators @fix:auto @T-1003 @map:Effect.fail
Scenario: fail with a template literal or a boolean literal declares string or boolean
  Given `Effect.fail(`bad ${id}`)` and `Effect.fail(true)`
  When the rule runs with --fix
  Then the specs are `{ errors: string }` and `{ errors: boolean }`
```
```ts
const a = Effect.fail(`bad ${id}`);
const b = Effect.fail(true);
```
```ts
const a = op<{ errors: string }>()(async function a({ fail }) { return fail(`bad ${id}`); });
const b = op<{ errors: boolean }>()(async function b({ fail }) { return fail(true); });
```

```gherkin
@rule:migrate-combinators @fix:auto @T-1003 @map:Effect.fail
Scenario: fail with an identifier reads its type through typeof
  Given `Effect.fail(err)` where `err` is a module-level value
  When the rule runs with --fix
  Then the spec is `{ errors: typeof err }`
```
```ts
const bad = Effect.fail(err);
```
```ts
const bad = op<{ errors: typeof err }>()(async function bad({ fail }) { return fail(err); });
```

```gherkin
@rule:migrate-combinators @fix:auto @T-1003 @map:Effect.fail
Scenario: fail with an expression whose type cannot be read syntactically keeps the old output
  Given `Effect.fail(makeError(id))` and `Effect.fail({ code: 1 })` (a call and an object literal)
  When the rule runs with --fix
  Then the output has no spec and no `typeof` over a call (the repair loop widens it later), as before this task
```
```ts
const a = Effect.fail(makeError(id));
const b = Effect.fail({ code: 1 });
```
```ts
const a = op()(async function a({ fail }) { return fail(makeError(id)); });
const b = op()(async function b({ fail }) { return fail({ code: 1 }); });
```

```gherkin
@rule:migrate-combinators @fix:auto @T-1003 @D-YE-04 @map:Effect.fail
Scenario: the class path is unchanged
  Given `Effect.fail(new Gone())`
  When the rule runs with --fix
  Then the spec is still `{ errors: Gone }`
```

```gherkin
@rule:migrate-combinators @fix:auto @phase3 @DV-03 @map:Effect.die @pr55:test/endpoint.test.ts:54
Scenario: die becomes a defect op that keeps the original error
  Given `Effect.die(new Error('EACCES'))`
  When the rule runs with --fix
  Then the output is an op whose body throws the same value (a defect, the original object, as in the endpoint test)
```
```ts
const broken = Effect.die(new Error('EACCES'));
```
```ts
const broken = op()(async function broken() { throw new Error('EACCES'); });
```

```gherkin
@rule:migrate-combinators @fix:auto @phase3 @DV-02 @map:Effect.flip
Scenario: standalone flip uses the generated helper
  Given `Effect.flip(write)` outside a runner
  When the rule runs with --fix
  Then it reports `autoFlip`, becomes `flip(write)` and the import of the generated helper `src/migrated/flip.ts` is added
```
```ts
const failures = Effect.flip(write);
```
```ts
import { flip } from './migrated/flip.ts';
const failures = flip(write);
```

```gherkin
@rule:migrate-combinators @fix:none @phase3 @DV-02 @map:Effect.flip
Scenario: flip directly inside a runner belongs to migrate-run
  Given `Effect.runPromise(Effect.flip(write))`
  When the rule runs
  Then it reports nothing, and migrate-run rewrites the whole expression
```
```ts
Effect.runPromise(Effect.flip(write));
```

## Named ops (SP-15, DL-50, DV-37, T-1030a)

Every op this rule writes is named where it is defined, as a named async function body, because core `op()` has no name argument yet and `name-your-ops` (error in `recommended`) accepts a named body. The name is, in order: the const the op is initialised to, the const that holds the arrow function whose body is the op, the property key the op is the value of; otherwise the fallback site name `<file stem>_L<line>` (SP-15 gives `<file>:<line>`, which is not an identifier). A name that the body already mentions as an identifier gets the suffix `Op`. A body that uses `this` or `arguments` cannot become a function expression without changing meaning, so that op stays an unnamed arrow (the `name-your-ops` rule still reports it).

```gherkin
@rule:migrate-combinators @fix:auto @SP-15 @DL-50 @DV-37 @map:Effect.succeed
Scenario: an op that is a property value is named by its key
  Given `Effect.succeed(1)` as the value of the property `load` in an object literal
  When the rule runs with --fix
  Then the op body is `async function load()`
```
```ts
const api = { load: Effect.succeed(1) };
```
```ts
const api = { load: op()(async function load() { return 1; }) };
```

```gherkin
@rule:migrate-combinators @fix:auto @SP-15 @DL-50 @DV-37 @map:Effect.succeed
Scenario: an op with no binding gets the fallback site name
  Given `Effect.succeed(1)` passed as an argument in `src/sample.ts` on line 2
  When the rule runs with --fix
  Then the op body is `async function sample_L2()`
```
```ts
run(Effect.succeed(1));
```
```ts
run(op()(async function sample_L2() { return 1; }));
```

```gherkin
@rule:migrate-combinators @fix:auto @SP-15 @DL-50 @DV-37 @map:Effect.sync
Scenario: a body that mentions its own binding name gets a suffixed name
  Given `const t = Effect.sync(() => t.read())`
  When the rule runs with --fix
  Then the op body is `async function tOp()`, so the inner `t` still means the outer binding
```
```ts
const t = Effect.sync(() => t.read());
```
```ts
const t = op()(async function tOp() { return t.read(); });
```

```gherkin
@rule:migrate-combinators @fix:auto @SP-15 @DL-50 @DV-37 @map:Effect.sync
Scenario: a body that uses this stays an unnamed arrow
  Given `const t = Effect.sync(() => this.value)`
  When the rule runs with --fix
  Then the op keeps an arrow body, because a function expression would rebind `this`
```
```ts
const t = Effect.sync(() => this.value);
```
```ts
const t = op()(async () => this.value);
```

## Callback-return position, generators, valid

```gherkin
@rule:migrate-combinators @fix:none @map:Effect.succeed @D-YE-05
Scenario: the callback-return position is owned by the parent rule
  Given `Effect.succeed(1)` as the returned value of a `catchTag` handler
  When the rule runs
  Then it reports nothing, and migrate-error-handling rewrites the handler
```
```ts
Effect.catchTag(x, 'A', () => Effect.succeed(1));
```

```gherkin
@rule:migrate-combinators @fix:none @map:Effect.succeed @D-YE-05
Scenario: inside a generator the combinator is left to migrate-gen
  Given `Effect.succeed(x)` used as a `yield*` operand in a generator
  When the rule runs
  Then there is no report from this rule, because the generator rule rewrites the leaf
```
```ts
Effect.gen(function* () { const a = yield* Effect.succeed(1); return a; });
```

```gherkin
@rule:migrate-combinators @fix:none @D-YE-09
Scenario: already migrated
  Given `map(load, f)`
  When the rule runs
  Then it reports 0 diagnostics
```
```ts
map(load, f);
```

```gherkin
@rule:migrate-combinators @fix:none @D-YE-09
Scenario: a local object named Effect
  Given `Effect` is declared locally, not imported from effect
  When the rule runs
  Then there is no report
```
```ts
const Effect = { map: (a: number) => a };
Effect.map(1);
```

```gherkin
@rule:migrate-combinators @fix:none @D-YE-05
Scenario: Idempotent second pass
  Given the output of every auto scenario above
  When the rule runs with --fix a second time
  Then it reports 0 diagnostics and the text does not change
```

```gherkin
@rule:migrate-combinators @fix:auto @D-YE-01
Scenario Outline: Same output in oxlint, ESLint and rslint
  Given the source `Effect.map(load, (r) => r.x)`
  When the rule runs with --fix in <host>
  Then the output is `map(load, (r) => r.x)` byte for byte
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
import { report, reportAt } from '../support/cases.ts';
import { migrateCombinatorsRule } from '../../src/rules/migrate-combinators.ts';

// The scenarios omit imports; the Background lists what is imported from effect. This header is prepended to
// code and output of the cases that need it (reports then sit one line lower). Imports are not edited by the
// rule (D-YE-06), so the header is identical in the output.
const HEADER = "import { Effect } from 'effect';\n";
const withHeader = (code: string): string => `${HEADER}${code}`;
const lines = (...rows: string[]): string => rows.join('\n');

const valid: ValidCase[] = [
  {
    name: '[migrate-combinators] flip directly inside a runner belongs to migrate-run',
    code: withHeader('Effect.runPromise(Effect.flip(write));'),
  },
  {
    name: '[migrate-combinators] the callback-return position is owned by the parent rule',
    code: withHeader("Effect.catchTag(x, 'A', () => Effect.succeed(1));"),
  },
  {
    name: '[migrate-combinators] inside a generator the combinator is left to migrate-gen',
    code: withHeader('Effect.gen(function* () { const a = yield* Effect.succeed(1); return a; });'),
  },
  {
    name: '[migrate-combinators] already migrated',
    code: withHeader('map(load, f);'),
  },
  {
    name: '[migrate-combinators] a local object named Effect',
    code: lines('const Effect = { map: (a: number) => a };', 'Effect.map(1);'),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[migrate-combinators] data-first map',
    code: withHeader('Effect.map(load, (r) => r.x);'),
    errors: [reportAt('autoCombinator', 2, 1)],
    output: withHeader('map(load, (r) => r.x);'),
  },
  {
    name: '[migrate-combinators] data-first tap',
    code: withHeader('Effect.tap(load, (r) => log(r));'),
    errors: [report('autoCombinator')],
    output: withHeader('tap(load, (r) => log(r));'),
  },
  {
    name: '[migrate-combinators] as and asVoid become map with a constant thunk',
    code: withHeader(lines('Effect.as(emit(e), res);', 'Effect.asVoid(write);')),
    errors: [report('autoCombinator'), report('autoCombinator')],
    output: withHeader(lines('map(emit(e), () => res);', 'map(write, () => undefined);')),
  },
  {
    name: '[migrate-combinators] as with an object literal value is parenthesised',
    code: withHeader('Effect.as(x, { ok: true });'),
    errors: [report('autoCombinator')],
    output: withHeader('map(x, () => ({ ok: true }));'),
  },
  {
    name: '[migrate-combinators] provideService uses a lowerCamel key',
    code: withHeader('Effect.provideService(query, LifecycleTable, table);'),
    errors: [report('autoCombinator')],
    output: withHeader('provide(query, { lifecycleTable: table });'),
  },
  {
    name: '[migrate-combinators] succeed and sync as standalone ops',
    code: withHeader(
      lines('const z = Effect.succeed(0);', 'const t = Effect.sync(() => Date.now());'),
    ),
    errors: [report('autoOp'), report('autoOp')],
    output: withHeader(
      lines(
        'const z = op()(async function z() { return 0; });',
        'const t = op()(async function t() { return Date.now(); });',
      ),
    ),
  },
  {
    name: '[migrate-combinators] Effect.sync around console.log stays a plain top-level log call',
    code: withHeader('const emit = (line: string) => Effect.sync(() => console.log(line));'),
    errors: [report('autoOp')],
    output: withHeader(
      'const emit = (line: string) => op()(async function emit() { return console.log(line); });',
    ),
  },
  {
    name: '[migrate-combinators] ignore and orDie',
    code: withHeader(lines('Effect.ignore(rm);', 'Effect.orDie(x);')),
    errors: [report('autoCombinator'), report('autoCombinator')],
    output: withHeader(lines('orElse(rm, () => undefined);', 'orElse(x, (e) => { throw e; });')),
  },
  {
    name: '[migrate-combinators] andThen with a function that returns a plain value',
    code: withHeader('Effect.andThen(a, (x) => x + 1);'),
    errors: [report('autoCombinator')],
    output: withHeader('map(a, (x) => x + 1);'),
  },
  {
    name: '[migrate-combinators] andThen and flatMap with a function that returns an effect',
    code: withHeader(
      lines(
        'const t1 = Effect.andThen(a, (x) => b(x));',
        'const t2 = Effect.flatMap(a, (x) => b(x));',
      ),
    ),
    errors: [report('autoBody'), report('autoBody')],
    output: withHeader(
      lines(
        'const t1 = op<{ errors: ErrorOf<typeof a> | ErrorOf<ReturnType<typeof b>>; deps: Deps<typeof a> & Deps<ReturnType<typeof b>> }>()(async function t1({ use }) {',
        '  const x = await use(a);',
        '  return await use(b(x));',
        '});',
        'const t2 = op<{ errors: ErrorOf<typeof a> | ErrorOf<ReturnType<typeof b>>; deps: Deps<typeof a> & Deps<ReturnType<typeof b>> }>()(async function t2({ use }) {',
        '  const x = await use(a);',
        '  return await use(b(x));',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-combinators] [T-885] flatMap whose function picks between two effects becomes an op body, not a map returning ops',
    code: withHeader(
      'const t = Effect.flatMap(a, (item) => item === undefined ? gone(id) : found(item));',
    ),
    errors: [report('autoBody')],
    output: withHeader(
      lines(
        'const t = op<{ errors: ErrorOf<typeof a>; deps: Deps<typeof a> }>()(async function t({ use }) {',
        '  const item = await use(a);',
        '  return await use(item === undefined ? gone(id) : found(item));',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-combinators] [T-885] flatMap whose function picks between two plain values stays a map',
    code: withHeader('const t = Effect.flatMap(a, (item) => item === undefined ? 0 : item.n);'),
    errors: [report('autoCombinator')],
    output: withHeader('const t = map(a, (item) => item === undefined ? 0 : item.n);'),
  },
  {
    name: '[migrate-combinators] andThen with an effect value, not a function',
    code: withHeader('const t = Effect.andThen(a, next);'),
    errors: [report('autoBody')],
    output: withHeader(
      lines(
        'const t = op<{ errors: ErrorOf<typeof a> | ErrorOf<typeof next>; deps: Deps<typeof a> & Deps<typeof next> }>()(async function t({ use }) {',
        '  await use(a);',
        '  return await use(next);',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-combinators] andThen whose second operand is a failure',
    code: withHeader('const t = Effect.andThen(stripe.remove(id), Effect.fail(new Seed()));'),
    errors: [report('autoBody')],
    output: withHeader(
      lines(
        'const t = op<{ errors: ErrorOf<ReturnType<typeof stripe.remove>> | Seed }>()(async function t({ use, fail }) {',
        '  await use(stripe.remove(id));',
        '  return fail(new Seed());',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-combinators] filterOrFail with function literals',
    code: withHeader(
      'const checked = Effect.filterOrFail(get, (s) => !s.startsWith(P), () => new Unseeded());',
    ),
    errors: [report('autoBody')],
    output: withHeader(
      lines(
        'const checked = op<{ errors: ErrorOf<typeof get> | Unseeded; deps: Deps<typeof get> }>()(async function checked({ use, fail }) {',
        '  const s = await use(get);',
        '  if (!(!s.startsWith(P))) return fail(new Unseeded());',
        '  return s;',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-combinators] filterOrFail with function references',
    code: withHeader('const checked = Effect.filterOrFail(get, isValid, reject);'),
    errors: [report('autoBody')],
    output: withHeader(
      lines(
        'const checked = op<{ errors: ErrorOf<typeof get> | ReturnType<typeof reject>; deps: Deps<typeof get> }>()(async function checked({ use, fail }) {',
        '  const v = await use(get);',
        '  if (!isValid(v)) return fail(reject(v));',
        '  return v;',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-combinators] standalone fail becomes a failing op',
    code: withHeader('const gone = Effect.fail(new Gone());'),
    errors: [report('autoOp')],
    output: withHeader(
      'const gone = op<{ errors: Gone }>()(async function gone({ fail }) { return fail(new Gone()); });',
    ),
  },
  {
    name: '[migrate-combinators] T-1003 fail with a string literal declares string',
    code: withHeader(lines("const bad = Effect.fail('nope');")),
    errors: [report('autoOp')],
    output: withHeader(
      lines(
        "const bad = op<{ errors: string }>()(async function bad({ fail }) { return fail('nope'); });",
      ),
    ),
  },
  {
    name: '[migrate-combinators] T-1003 fail with number literals declares number',
    code: withHeader(lines('const a = Effect.fail(42);', 'const b = Effect.fail(-1);')),
    errors: [report('autoOp'), report('autoOp')],
    output: withHeader(
      lines(
        'const a = op<{ errors: number }>()(async function a({ fail }) { return fail(42); });',
        'const b = op<{ errors: number }>()(async function b({ fail }) { return fail(-1); });',
      ),
    ),
  },
  {
    name: '[migrate-combinators] T-1003 fail with template and boolean literals',
    code: withHeader(lines('const a = Effect.fail(`bad ${id}`);', 'const b = Effect.fail(true);')),
    errors: [report('autoOp'), report('autoOp')],
    output: withHeader(
      lines(
        'const a = op<{ errors: string }>()(async function a({ fail }) { return fail(`bad ${id}`); });',
        'const b = op<{ errors: boolean }>()(async function b({ fail }) { return fail(true); });',
      ),
    ),
  },
  {
    name: '[migrate-combinators] T-1003 fail with an identifier reads typeof',
    code: withHeader(lines('const bad = Effect.fail(err);')),
    errors: [report('autoOp')],
    output: withHeader(
      lines(
        'const bad = op<{ errors: typeof err }>()(async function bad({ fail }) { return fail(err); });',
      ),
    ),
  },
  {
    name: '[migrate-combinators] T-1003 fail with a call or object keeps no spec and no typeof over a call',
    code: withHeader(
      lines('const a = Effect.fail(makeError(id));', 'const b = Effect.fail({ code: 1 });'),
    ),
    errors: [report('autoOp'), report('autoOp')],
    output: withHeader(
      lines(
        'const a = op()(async function a({ fail }) { return fail(makeError(id)); });',
        'const b = op()(async function b({ fail }) { return fail({ code: 1 }); });',
      ),
    ),
  },
  {
    name: '[migrate-combinators] die becomes a defect op that keeps the original error',
    code: withHeader("const broken = Effect.die(new Error('EACCES'));"),
    errors: [report('autoOp')],
    output: withHeader(
      "const broken = op()(async function broken() { throw new Error('EACCES'); });",
    ),
  },
  {
    name: '[migrate-combinators] an op that is a property value is named by its key',
    code: withHeader('const api = { load: Effect.succeed(1) };'),
    errors: [report('autoOp')],
    output: withHeader('const api = { load: op()(async function load() { return 1; }) };'),
  },
  {
    name: '[migrate-combinators] an op with no binding gets the fallback site name',
    filename: 'src/sample.ts',
    code: withHeader('run(Effect.succeed(1));'),
    errors: [report('autoOp')],
    output: withHeader('run(op()(async function sample_L2() { return 1; }));'),
  },
  {
    name: '[migrate-combinators] a body that mentions its own binding name gets a suffixed name',
    code: withHeader('const t = Effect.sync(() => t.read());'),
    errors: [report('autoOp')],
    output: withHeader('const t = op()(async function tOp() { return t.read(); });'),
  },
  {
    name: '[migrate-combinators] a body that uses this stays an unnamed arrow',
    code: withHeader('const t = Effect.sync(() => this.value);'),
    errors: [report('autoOp')],
    output: withHeader('const t = op()(async () => this.value);'),
  },
  {
    name: '[migrate-combinators] standalone flip uses the generated helper',
    code: withHeader('const failures = Effect.flip(write);'),
    errors: [report('autoFlip')],
    output: withHeader(
      lines("import { flip } from './migrated/flip.ts';", 'const failures = flip(write);'),
    ),
  },
];

runRuleCases(
  'migrate-combinators',
  migrateCombinatorsRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
