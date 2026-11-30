/*
# Feature: yagni-effect/migrate-error-handling (packages/lint, src/rules/migrate-error-handling.ts)

Task T-769 (phase 3 re-plan; supersedes T-322, which left cause and exit shapes to suggestions and manual items). Rule kind: migration. Mode: syntax. Fix: automatic everywhere (MG-01, MG-02); only handlers that inspect the cause structure beyond what a result's `kind` can say are reported as fallbacks and left unchanged. Rule name in configs: `@better-effect/migrate-error-handling`.

Targets (C-SETTLE, `ai-plans/bdd/core/`): `recover(op, { Tag: handler })`, `orElse(op, handler)`, `mapError(op, f)`, `asResult(op)`, `settle(op)` (an op that always succeeds with a result `{ kind: 'ok', value } | { kind: 'failure', error } | { kind: 'defect', defect } | { kind: 'aborted', reason }`). The cause tree is flat (DV-02): each kind reads its own member (`error`, `defect`, `reason`; CF-04), other results of the same run are in `errors` (DV-04).

Rewrites kept from the earlier wave (auto, unchanged): `catchTag` / `catchTags` become `recover`; `catch` / `catchAll` / `orElseSucceed` become `orElse`; `mapError` stays `mapError`; `result` / `either` become `asResult`. A handler returning `Effect.succeed(v)` becomes the plain value; handler keys keep their quoting; handlers given as variables are passed through.

New or changed in phase 3:
- A handler returning `Effect.fail(e)` becomes a failing op in place (`op<{ errors: E }>('Name')(async ({ fail }) => fail(e))`, named as below); variadic `catchTag(x, 'A', 'B', h)` becomes `recover(x, { A: h, B: h })`.
- `Effect.catchCause(op, (cause) => ...)` and `Effect.catchAllCause` whose handler only uses `Cause.hasInterruptsOnly(cause)` (interrupt passthrough) and `Cause.squash(cause)` become the settle body: `const o = await use(settle(op)); if (o.kind === 'ok') return o.value; if (o.kind === 'aborted') throw o.reason;` and the compensation statements with `Cause.squash(cause)` replaced by `o.kind === 'defect' ? o.defect : o.error` (what is left after the settle checks is a failure or a defect, each in its own member). Without an interrupt check, `Cause.squash(cause)` becomes `o.kind === 'aborted' ? o.reason : o.kind === 'defect' ? o.defect : o.error` and the aborted case is not rethrown. When the call is the returned operand of an op body (`return await use(...)`) the statements replace it; elsewhere the same body is wrapped as `op<Spec>('Name')(async ({ use, fail }) => { ... })` (spec by type queries, D-YE-04).
- `Effect.exit(op)` becomes `settle(op)`; later uses of the exit value follow the exit recogniser of migrate-run (`Exit.isFailure(e)` gives `e.kind !== 'ok'`, `Exit.isSuccess(e)` gives `e.kind === 'ok'`, `Cause.squash(e.cause)` gives `e.kind === 'aborted' ? e.reason : e.kind === 'defect' ? e.defect : e.error`); other uses keep working as a result value and are reported (`fallbackExitUsage`).
- `Effect.catchIf(op, pred, h)` becomes `orElse(op, (e) => <op>)` whose body returns `h(e)` when `pred(e)` and otherwise fails again with `e` (declared errors: the source errors plus the handler's). Every op written here is named (SP-15, section Named ops).
- `Effect.sandbox` and a `catchAllCause` handler that reads the cause structure beyond `squash` / `hasInterruptsOnly` (failures, defects as lists, `isDie`, `pretty`) are reported (`fallbackCause`) and left unchanged.
- Inside a generator, only whole calls in a yield operand are rewritten; `yield*` is left to migrate-gen (inner-first). Imports are not edited here (D-YE-06). Guide anchors `#error-handling`, `#compensation-settle`.

Message ids and texts (what is wrong, then Fix):
- `autoRecover`, `autoOrElse`, `autoMapError`, `autoAsResult`: "Effect's error combinator has a direct counterpart. Fix: use `recover`, `orElse`, `mapError` or `asResult`."
- `autoRecoverFail`: "A handler that fails again needs an op. Fix: return a failing op from the handler."
- `autoSettleBody`: "Effect's cause handler becomes a settle body. Fix: `use(settle(op))`, then branch on `kind` (`ok`, `failure`, `defect`, `aborted`)."
- `autoSettleExit`: "`Effect.exit` is `settle`. Fix: `use(settle(op))` and read `kind`."
- `autoCatchIf`: "`catchIf` is a handler that fails again when the predicate is false. Fix: write `orElse` with that branch."
- `fallbackExitUsage`: "This use of the exit value has no automatic rewrite. Fix: switch on `kind` (`ok`, `failure`, `defect`, `aborted`) instead."
- `fallbackCause`: "This handler reads the cause structure, which is flat here. Fix: switch on `kind` of the result and read `error`, `defect`, `reason` or `errors` yourself."

How to read this file: each scenario is a gherkin block followed by fenced `ts` blocks (source, then expected output). Unit tests are generated from this BDD description.

Background:
```gherkin
Background:
  Given the rule `@better-effect/migrate-error-handling` is enabled at severity error
  And the file under lint is `src/sample.ts` with `Effect`, `Cause`, `Exit` imported from effect
  And the host is any of oxlint, ESLint 10 or rslint
```

## Auto (kept from the earlier wave)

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

## Auto (phase 3)

```gherkin
@rule:migrate-error-handling @fix:auto @phase3 @MG-01 @map:Effect.catchTag
Scenario: variadic catchTag tags share the handler
  Given `Effect.catchTag(x, 'A', 'B', h)`
  When the rule runs with --fix
  Then it becomes `recover` with one key per tag and the same handler
```
```ts
Effect.catchTag(x, 'A', 'B', h);
```
```ts
recover(x, { A: h, B: h });
```

```gherkin
@rule:migrate-error-handling @fix:auto @phase3 @MG-01 @map:Effect.catchTag
Scenario: a handler that returns Effect.fail becomes a failing op
  Given `Effect.catchTag(x, 'A', () => Effect.fail(new B()))`
  When the rule runs with --fix
  Then it reports `autoRecoverFail` and the handler returns a failing op that declares the new error
```
```ts
Effect.catchTag(x, 'A', () => Effect.fail(new B()));
```
```ts
recover(x, { A: () => op<{ errors: B }>('A')(async ({ fail }) => fail(new B())) });
```

```gherkin
@rule:migrate-error-handling @fix:auto @phase3 @DV-02 @DV-04 @MG-01 @D-01 @map:Effect.catchCause @pr55:src/cli/endpoint.ts:187
Scenario: catchCause compensation with interrupt passthrough and squash, as the returned operand of an op body
  Given the rollback shape inside an op body: pass an interrupt-only cause through, otherwise squash and fail with a new error
  When the rule runs with --fix
  Then it reports `autoSettleBody` and the statements replace the returned `use(...)`
  And `Cause.squash(cause)` becomes `o.kind === 'defect' ? o.defect : o.error` (a failure keeps `error`, a defect reads `defect`) and the interrupt passthrough becomes the aborted rethrow
```
```ts
const rollback = op<{ errors: SeedFailed; deps: Deps<typeof write> }>()(async ({ use, fail }) => {
  return await use(Effect.catchCause(write, (cause) => {
    if (Cause.hasInterruptsOnly(cause)) return Effect.failCause(cause);
    const error = Cause.squash(cause);
    return Effect.fail(new SeedFailed({ cause: error }));
  }));
});
```
```ts
const rollback = op<{ errors: SeedFailed; deps: Deps<typeof write> }>()(async ({ use, fail }) => {
  const o = await use(settle(write));
  if (o.kind === 'ok') return o.value;
  if (o.kind === 'aborted') throw o.reason;
  const error = o.kind === 'defect' ? o.defect : o.error;
  return fail(new SeedFailed({ cause: error }));
});
```

```gherkin
@rule:migrate-error-handling @fix:auto @phase3 @DV-02 @MG-01 @map:Effect.catchCause @map:Cause.squash
Scenario: a guarded squash that is not a whole statement keeps all four kinds and is parenthesised
  Given a handler with the interrupt check whose squash is read inside a larger expression (`Cause.squash(cause) + '!'`)
  When the rule runs with --fix
  Then the squash becomes `(o.kind === 'defect' ? o.defect : o.error)`, so a defect is read from `defect` and the expression keeps its meaning
```
```ts
const tagged = Effect.catchCause(write, (cause) => {
  if (Cause.hasInterruptsOnly(cause)) return Effect.failCause(cause);
  return Effect.succeed(Cause.squash(cause) + '!');
});
```
```ts
const tagged = op('tagged')(async ({ use }) => {
  const o = await use(settle(write));
  if (o.kind === 'ok') return o.value;
  if (o.kind === 'aborted') throw o.reason;
  return (o.kind === 'defect' ? o.defect : o.error) + '!';
});
```

```gherkin
@rule:migrate-error-handling @fix:auto @phase3 @DV-02 @MG-01 @map:Effect.catchCause @pr55:src/cli/endpoint.ts:187
Scenario: catchCause outside an op body is wrapped as an op
  Given the same handler used as a standalone expression
  When the rule runs with --fix
  Then the settle body is wrapped as `op<Spec>('rollback')(async ({ use, fail }) => { ... })` with the spec from type queries
```
```ts
const rollback = Effect.catchCause(write, (cause) => {
  if (Cause.hasInterruptsOnly(cause)) return Effect.failCause(cause);
  const error = Cause.squash(cause);
  return Effect.fail(new SeedFailed({ cause: error }));
});
```
```ts
const rollback = op<{ errors: SeedFailed; deps: Deps<typeof write> }>('rollback')(async ({ use, fail }) => {
  const o = await use(settle(write));
  if (o.kind === 'ok') return o.value;
  if (o.kind === 'aborted') throw o.reason;
  const error = o.kind === 'defect' ? o.defect : o.error;
  return fail(new SeedFailed({ cause: error }));
});
```

```gherkin
@rule:migrate-error-handling @fix:auto @phase3 @DV-02 @MG-01 @map:Effect.catchAllCause
Scenario: catchAllCause with a plain squash handler and no interrupt check
  Given a handler that returns `Effect.succeed(describe(Cause.squash(cause)))`
  When the rule runs with --fix
  Then the aborted case is handled like the others, `squash` becomes the two-way expression and the success value is returned plain
```
```ts
const described = Effect.catchAllCause(x, (cause) => Effect.succeed(describe(Cause.squash(cause))));
```
```ts
const described = op('described')(async ({ use }) => {
  const o = await use(settle(x));
  if (o.kind === 'ok') return o.value;
  return describe(o.kind === 'aborted' ? o.reason : o.kind === 'defect' ? o.defect : o.error);
});
```

```gherkin
@rule:migrate-error-handling @fix:auto @phase3 @DV-02 @MG-02 @D-02 @map:Effect.exit @map:Exit.isFailure @map:Cause.squash
Scenario: exit followed by recognised kind checks
  Given `Effect.exit(x)` as a `use` operand inside an op body and recognised exit usage
  When the rule runs with --fix
  Then it reports `autoSettleExit`, the exit becomes `settle(x)` and the accessors become `kind` checks
```
```ts
const probe = op()(async ({ use }) => {
  const exit = await use(Effect.exit(x));
  if (Exit.isFailure(exit)) report(Cause.squash(exit.cause));
});
```
```ts
const probe = op()(async ({ use }) => {
  const exit = await use(settle(x));
  if (exit.kind !== 'ok') report(exit.kind === 'aborted' ? exit.reason : exit.kind === 'defect' ? exit.defect : exit.error);
});
```

```gherkin
@rule:migrate-error-handling @fix:auto @phase3 @DV-02 @MG-02 @map:Effect.exit
Scenario: exit without further recognised use keeps valid code and reports a fallback
  Given `Effect.exit(x)` whose result is passed to unknown code
  When the rule runs with --fix
  Then it becomes `settle(x)` and it reports `fallbackExitUsage` at the later use (the value is a result read by `kind` now)
```
```ts
const exit = Effect.exit(x);
handOff(exit);
```
```ts
const exit = settle(x);
handOff(exit);
```

```gherkin
@rule:migrate-error-handling @fix:auto @phase3 @MG-01 @map:Effect.catchIf
Scenario: catchIf becomes an orElse handler that fails again
  Given `Effect.catchIf(x, isTimeout, h)`
  When the rule runs with --fix
  Then it reports `autoCatchIf` and the handler is an op that returns `h(e)` for a match and fails with `e` otherwise
```
```ts
Effect.catchIf(x, isTimeout, h);
```
```ts
orElse(x, (e) => op<{ errors: ErrorOf<typeof x> | ErrorOf<ReturnType<typeof h>> }>('sample_L2')(async ({ use, fail }) => (isTimeout(e) ? await use(h(e)) : fail(e))));
```

## Fallback reports (no edit)

```gherkin
@rule:migrate-error-handling @fix:none @phase3 @DV-02 @map:Effect.catchAllCause @map:Effect.sandbox
Scenario: a handler that inspects the cause structure, and sandbox
  Given a `catchAllCause` handler reading `Cause.failures(cause)` and one `Effect.sandbox` call
  When the rule runs
  Then each reports `fallbackCause` and the text does not change
```
```ts
Effect.catchAllCause(z, (cause) => log(Cause.failures(cause)));
Effect.sandbox(y);
```

## Named ops (SP-15, DL-50, DV-37, T-1030c)

Every op this rule writes (the failing op of a `catchTag(s)` handler, the wrapped `catchCause` / `catchAllCause` body, the `catchIf` handler op) is named where it is defined, in its final SP-15 form, `op<Spec>('name')(async (ctx) => …)`, the same way migrate-combinators does (shared helper, `packages/lint/src/kit/op-naming.ts`). The name is, in order: the string of a `withSpan('name')` wrapped around the whole call, the const the call is initialised to; for a `catchTag(s)` handler, the handler's key (the first tag of a variadic `catchTag`) when it is an identifier; otherwise the fallback site name `<file stem>_L<line>`. A name the body already mentions as an identifier gets the suffix `Op`; a body that uses `this` or `arguments` keeps its arrow and is named like any other op. A `catchCause` that replaces the returned `use(...)` of an op body writes no op and is unchanged.

```gherkin
@rule:migrate-error-handling @fix:auto @SP-15 @DL-50 @DV-37 @map:Effect.catchTags
Scenario: a failing handler op is named by its key
  Given `Effect.catchTags(x, { Missing: () => Effect.fail(new Gone()) })`
  When the rule runs with --fix
  Then the op is named `'Missing'`
```
```ts
Effect.catchTags(x, { Missing: () => Effect.fail(new Gone()) });
```
```ts
recover(x, { Missing: () => op<{ errors: Gone }>('Missing')(async ({ fail }) => fail(new Gone())) });
```

```gherkin
@rule:migrate-error-handling @fix:auto @SP-15 @DL-50 @DV-37 @map:Effect.catchTags
Scenario: a key that the body also mentions gets the Op suffix
  Given `Effect.catchTags(x, { Gone: () => Effect.fail(new Gone()) })`
  When the rule runs with --fix
  Then the op is named `'GoneOp'`, so `new Gone()` still means the class
```
```ts
Effect.catchTags(x, { Gone: () => Effect.fail(new Gone()) });
```
```ts
recover(x, { Gone: () => op<{ errors: Gone }>('GoneOp')(async ({ fail }) => fail(new Gone())) });
```

```gherkin
@rule:migrate-error-handling @fix:auto @SP-15 @DL-50 @DV-37 @map:Effect.catchTags
Scenario: a key that is not an identifier falls back to the site name
  Given `Effect.catchTags(x, { 'A-B': () => Effect.fail(new Gone()) })` in `src/sample.ts` on line 2
  When the rule runs with --fix
  Then the op is named `'sample_L2'`
```
```ts
Effect.catchTags(x, { 'A-B': () => Effect.fail(new Gone()) });
```
```ts
recover(x, { 'A-B': () => op<{ errors: Gone }>('sample_L2')(async ({ fail }) => fail(new Gone())) });
```

```gherkin
@rule:migrate-error-handling @fix:auto @SP-15 @DL-50 @DV-37 @map:Effect.catchIf
Scenario: a catchIf handler op is named by the binding it initialises
  Given `const guarded = Effect.catchIf(x, isTimeout, h)`
  When the rule runs with --fix
  Then the op is named `'guarded'`
```
```ts
const guarded = Effect.catchIf(x, isTimeout, h);
```
```ts
const guarded = orElse(x, (e) => op<{ errors: ErrorOf<typeof x> | ErrorOf<ReturnType<typeof h>> }>('guarded')(async ({ use, fail }) => (isTimeout(e) ? await use(h(e)) : fail(e))));
```

```gherkin
@rule:migrate-error-handling @fix:auto @SP-15 @DL-50 @DV-37 @map:Effect.catchCause
Scenario: a catchCause body that uses this stays an arrow and is named
  Given `const rollback = Effect.catchCause(write, (cause) => ...)` whose handler reads `this.report`
  When the rule runs with --fix
  Then the wrapped op keeps an arrow body, and the op is still named like any other
```
```ts
const rollback = Effect.catchCause(write, (cause) => {
  this.report(Cause.squash(cause));
  return Effect.succeed(0);
});
```
```ts
const rollback = op('rollback')(async ({ use }) => {
  const o = await use(settle(write));
  if (o.kind === 'ok') return o.value;
  this.report(o.kind === 'aborted' ? o.reason : o.kind === 'defect' ? o.defect : o.error);
  return 0;
});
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
  Then it reports 0 diagnostics except the intentional `fallbackExitUsage`, and the text does not change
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
import { report, reportAt } from '../support/cases.ts';
import { migrateErrorHandlingRule } from '../../src/rules/migrate-error-handling.ts';

// The scenarios omit imports; the Background lists what is imported from effect. This header is prepended to
// code and output of the cases that need it (reports then sit one line lower). Imports are not edited by the
// rule (D-YE-06), so the header is identical in the output.
const HEADER = "import { Cause, Effect, Exit } from 'effect';\n";
const withHeader = (code: string): string => `${HEADER}${code}`;
const lines = (...rows: string[]): string => rows.join('\n');

const valid: ValidCase[] = [
  {
    name: '[migrate-error-handling] already migrated',
    code: withHeader('recover(x, { A: () => 1 });'),
  },
];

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
  {
    name: '[migrate-error-handling] catchTag with a succeed handler becomes recover with a plain value',
    code: withHeader("Effect.catchTag(attempt, 'Retryable', (e) => Effect.succeed(e.outcome));"),
    errors: [report('autoRecover')],
    output: withHeader('recover(attempt, { Retryable: (e) => e.outcome });'),
  },
  {
    name: '[migrate-error-handling] succeed in handlers of catchTags is unwrapped per handler',
    code: withHeader('Effect.catchTags(x, { A: () => Effect.succeed(1), B: (e) => handle(e) });'),
    errors: [report('autoRecover')],
    output: withHeader('recover(x, { A: () => 1, B: (e) => handle(e) });'),
  },
  {
    name: '[migrate-error-handling] mapError',
    code: withHeader('Effect.mapError(get, (e) => new Unavailable({ errorName: e.errorName }));'),
    errors: [report('autoMapError')],
    output: withHeader('mapError(get, (e) => new Unavailable({ errorName: e.errorName }));'),
  },
  {
    name: '[migrate-error-handling] orElseSucceed',
    code: withHeader('Effect.orElseSucceed(x, () => 0);'),
    errors: [report('autoOrElse')],
    output: withHeader('orElse(x, () => 0);'),
  },
  {
    name: '[migrate-error-handling] catch and catchAll are both recognised as the catch-all',
    code: withHeader(
      lines('Effect.catch(a, (e) => fallback(e));', 'Effect.catchAll(b, (e) => fallback(e));'),
    ),
    errors: [report('autoOrElse'), report('autoOrElse')],
    output: withHeader(lines('orElse(a, (e) => fallback(e));', 'orElse(b, (e) => fallback(e));')),
  },
  {
    name: '[migrate-error-handling] result and either become asResult',
    code: withHeader(lines('Effect.result(x);', 'Effect.either(y);')),
    errors: [report('autoAsResult'), report('autoAsResult')],
    output: withHeader(lines('asResult(x);', 'asResult(y);')),
  },
  {
    name: '[migrate-error-handling] handlers given as a variable',
    code: withHeader('Effect.catchTags(x, handlers);'),
    errors: [report('autoRecover')],
    output: withHeader('recover(x, handlers);'),
  },
  {
    name: '[migrate-error-handling] handler key quoting is preserved',
    code: withHeader("Effect.catchTags(x, { 'A-B': h });"),
    errors: [report('autoRecover')],
    output: withHeader("recover(x, { 'A-B': h });"),
  },
  {
    name: '[migrate-error-handling] a computed tag expression becomes a computed key',
    code: withHeader('Effect.catchTag(x, TAG, h);'),
    errors: [report('autoRecover')],
    output: withHeader('recover(x, { [TAG]: h });'),
  },
  {
    name: '[migrate-error-handling] an aliased and a namespace-imported Effect are recognised',
    code: lines("import * as Fx from 'effect/Effect';", 'Fx.mapError(x, f);'),
    errors: [report('autoMapError')],
    output: lines("import * as Fx from 'effect/Effect';", 'mapError(x, f);'),
  },
  {
    name: '[migrate-error-handling] variadic catchTag tags share the handler',
    code: withHeader("Effect.catchTag(x, 'A', 'B', h);"),
    errors: [report('autoRecover')],
    output: withHeader('recover(x, { A: h, B: h });'),
  },
  {
    name: '[migrate-error-handling] a handler that returns Effect.fail becomes a failing op',
    code: withHeader("Effect.catchTag(x, 'A', () => Effect.fail(new B()));"),
    errors: [report('autoRecoverFail')],
    output: withHeader(
      "recover(x, { A: () => op<{ errors: B }>('A')(async ({ fail }) => fail(new B())) });",
    ),
  },
  {
    name: '[migrate-error-handling] catchCause compensation with interrupt passthrough and squash, as the returned operand of an op body',
    code: withHeader(
      lines(
        'const rollback = op<{ errors: SeedFailed; deps: Deps<typeof write> }>()(async ({ use, fail }) => {',
        '  return await use(Effect.catchCause(write, (cause) => {',
        '    if (Cause.hasInterruptsOnly(cause)) return Effect.failCause(cause);',
        '    const error = Cause.squash(cause);',
        '    return Effect.fail(new SeedFailed({ cause: error }));',
        '  }));',
        '});',
      ),
    ),
    errors: [report('autoSettleBody')],
    output: withHeader(
      lines(
        'const rollback = op<{ errors: SeedFailed; deps: Deps<typeof write> }>()(async ({ use, fail }) => {',
        '  const o = await use(settle(write));',
        "  if (o.kind === 'ok') return o.value;",
        "  if (o.kind === 'aborted') throw o.reason;",
        "  const error = o.kind === 'defect' ? o.defect : o.error;",
        '  return fail(new SeedFailed({ cause: error }));',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-error-handling] a guarded squash that is not a whole statement keeps all four kinds and is parenthesised',
    code: withHeader(
      lines(
        'const tagged = Effect.catchCause(write, (cause) => {',
        '  if (Cause.hasInterruptsOnly(cause)) return Effect.failCause(cause);',
        "  return Effect.succeed(Cause.squash(cause) + '!');",
        '});',
      ),
    ),
    errors: [report('autoSettleBody')],
    output: withHeader(
      lines(
        "const tagged = op('tagged')(async ({ use }) => {",
        '  const o = await use(settle(write));',
        "  if (o.kind === 'ok') return o.value;",
        "  if (o.kind === 'aborted') throw o.reason;",
        "  return (o.kind === 'defect' ? o.defect : o.error) + '!';",
        '});',
      ),
    ),
  },
  {
    name: '[migrate-error-handling] catchCause outside an op body is wrapped as an op',
    code: withHeader(
      lines(
        'const rollback = Effect.catchCause(write, (cause) => {',
        '  if (Cause.hasInterruptsOnly(cause)) return Effect.failCause(cause);',
        '  const error = Cause.squash(cause);',
        '  return Effect.fail(new SeedFailed({ cause: error }));',
        '});',
      ),
    ),
    errors: [report('autoSettleBody')],
    output: withHeader(
      lines(
        "const rollback = op<{ errors: SeedFailed; deps: Deps<typeof write> }>('rollback')(async ({ use, fail }) => {",
        '  const o = await use(settle(write));',
        "  if (o.kind === 'ok') return o.value;",
        "  if (o.kind === 'aborted') throw o.reason;",
        "  const error = o.kind === 'defect' ? o.defect : o.error;",
        '  return fail(new SeedFailed({ cause: error }));',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-error-handling] catchAllCause with a plain squash handler and no interrupt check',
    code: withHeader(
      'const described = Effect.catchAllCause(x, (cause) => Effect.succeed(describe(Cause.squash(cause))));',
    ),
    errors: [report('autoSettleBody')],
    output: withHeader(
      lines(
        "const described = op('described')(async ({ use }) => {",
        '  const o = await use(settle(x));',
        "  if (o.kind === 'ok') return o.value;",
        "  return describe(o.kind === 'aborted' ? o.reason : o.kind === 'defect' ? o.defect : o.error);",
        '});',
      ),
    ),
  },
  {
    name: '[migrate-error-handling] exit followed by recognised kind checks',
    code: withHeader(
      lines(
        'const probe = op()(async ({ use }) => {',
        '  const exit = await use(Effect.exit(x));',
        '  if (Exit.isFailure(exit)) report(Cause.squash(exit.cause));',
        '});',
      ),
    ),
    errors: [report('autoSettleExit')],
    output: withHeader(
      lines(
        'const probe = op()(async ({ use }) => {',
        '  const exit = await use(settle(x));',
        "  if (exit.kind !== 'ok') report(exit.kind === 'aborted' ? exit.reason : exit.kind === 'defect' ? exit.defect : exit.error);",
        '});',
      ),
    ),
  },
  {
    name: '[migrate-error-handling] exit without further recognised use keeps valid code and reports a fallback',
    code: withHeader(lines('const exit = Effect.exit(x);', 'handOff(exit);')),
    errors: [report('fallbackExitUsage')],
    output: withHeader(lines('const exit = settle(x);', 'handOff(exit);')),
    followUp: true,
  },
  {
    name: '[migrate-error-handling] catchIf becomes an orElse handler that fails again',
    filename: 'src/sample.ts',
    code: withHeader('Effect.catchIf(x, isTimeout, h);'),
    errors: [report('autoCatchIf')],
    output: withHeader(
      "orElse(x, (e) => op<{ errors: ErrorOf<typeof x> | ErrorOf<ReturnType<typeof h>> }>('sample_L2')(async ({ use, fail }) => (isTimeout(e) ? await use(h(e)) : fail(e))));",
    ),
  },
  {
    name: '[migrate-error-handling] a failing handler op is named by its key',
    code: withHeader('Effect.catchTags(x, { Missing: () => Effect.fail(new Gone()) });'),
    errors: [report('autoRecoverFail')],
    output: withHeader(
      "recover(x, { Missing: () => op<{ errors: Gone }>('Missing')(async ({ fail }) => fail(new Gone())) });",
    ),
  },
  {
    name: '[migrate-error-handling] a key that the body also mentions gets the Op suffix',
    code: withHeader('Effect.catchTags(x, { Gone: () => Effect.fail(new Gone()) });'),
    errors: [report('autoRecoverFail')],
    output: withHeader(
      "recover(x, { Gone: () => op<{ errors: Gone }>('GoneOp')(async ({ fail }) => fail(new Gone())) });",
    ),
  },
  {
    name: '[migrate-error-handling] a key that is not an identifier falls back to the site name',
    filename: 'src/sample.ts',
    code: withHeader("Effect.catchTags(x, { 'A-B': () => Effect.fail(new Gone()) });"),
    errors: [report('autoRecoverFail')],
    output: withHeader(
      "recover(x, { 'A-B': () => op<{ errors: Gone }>('sample_L2')(async ({ fail }) => fail(new Gone())) });",
    ),
  },
  {
    name: '[migrate-error-handling] a catchIf handler op is named by the binding it initialises',
    code: withHeader('const guarded = Effect.catchIf(x, isTimeout, h);'),
    errors: [report('autoCatchIf')],
    output: withHeader(
      "const guarded = orElse(x, (e) => op<{ errors: ErrorOf<typeof x> | ErrorOf<ReturnType<typeof h>> }>('guarded')(async ({ use, fail }) => (isTimeout(e) ? await use(h(e)) : fail(e))));",
    ),
  },
  {
    name: '[migrate-error-handling] a catchCause body that uses this stays an arrow and is named',
    code: withHeader(
      lines(
        'const rollback = Effect.catchCause(write, (cause) => {',
        '  this.report(Cause.squash(cause));',
        '  return Effect.succeed(0);',
        '});',
      ),
    ),
    errors: [report('autoSettleBody')],
    output: withHeader(
      lines(
        "const rollback = op('rollback')(async ({ use }) => {",
        '  const o = await use(settle(write));',
        "  if (o.kind === 'ok') return o.value;",
        "  this.report(o.kind === 'aborted' ? o.reason : o.kind === 'defect' ? o.defect : o.error);",
        '  return 0;',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-error-handling] a handler that inspects the cause structure, and sandbox',
    code: withHeader(
      lines(
        'Effect.catchAllCause(z, (cause) => log(Cause.failures(cause)));',
        'Effect.sandbox(y);',
      ),
    ),
    errors: [report('fallbackCause'), report('fallbackCause')],
    output: null,
  },
  {
    name: '[migrate-error-handling] inside a generator, only whole calls in a yield operand are rewritten',
    code: withHeader('Effect.gen(function* () { return yield* Effect.catchTags(x, { A: h }); });'),
    errors: [report('autoRecover')],
    output: withHeader('Effect.gen(function* () { return yield* recover(x, { A: h }); });'),
  },
];

runRuleCases(
  'migrate-error-handling',
  migrateErrorHandlingRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
