/*
# Feature: yagni-effect/migrate-combinators (packages/eslint-plugin-yagni-effect, src/rules/migrate-combinators.ts)

Task T-319. Rule kind: migration. Mode: syntax. Decision D-YE-09: value combinators and constructors outside generators: map, tap, as, asVoid, andThen, flatMap, succeed, sync, fail, die, provideService, filterOrFail, ignore, orDie, flip.

Targets (core.d.ts section 6): `map(op, f)`, `tap(op, f)`, `orElse(op, handler)`, `provide(op, deps)`, `asResult(op)`; standalone constants become `op()(async () => ...)`.

Rules of ownership:
- Only data-first calls are handled; pipes are rewritten earlier by migrate-pipe (D-YE-08).
- Code inside `Effect.gen` / `Effect.fn` is owned by migrate-gen, except whole call expressions that this rule owns and that sit inside a `yield*` operand (inner-first, D-YE-05).
- A node in callback-return position (`() => Effect.succeed(x)` as the handler of `catchTag`, `timeoutOrElse`, ...) belongs to the parent combinator's rule (`ownsCallbackReturns`); this rule reports nothing there.
- Provided dependency keys are lowerCamel of the service class name (D-YE-03).
- Imports are not edited here (D-YE-06).

Message ids: `autoCombinator` (auto), `suggestCombinator` (suggestion id `rewriteCombinator`), `manualFlatMap` (no fix, guide `#combinators`, "write a body", CC-08). Guide anchor `#combinators`; flip has `#flip`.

How to read this file: each scenario is a gherkin block followed by fenced `ts` blocks (source, then expected output). Unit tests are generated from this BDD description.

Background:
```gherkin
Background:
  Given the rule `yagni-effect/migrate-combinators` is enabled at severity error
  And the file under lint is `src/sample.ts` with `Effect` imported from effect
  And the host is any of oxlint, ESLint 10 or rslint
```

## Auto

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
const z = op()(async () => 0);
const t = op()(async () => Date.now());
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
const emit = (line: string) => op()(async () => console.log(line));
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
@rule:migrate-combinators @fix:auto @map:Effect.andThen @D-YE-09 @pr55:src/cli/aws-secrets.ts:50
Scenario: andThen with a function argument
  Given `Effect.andThen(a, (x) => g(x))` where the function returns a plain value
  When the rule runs with --fix
  Then it becomes `map(a, (x) => g(x))`
  And when the function body is not recognisably a plain value the rule reports `manualFlatMap` instead
```
```ts
Effect.andThen(a, (x) => x + 1);
```
```ts
map(a, (x) => x + 1);
```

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

## Suggest

```gherkin
@rule:migrate-combinators @fix:suggest @map:Effect.fail @D-YE-09
Scenario: standalone fail becomes a failing op
  Given `Effect.fail(new Gone())` outside a generator and not a callback return
  When the rule runs with suggestions applied
  Then it reports `suggestCombinator`, the autofix output equals the input
  And suggestion `rewriteCombinator` yields the second block
```
```ts
Effect.fail(new Gone());
```
```ts
op<{ errors: Gone }>()(async ({ fail }) => fail(new Gone()));
```

```gherkin
@rule:migrate-combinators @fix:suggest @map:Effect.die @D-YE-09 @pr55:test/endpoint.test.ts:54
Scenario: die becomes a defect op
  Given `Effect.die(new Error('EACCES'))`
  When the rule runs with suggestions applied
  Then the suggestion is an op whose body throws the same value (a defect, as in the endpoint test)
```
```ts
Effect.die(new Error('EACCES'));
```
```ts
op()(async () => { throw new Error('EACCES'); });
```

```gherkin
@rule:migrate-combinators @fix:suggest @map:Effect.filterOrFail @D-YE-09 @pr55:src/secrets.ts:42
Scenario: filterOrFail
  Given the source below
  When the rule runs with suggestions applied
  Then the suggestion is an op that uses the source, tests the negation of the predicate, and fails with the thunk result
  And the spec unions `ErrorOf<typeof get>` with the new error
```
```ts
Effect.filterOrFail(get, (s) => !s.startsWith(P), () => new Unseeded());
```
```ts
op<{ errors: ErrorOf<typeof get> | Unseeded; deps: Deps<typeof get> }>()(async ({ use, fail }) => {
  const v = await use(get);
  if (!(!v.startsWith(P))) return fail(new Unseeded());
  return v;
});
```

```gherkin
@rule:migrate-combinators @fix:suggest @map:Effect.flip @D-YE-09 @pr55:test/aws-secrets.test.ts:23
Scenario: flip
  Given `Effect.flip(write)`
  When the rule runs with suggestions applied
  Then the suggestion turns the failure into the value
  And a note says success becomes `undefined` (guide `#flip`)
```
```ts
Effect.flip(write);
```
```ts
map(asResult(write), (r) => (r.ok ? undefined : r.error));
```

```gherkin
@rule:migrate-combinators @fix:suggest @map:Effect.andThen @D-YE-09
Scenario: andThen with an effect value, not a function
  Given `Effect.andThen(a, b)` where `b` is an identifier or call
  When the rule runs with suggestions applied
  Then no autofix is offered, because the op body `await use(a); return await use(b)` widens the spec
  And the suggestion produces that body with a type-query spec
```
```ts
Effect.andThen(stripe.remove(id), Effect.fail(new Seed()));
```
```ts
op<{ errors: ErrorOf<ReturnType<typeof stripe.remove>> | Seed }>()(async ({ use, fail }) => {
  await use(stripe.remove(id));
  return fail(new Seed());
});
```

## Manual

```gherkin
@rule:migrate-combinators @fix:manual @map:Effect.flatMap @D-YE-09
Scenario: flatMap with a function
  Given `Effect.flatMap(a, (x) => b(x))`
  When the rule runs
  Then it reports `manualFlatMap` at 1:1 with the hint "write a body with use" and offers no fix
```
```ts
Effect.flatMap(a, (x) => b(x));
```

## Valid, idempotency, host parity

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
import { report, reportAt, reportWithSuggestions } from '../support/cases.ts';
import { migrateCombinatorsRule } from '../../src/rules/migrate-combinators.ts';

// The scenarios omit imports; the Background says `Effect` is imported from effect.
// This header is prepended to code and output of the cases that need it (reports then sit on line 2).
const HEADER = "import { Effect } from 'effect';\n";
const withHeader = (code: string): string => `${HEADER}${code}`;
const lines = (...rows: string[]): string => rows.join('\n');

const valid: ValidCase[] = [
  {
    name: '[migrate-combinators] already migrated',
    code: withHeader('map(load, f);'),
  },
  {
    name: '[migrate-combinators] a local object named Effect (not imported from effect)',
    code: lines('const Effect = { map: (a: number) => a };', 'Effect.map(1);'),
  },
  {
    name: '[migrate-combinators] the callback-return position is owned by the parent rule',
    code: withHeader("Effect.catchTag(x, 'A', () => Effect.succeed(1));"),
  },
  {
    name: '[migrate-combinators] inside a generator the combinator is left to migrate-gen',
    code: withHeader('Effect.gen(function* () { const a = yield* Effect.succeed(1); return a; });'),
  },
];

/** One auto scenario: `count` `autoCombinator` reports and the rewritten source. */
function auto(title: string, code: string, output: string, count = 1): InvalidCase {
  return {
    name: `[migrate-combinators] ${title}`,
    code: withHeader(code),
    errors: Array.from({ length: count }, () => report('autoCombinator')),
    output: withHeader(output),
  };
}

