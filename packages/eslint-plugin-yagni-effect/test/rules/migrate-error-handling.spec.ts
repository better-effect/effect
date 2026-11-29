/*
# Feature: yagni-effect/migrate-error-handling (packages/eslint-plugin-yagni-effect, src/rules/migrate-error-handling.ts)

Task T-322. Rule kind: migration. Mode: syntax. Fix: auto for the direct equivalents, suggestion for `catchCause` / `exit` shaped code, manual for variadic and exotic forms.

Mapping (core.d.ts section 6):
- `Effect.catchTag(x, 'A', h)` and `Effect.catchTags(x, { A: h })` become `recover(x, { A: h })`.
- `Effect.catch` / `Effect.catchAll` / `Effect.orElseSucceed` become `orElse(x, h)`. Effect v4 spells the catch-all `catch`, v3 `catchAll`; both are matched (VERIFY V-06 is settled by T-301 against the installed d.ts).
- `Effect.mapError` becomes `mapError`. `Effect.result` / `Effect.either` become `asResult`.
- `Effect.catchCause` with the interrupt-passthrough plus squash shape becomes a `settle` body (suggestion).

Handler rewriting is owned here (`ownsCallbackReturns`, D-YE-05): a handler body that returns `Effect.succeed(v)` becomes the plain value `v` (`recover` accepts plain values and ops). A handler returning `Effect.fail(e)` needs an op, so only a suggestion is offered. Handlers that return other effect calls stay as written (they are `Op`s after their own rules ran). Handler keys keep their quoting. Handlers given as a variable keep the variable.

Behaviour to remember (guide `#recover`): `recover` with handlers for every tag leaves an error type of `never`, as the router's exhaustive `catchTags` did. A tag named in handlers but absent from the error union is a type error at the call (core.d.ts `UnknownTags`), found by the typecheck step of the loop, not here.

Message ids: `autoRecover`, `autoOrElse`, `autoMapError`, `autoAsResult` (all auto), `suggestRecoverFail` (suggestion id `opHandler`), `suggestCatchCause` (suggestion id `settleBody`, guide `#compensation-settle`), `suggestExit` (suggestion id `settleBody`), `manualErrorHandling` (no fix). Guide anchor `#error-handling`.

Imports are not edited here (D-YE-06). How to read this file: each scenario is a gherkin block followed by fenced `ts` blocks (source, then expected output). Unit tests are generated from this BDD description.

Background:
```gherkin
Background:
  Given the rule `yagni-effect/migrate-error-handling` is enabled at severity error
  And the file under lint is `src/sample.ts` with `Effect`, `Cause`, `Exit` imported from effect
  And the host is any of oxlint, ESLint 10 or rslint
```

## Auto

```gherkin
@rule:migrate-error-handling @fix:auto @map:Effect.catchTags @D-YE-05 @pr55:src/handler.ts:103
Scenario: catchTags with handlers that return effects
  Given the source below, modelled on the router's exhaustive handler map
  When the rule runs with --fix
  Then it reports `autoRecover` at 1:1 and only the callee name changes
```
```ts
Effect.catchTags(fanOut(e), { Missing: () => reply(400), Rejected: ({ reason }) => reply(401, reason) });
```
```ts
recover(fanOut(e), { Missing: () => reply(400), Rejected: ({ reason }) => reply(401, reason) });
```

```gherkin
@rule:migrate-error-handling @fix:auto @map:Effect.catchTag @D-YE-05 @pr55:src/delivery.ts:154
Scenario: catchTag with a succeed handler becomes recover with a plain value
  Given the source below
  When the rule runs with --fix
  Then the tag string becomes an object key and the `Effect.succeed` wrapper in the handler is removed
```
```ts
Effect.catchTag(attempt, 'Retryable', (e) => Effect.succeed(e.outcome));
```
```ts
recover(attempt, { Retryable: (e) => e.outcome });
```

```gherkin
@rule:migrate-error-handling @fix:auto @map:Effect.catchTags @D-YE-05
Scenario: succeed in handlers of catchTags is unwrapped per handler
  Given two handlers, one returning `Effect.succeed(...)` and one returning a call
  When the rule runs with --fix
  Then only the succeed handler is unwrapped
```
```ts
Effect.catchTags(x, { A: () => Effect.succeed(1), B: (e) => handle(e) });
```
```ts
recover(x, { A: () => 1, B: (e) => handle(e) });
```

```gherkin
@rule:migrate-error-handling @fix:auto @map:Effect.mapError @D-YE-05 @pr55:src/secrets.ts:30
Scenario: mapError
  Given the source below
  When the rule runs with --fix
  Then only the callee name changes
```
```ts
Effect.mapError(get, (e) => new Unavailable({ errorName: e.errorName }));
```
```ts
mapError(get, (e) => new Unavailable({ errorName: e.errorName }));
```

```gherkin
@rule:migrate-error-handling @fix:auto @map:Effect.orElseSucceed @D-YE-05
Scenario: orElseSucceed
  Given the source below
  When the rule runs with --fix
  Then it becomes `orElse` with the same thunk
```
```ts
Effect.orElseSucceed(x, () => 0);
```
```ts
orElse(x, () => 0);
```

```gherkin
@rule:migrate-error-handling @fix:auto @map:Effect.catchAll @D-YE-05
Scenario: catch and catchAll are both recognised as the catch-all
  Given one call of each spelling
  When the rule runs with --fix
  Then both become `orElse` with the handler unchanged
```
```ts
Effect.catch(a, (e) => fallback(e));
Effect.catchAll(b, (e) => fallback(e));
```
```ts
orElse(a, (e) => fallback(e));
orElse(b, (e) => fallback(e));
```

```gherkin
@rule:migrate-error-handling @fix:auto @map:Effect.result @D-YE-05
Scenario: result and either become asResult
  Given one call of each
  When the rule runs with --fix
  Then both become `asResult` (note for the guide: the result shape is `{ ok, value | error }`, not a tagged union)
```
```ts
Effect.result(x);
Effect.either(y);
```
```ts
asResult(x);
asResult(y);
```

```gherkin
@rule:migrate-error-handling @fix:auto @map:Effect.catchTags @D-YE-05
Scenario: handlers given as a variable
  Given the handler map is a variable
  When the rule runs with --fix
  Then the variable is passed through unchanged
```
```ts
Effect.catchTags(x, handlers);
```
```ts
recover(x, handlers);
```

```gherkin
@rule:migrate-error-handling @fix:auto @map:Effect.catchTags @D-YE-05
Scenario: handler key quoting is preserved
  Given a handler key that needs quotes
  When the rule runs with --fix
  Then the key text is copied as written
```
```ts
Effect.catchTags(x, { 'A-B': h });
```
```ts
recover(x, { 'A-B': h });
```

```gherkin
@rule:migrate-error-handling @fix:auto @map:Effect.catchTag @D-YE-05
Scenario: a computed tag expression becomes a computed key
  Given the tag is a constant identifier
  When the rule runs with --fix
  Then the object key is computed
```
```ts
Effect.catchTag(x, TAG, h);
```
```ts
recover(x, { [TAG]: h });
```

```gherkin
@rule:migrate-error-handling @fix:auto @map:Effect.mapError @D-YE-05
Scenario: an aliased and a namespace-imported Effect are recognised
  Given `import * as Fx from 'effect/Effect'`
  When the rule runs with --fix
  Then `Fx.mapError(x, f)` becomes `mapError(x, f)`
```
```ts
import * as Fx from 'effect/Effect';
Fx.mapError(x, f);
```
```ts
import * as Fx from 'effect/Effect';
mapError(x, f);
```

## Suggest

```gherkin
@rule:migrate-error-handling @fix:suggest @map:Effect.catchTag @D-YE-05
Scenario: a handler that returns Effect.fail
  Given `Effect.catchTag(x, 'A', () => Effect.fail(new B()))`
  When the rule runs with suggestions applied
  Then it reports `suggestRecoverFail`, the autofix output equals the input
  And suggestion `opHandler` wraps the failure in a failing op
```
```ts
Effect.catchTag(x, 'A', () => Effect.fail(new B()));
```
```ts
recover(x, { A: () => op<{ errors: B }>()(async ({ fail }) => fail(new B())) });
```

```gherkin
@rule:migrate-error-handling @fix:suggest @map:Effect.catchCause @D-YE-05 @pr55:src/cli/endpoint.ts:187
Scenario: catchCause compensation with interrupt passthrough and squash
  Given the rollback shape: pass an interrupt-only cause through, otherwise squash, undo and fail with a new error
  When the rule runs with suggestions applied
  Then it reports `suggestCatchCause` with link `#compensation-settle`, the autofix output equals the input
  And suggestion `settleBody` is an op body that settles the write and branches on `kind`
```
```ts
Effect.catchCause(write, (cause) => {
  if (Cause.hasInterruptsOnly(cause)) return Effect.failCause(cause);
  const error = Cause.squash(cause);
  return undo(id).pipe(Effect.andThen(Effect.fail(new SeedFailed({ cause: error }))));
});
```
```ts
op<{ errors: SeedFailed | ErrorOf<ReturnType<typeof undo>>; deps: Deps<typeof write> & Deps<ReturnType<typeof undo>> }>()(async ({ use, fail }) => {
  const o = await use(settle(write));
  if (o.kind === 'ok') return o.value;
  if (o.kind === 'aborted') throw o.reason;
  const error = o.kind === 'failure' ? o.error : o.defect;
  await use(undo(id));
  return fail(new SeedFailed({ cause: error }));
});
```

```gherkin
@rule:migrate-error-handling @fix:suggest @map:Effect.exit @D-YE-05
Scenario: exit without further recognised use
  Given `Effect.exit(x)` whose result is passed to unknown code
  When the rule runs with suggestions applied
  Then it reports `suggestExit` and the suggestion is `settle(x)`; the guide explains that `Exit` accessors become `kind` checks
```
```ts
const exit = Effect.exit(x);
```
```ts
const exit = settle(x);
```

## Manual

```gherkin
@rule:migrate-error-handling @fix:manual @map:Effect.catchTag @D-YE-05
Scenario: variadic catchTag tags
  Given `Effect.catchTag(x, 'A', 'B', h)`
  When the rule runs
  Then it reports `manualErrorHandling` at 1:1 and offers no fix
```
```ts
Effect.catchTag(x, 'A', 'B', h);
```

```gherkin
@rule:migrate-error-handling @fix:manual @map:Effect.catchIf @D-YE-05
Scenario: catchIf, sandbox and catchAllCause
  Given one call of each
  When the rule runs
  Then each reports `manualErrorHandling` and offers no fix
```
```ts
Effect.catchIf(x, isTimeout, h);
Effect.sandbox(y);
Effect.catchAllCause(z, h);
```

## Valid, idempotency, host parity

```gherkin
@rule:migrate-error-handling @fix:none @D-YE-05
Scenario: already migrated
  Given `recover(x, { A: () => 1 })`
  When the rule runs
  Then it reports 0 diagnostics
```
```ts
recover(x, { A: () => 1 });
```

```gherkin
@rule:migrate-error-handling @fix:auto @D-YE-05
Scenario: inside a generator, only whole calls in a yield operand are rewritten
  Given `yield* Effect.catchTags(...)` inside `Effect.gen`
  When the rule runs with --fix
  Then the `catchTags` call is rewritten to `recover` (inner-first) and the `yield*` is left to migrate-gen
```
```ts
Effect.gen(function* () { return yield* Effect.catchTags(x, { A: h }); });
```
```ts
Effect.gen(function* () { return yield* recover(x, { A: h }); });
```

```gherkin
@rule:migrate-error-handling @fix:none @D-YE-05
Scenario: Idempotent second pass
  Given the output of every auto scenario above
  When the rule runs with --fix a second time
  Then it reports 0 diagnostics and the text does not change
```

```gherkin
@rule:migrate-error-handling @fix:auto @D-YE-01
Scenario Outline: Same output in oxlint, ESLint and rslint
  Given the source `Effect.catchTag(x, 'A', (e) => Effect.succeed(e.v))`
  When the rule runs with --fix in <host>
  Then the output is `recover(x, { A: (e) => e.v })` byte for byte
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
import { migrateErrorHandlingRule } from '../../src/rules/migrate-error-handling.ts';

// The scenarios omit imports; the Background says `Effect`, `Cause`, `Exit` are imported from effect.
// This header is prepended to code and output of every case (so reports sit on line 2).
const HEADER = "import { Cause, Effect, Exit } from 'effect';\n";
const withHeader = (code: string): string => `${HEADER}${code}`;
const lines = (...rows: string[]): string => rows.join('\n');

const valid: ValidCase[] = [
  {
    name: '[migrate-error-handling] already migrated',
    code: withHeader('recover(x, { A: () => 1 });'),
  },
];

/** One auto scenario: `count` reports of `messageId` and the rewritten source. */
function auto(
  title: string,
  messageId: string,
  code: string,
  output: string,
  count = 1,
): InvalidCase {
  return {
    name: `[migrate-error-handling] ${title}`,
    code: withHeader(code),
    errors: Array.from({ length: count }, () => report(messageId)),
    output: withHeader(output),
  };
}

/** One suggest scenario: a single report of `messageId` with one `messageId`-specific suggestion. */
function suggest(
  title: string,
  messageId: string,
  suggestionId: string,
  code: string,
  suggestion: string,
): InvalidCase {
  return {
    name: `[migrate-error-handling] ${title}`,
    code: withHeader(code),
    errors: [
      reportWithSuggestions(messageId, [
        { messageId: suggestionId, output: withHeader(suggestion) },
      ]),
    ],
    output: null,
  };
}

const invalid: InvalidCase[] = [
  {
    name: '[migrate-error-handling] catchTags with handlers that return effects',
    code: withHeader(
      'Effect.catchTags(fanOut(e), { Missing: () => reply(400), Rejected: ({ reason }) => reply(401, reason) });',
    ),
    errors: [reportAt('autoRecover', 2, 1)],
    output: withHeader(
      'recover(fanOut(e), { Missing: () => reply(400), Rejected: ({ reason }) => reply(401, reason) });',
    ),
  },
  auto(
    'catchTag with a succeed handler becomes recover with a plain value',
    'autoRecover',
    "Effect.catchTag(attempt, 'Retryable', (e) => Effect.succeed(e.outcome));",
    'recover(attempt, { Retryable: (e) => e.outcome });',
  ),
  auto(
    'succeed in handlers of catchTags is unwrapped per handler',
    'autoRecover',
    'Effect.catchTags(x, { A: () => Effect.succeed(1), B: (e) => handle(e) });',
    'recover(x, { A: () => 1, B: (e) => handle(e) });',
  ),
  auto(
    'mapError',
    'autoMapError',
    'Effect.mapError(get, (e) => new Unavailable({ errorName: e.errorName }));',
    'mapError(get, (e) => new Unavailable({ errorName: e.errorName }));',
  ),
  auto('orElseSucceed', 'autoOrElse', 'Effect.orElseSucceed(x, () => 0);', 'orElse(x, () => 0);'),
  auto(
    'catch and catchAll are both recognised as the catch-all',
    'autoOrElse',
    lines('Effect.catch(a, (e) => fallback(e));', 'Effect.catchAll(b, (e) => fallback(e));'),
    lines('orElse(a, (e) => fallback(e));', 'orElse(b, (e) => fallback(e));'),
    2,
  ),
  auto(
    'result and either become asResult',
    'autoAsResult',
    lines('Effect.result(x);', 'Effect.either(y);'),
    lines('asResult(x);', 'asResult(y);'),
    2,
  ),
  auto(
    'handlers given as a variable',
    'autoRecover',
    'Effect.catchTags(x, handlers);',
    'recover(x, handlers);',
  ),
  auto(
    'handler key quoting is preserved',
    'autoRecover',
    "Effect.catchTags(x, { 'A-B': h });",
    "recover(x, { 'A-B': h });",
  ),
  auto(
    'a computed tag expression becomes a computed key',
    'autoRecover',
    'Effect.catchTag(x, TAG, h);',
    'recover(x, { [TAG]: h });',
  ),
  auto(
    'an aliased and a namespace-imported Effect are recognised',
    'autoMapError',
    lines("import * as Fx from 'effect/Effect';", 'Fx.mapError(x, f);'),
    lines("import * as Fx from 'effect/Effect';", 'mapError(x, f);'),
  ),
  auto(
    'inside a generator, only whole calls in a yield operand are rewritten',
    'autoRecover',
    'Effect.gen(function* () { return yield* Effect.catchTags(x, { A: h }); });',
    'Effect.gen(function* () { return yield* recover(x, { A: h }); });',
  ),
  auto(
    'same output in every host for catchTag with succeed',
    'autoRecover',
    "Effect.catchTag(x, 'A', (e) => Effect.succeed(e.v))",
    'recover(x, { A: (e) => e.v })',
  ),
  suggest(
    'a handler that returns Effect.fail',
    'suggestRecoverFail',
    'opHandler',
    "Effect.catchTag(x, 'A', () => Effect.fail(new B()));",
    'recover(x, { A: () => op<{ errors: B }>()(async ({ fail }) => fail(new B())) });',
  ),
  suggest(
    'catchCause compensation with interrupt passthrough and squash',
    'suggestCatchCause',
    'settleBody',
    lines(
      'Effect.catchCause(write, (cause) => {',
      '  if (Cause.hasInterruptsOnly(cause)) return Effect.failCause(cause);',
      '  const error = Cause.squash(cause);',
      '  return undo(id).pipe(Effect.andThen(Effect.fail(new SeedFailed({ cause: error }))));',
      '});',
    ),
    lines(
      'op<{ errors: SeedFailed | ErrorOf<ReturnType<typeof undo>>; deps: Deps<typeof write> & Deps<ReturnType<typeof undo>> }>()(async ({ use, fail }) => {',
      '  const o = await use(settle(write));',
      "  if (o.kind === 'ok') return o.value;",
      "  if (o.kind === 'aborted') throw o.reason;",
      "  const error = o.kind === 'failure' ? o.error : o.defect;",
      '  await use(undo(id));',
      '  return fail(new SeedFailed({ cause: error }));',
      '});',
    ),
  ),
  suggest(
    'exit without further recognised use',
    'suggestExit',
    'settleBody',
    'const exit = Effect.exit(x);',
    'const exit = settle(x);',
  ),
  {
    name: '[migrate-error-handling] variadic catchTag tags',
    code: withHeader("Effect.catchTag(x, 'A', 'B', h);"),
    errors: [reportAt('manualErrorHandling', 2, 1)],
    output: null,
  },
  {
    name: '[migrate-error-handling] catchIf, sandbox and catchAllCause',
    code: withHeader(
      lines(
        'Effect.catchIf(x, isTimeout, h);',
        'Effect.sandbox(y);',
        'Effect.catchAllCause(z, h);',
      ),
    ),
    errors: [
      report('manualErrorHandling'),
      report('manualErrorHandling'),
      report('manualErrorHandling'),
    ],
    output: null,
  },
];

runRuleCases(
  'migrate-error-handling',
  migrateErrorHandlingRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