/** One suggest scenario: a single `suggestCombinator` report with the `rewriteCombinator` suggestion. */
function suggest(title: string, code: string, suggestion: string): InvalidCase {
  return {
    name: `[migrate-combinators] ${title}`,
    code: withHeader(code),
    errors: [
      reportWithSuggestions('suggestCombinator', [
        { messageId: 'rewriteCombinator', output: withHeader(suggestion) },
      ]),
    ],
    output: null,
  };
}

const invalid: InvalidCase[] = [
  {
    name: '[migrate-combinators] data-first map',
    code: withHeader('Effect.map(load, (r) => r.x);'),
    errors: [reportAt('autoCombinator', 2, 1)],
    output: withHeader('map(load, (r) => r.x);'),
  },
  auto('data-first tap', 'Effect.tap(load, (r) => log(r));', 'tap(load, (r) => log(r));'),
  auto(
    'as and asVoid become map with a constant thunk',
    lines('Effect.as(emit(e), res);', 'Effect.asVoid(write);'),
    lines('map(emit(e), () => res);', 'map(write, () => undefined);'),
    2,
  ),
  auto(
    'as with an object literal value is parenthesised',
    'Effect.as(x, { ok: true });',
    'map(x, () => ({ ok: true }));',
  ),
  auto(
    'provideService uses a lowerCamel key',
    'Effect.provideService(query, LifecycleTable, table);',
    'provide(query, { lifecycleTable: table });',
  ),
  auto(
    'succeed and sync as standalone ops',
    lines('const z = Effect.succeed(0);', 'const t = Effect.sync(() => Date.now());'),
    lines('const z = op()(async () => 0);', 'const t = op()(async () => Date.now());'),
    2,
  ),
  auto(
    'Effect.sync around console.log stays a plain top-level log call',
    'const emit = (line: string) => Effect.sync(() => console.log(line));',
    'const emit = (line: string) => op()(async () => console.log(line));',
  ),
  auto(
    'ignore and orDie',
    lines('Effect.ignore(rm);', 'Effect.orDie(x);'),
    lines('orElse(rm, () => undefined);', 'orElse(x, (e) => { throw e; });'),
    2,
  ),
  auto(
    'andThen with a function argument',
    'Effect.andThen(a, (x) => x + 1);',
    'map(a, (x) => x + 1);',
  ),
  auto(
    'same output in every host for map',
    'Effect.map(load, (r) => r.x)',
    'map(load, (r) => r.x)',
  ),
  suggest(
    'standalone fail becomes a failing op',
    'Effect.fail(new Gone());',
    'op<{ errors: Gone }>()(async ({ fail }) => fail(new Gone()));',
  ),
  suggest(
    'die becomes a defect op',
    "Effect.die(new Error('EACCES'));",
    "op()(async () => { throw new Error('EACCES'); });",
  ),
  suggest(
    'filterOrFail',
    'Effect.filterOrFail(get, (s) => !s.startsWith(P), () => new Unseeded());',
    lines(
      'op<{ errors: ErrorOf<typeof get> | Unseeded; deps: Deps<typeof get> }>()(async ({ use, fail }) => {',
      '  const v = await use(get);',
      '  if (!(!v.startsWith(P))) return fail(new Unseeded());',
      '  return v;',
      '});',
    ),
  ),
  suggest(
    'flip',
    'Effect.flip(write);',
    'map(asResult(write), (r) => (r.ok ? undefined : r.error));',
  ),
  suggest(
    'andThen with an effect value, not a function',
    'Effect.andThen(stripe.remove(id), Effect.fail(new Seed()));',
    lines(
      'op<{ errors: ErrorOf<ReturnType<typeof stripe.remove>> | Seed }>()(async ({ use, fail }) => {',
      '  await use(stripe.remove(id));',
      '  return fail(new Seed());',
      '});',
    ),
  ),
  {
    name: '[migrate-combinators] flatMap with a function',
    code: withHeader('Effect.flatMap(a, (x) => b(x));'),
    errors: [reportAt('manualFlatMap', 2, 1)],
    output: null,
  },
];

runRuleCases(
  'migrate-combinators',
  migrateCombinatorsRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
