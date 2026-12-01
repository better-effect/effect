/*
# Feature: yagni-effect/migrate-concurrency (packages/lint, src/rules/migrate-concurrency.ts)

Task T-761 (phase 3 re-plan; supersedes T-328/T-329/T-330). Rule kind: migration. Mode: syntax. Fix: automatic everywhere; shapes without a safe rewrite are reported as fallbacks and left unchanged. Rule name in configs: `@better-effect/migrate-concurrency`.

Targets (core wave A, `ai-plans/bdd/core/index.feature.md`): `all(ops, { concurrency })`, `any(ops)`, `timeout(op, ms, { orElse? })`, `scope(body, { onExit })`; a spawned child is a `Task` with `done` and `abort()`.

Decisions and facts:
- SP-01, DV-10 (re-check Q-P3-23): Effect runs `forEach` / `all` sequentially unless told otherwise, while better-effect's `all` is concurrent by default. A call without `concurrency` gets an explicit `{ concurrency: 1 }`; a given value (a number or `'unbounded'`) is copied (FIX-MIG-02). The default may flip later; that changes one mapping line.
- `Effect.forEach(xs, f, o)` becomes `all(xs.map(f), o)` (an index parameter still works because `Array.prototype.map` passes it); `Effect.all(x, o)` keeps its first argument. The iterable is spread (`[...xs]`) only when it is syntactically a `new Set(...)`, `new Map(...)` or a call of `.values()`, `.keys()`, `.entries()`; a typed host also spreads when the checker says the argument is not an array (D-YE-01; untyped hosts leave `xs.map(f)`, which is the same code for arrays). `discard: true` becomes `map(all(...), () => undefined)`.
- SP-02, DV-11 (D-04 a, FIX-MIG-01): Effect's `race` and `raceAll` return the first SUCCESS, which is our `any`, not our `race` (first to settle). Both become `any([...])`. Option (b) of DV-11 would switch the target back to `race` (one mapping line).
- SP-04, D-03 a: core `timeout` waits for the aborted operation to stop before it ends (C-TIMEOUT, Effect parity), so no helper is generated. `Effect.timeoutOrElse(x, { duration, orElse })` becomes `timeout(x, ms, { orElse })` where an `orElse` returning `Effect.succeed(v)` becomes `() => v` (callback-return ownership belongs to this rule, D-YE-05). `Effect.timeout(x, d)` becomes `timeout(x, ms)`; its failure type gains `TimeoutLimitError` (documented in the guide, no suggestion any more). Durations are folded to milliseconds (D-YE-21).
- SP-03, DV-05, T-04: a fork inside an op body whose fiber is only joined, awaited or interrupted in the same body wraps the remainder of the body in `scope`, always with an explicit `{ onExit: 'abort' }` (Effect's default, now written out). Fiber uses beyond that are reported.
- Scenario sources for forks are post-generator text (migrate-gen ran first: `yield*` became `await use(...)`).
- Imports are not edited here (D-YE-06). Guide anchor `#concurrency`.

Message ids and texts (what is wrong, then Fix):
- `autoAll`: "Effect runs this one at a time unless told otherwise, `all` is concurrent by default. Fix: pass `concurrency` explicitly (`1` keeps the old behaviour)."
- `autoAny`: "Effect's `race` returns the first success, which is `any` here; our `race` returns the first to settle. Fix: use `any([...])`."
- `autoTimeout`: "`timeout` takes milliseconds and waits for the aborted operation to stop. Fix: pass a number and, for a fallback, `{ orElse }`."
- `autoScope`: "A forked fiber is a child of a `scope`. Fix: spawn it with `s.spawn` inside `scope(..., { onExit: 'abort' })`."
- `fallbackTimeoutFallback`: "The `orElse` fallback is not a plain value. Fix: rewrite it by hand as `() => value` or an op."
- `fallbackFiber`: "The fiber escapes this block (stored, returned or passed on). Fix: model the child with `scope` and `s.spawn` yourself."
- `fallbackConcurrency`: "This option has no direct counterpart. Fix: write the concurrency by hand (`allSettled` has a different result shape)."

How to read this file: each scenario is a gherkin block followed by fenced `ts` blocks (source, then expected output). Unit tests are generated from this BDD description.

Background:
```gherkin
Background:
  Given the rule `@better-effect/migrate-concurrency` is enabled at severity error
  And the file under lint is `src/sample.ts` with `Effect`, `Duration`, `Fiber` imported from effect
  And the host is any of oxlint, ESLint 10 or rslint, without type information unless a scenario says "typed"
```

## Auto

```gherkin
@rule:migrate-concurrency @fix:auto @map:Effect.forEach @D-YE-10 @pr55:src/handler.ts:69
Scenario: forEach with unbounded concurrency
  Given the source below
  When the rule runs with --fix
  Then it reports `autoAll` at 1:1 and the output is the second block
```
```ts
Effect.forEach(targets, (t) => deliver(t), { concurrency: 'unbounded' });
```
```ts
all(targets.map((t) => deliver(t)), { concurrency: 'unbounded' });
```

```gherkin
@rule:migrate-concurrency @fix:auto @map:Effect.forEach @D-YE-10
Scenario: forEach without options keeps Effect's sequential default
  Given the source below
  When the rule runs with --fix
  Then `{ concurrency: 1 }` is added explicitly
```
```ts
Effect.forEach(xs, f);
```
```ts
all(xs.map(f), { concurrency: 1 });
```

```gherkin
@rule:migrate-concurrency @fix:auto @map:Effect.forEach @D-YE-10
Scenario: forEach with options lacking concurrency
  Given options that contain another key only
  When the rule runs with --fix
  Then `concurrency: 1` is appended to the object and the other key is dropped only if it is `discard` (next scenario)
```
```ts
Effect.forEach(xs, f, { batching: true });
```
```ts
all(xs.map(f), { batching: true, concurrency: 1 });
```

```gherkin
@rule:migrate-concurrency @fix:auto @map:Effect.forEach @D-YE-10
Scenario: forEach with a numeric concurrency and an index parameter
  Given a callback that uses the index
  When the rule runs with --fix
  Then the callback text is unchanged, because `Array.prototype.map` also passes the index
```
```ts
Effect.forEach(xs, (x, i) => run(x, i), { concurrency: 4 });
```
```ts
all(xs.map((x, i) => run(x, i)), { concurrency: 4 });
```

```gherkin
@rule:migrate-concurrency @fix:auto @map:Effect.forEach @D-YE-10
Scenario: forEach with discard
  Given `{ discard: true }` and a numeric concurrency
  When the rule runs with --fix
  Then the op result becomes undefined through `map`, and `discard` is removed from the options
```
```ts
Effect.forEach(xs, f, { concurrency: 2, discard: true });
```
```ts
map(all(xs.map(f), { concurrency: 2 }), () => undefined);
```

```gherkin
@rule:migrate-concurrency @fix:auto @map:Effect.all @D-YE-10
Scenario: all over a record or tuple keeps its first argument
  Given `Effect.all({ a, b }, { concurrency: 2 })`
  When the rule runs with --fix
  Then the callee changes and the options are kept
```
```ts
Effect.all({ a, b }, { concurrency: 2 });
```
```ts
all({ a, b }, { concurrency: 2 });
```

```gherkin
@rule:migrate-concurrency @fix:auto @map:Effect.all @D-YE-10
Scenario: all without options gets the explicit sequential default
  Given `Effect.all([a, b])`
  When the rule runs with --fix
  Then `{ concurrency: 1 }` is added
```
```ts
Effect.all([a, b]);
```
```ts
all([a, b], { concurrency: 1 });
```

```gherkin
@rule:migrate-concurrency @fix:auto @map:Effect.forEach @D-YE-10
Scenario: a syntactically non-array iterable is spread
  Given the first argument is `new Set(ids)`
  When the rule runs with --fix
  Then it is spread before `.map`, in every host
```
```ts
Effect.forEach(new Set(ids), f);
```
```ts
all([...new Set(ids)].map(f), { concurrency: 1 });
```


```gherkin
@rule:migrate-concurrency @fix:auto @phase3 @SP-02 @DV-11 @map:Effect.race @map:Effect.raceAll
Scenario: race and raceAll become any
  Given one call of each spelling
  When the rule runs with --fix
  Then both become `any` over an array (first success wins, like Effect) and each reports `autoAny`
```
```ts
Effect.raceAll([a, b]);
Effect.race(a, b);
Effect.raceAll(xs);
```
```ts
any([a, b]);
any([a, b]);
any(xs);
```

```gherkin
@rule:migrate-concurrency @fix:auto @phase3 @SP-04 @D-03 @map:Effect.timeoutOrElse @pr55:src/delivery.ts:88
Scenario: timeoutOrElse with a succeed fallback
  Given the source below
  When the rule runs with --fix
  Then the duration is converted to milliseconds, the succeed wrapper in `orElse` is removed, and it reports `autoTimeout`
  And no cleanup helper is generated (core `timeout` waits for the aborted operation)
```
```ts
Effect.timeoutOrElse(send, { duration: Duration.millis(ms), orElse: () => Effect.succeed({ status: 0, error: 'timeout' }) });
```
```ts
timeout(send, ms, { orElse: () => ({ status: 0, error: 'timeout' }) });
```

```gherkin
@rule:migrate-concurrency @fix:auto @phase3 @SP-04 @D-YE-21 @map:Effect.timeoutOrElse
Scenario: timeoutOrElse with a simple string duration
  Given `duration: '5 seconds'`
  When the rule runs with --fix
  Then the duration becomes `5_000`
```
```ts
Effect.timeoutOrElse(send, { duration: '5 seconds', orElse: () => Effect.succeed(null) });
```
```ts
timeout(send, 5_000, { orElse: () => null });
```

```gherkin
@rule:migrate-concurrency @fix:auto @phase3 @SP-04 @D-03 @map:Effect.timeout
Scenario: timeout becomes timeout with milliseconds (the failure type gains TimeoutLimitError)
  Given `Effect.timeout(x, '5 seconds')` and `Effect.timeout(y, Duration.seconds(2))`
  When the rule runs with --fix
  Then each becomes `timeout(op, ms)` and reports `autoTimeout` (no suggestion: the typed failure union now contains `TimeoutLimitError`, the guide says so)
```
```ts
Effect.timeout(x, '5 seconds');
Effect.timeout(y, Duration.seconds(2));
```
```ts
timeout(x, 5_000);
timeout(y, 2_000);
```

```gherkin
@rule:migrate-concurrency @fix:auto @phase3 @DV-05 @SP-03 @MG-01 @map:Effect.forkChild @map:Fiber.join
Scenario: forkChild joined in the same body becomes a scope with an explicit exit
  Given an op body (post-generator text) that forks a child and later joins it
  When the rule runs with --fix
  Then it reports `autoScope`, the remainder of the body moves into `scope(async (s) => ..., { onExit: 'abort' })`
  And the fork becomes `s.spawn(child)` and the join becomes `unwrap(await task.done)`, which returns the value or throws (the failure, the defect or the abort reason) and never reads a result field by hand
```
```ts
const job = op()(async ({ use }) => {
  const child = await use(Effect.forkChild(work));
  const out = await use(Fiber.join(child));
  return out;
});
```
```ts
const job = op()(async ({ use }) => {
  return await use(scope(async (s) => {
    const child = s.spawn(work);
    const out = unwrap(await child.done);
    return out;
  }, { onExit: 'abort' }));
});
```

```gherkin
@rule:migrate-concurrency @fix:auto @phase3 @DV-05 @SP-03 @SP-11 @SP-13 @map:Effect.fork @map:Fiber.join
Scenario: a join whose value is not used still rethrows, and a returned join stays a return
  Given one body that joins a child as a statement and another that returns the join
  When the rule runs with --fix
  Then the statement join becomes the statement `unwrap(await task.done);` so a failed child still throws
  And the returned join becomes `return unwrap(await task.done)`
  And no helper text that inspects `kind` or reads `error`, `defect` or `reason` is generated
```
```ts
const a = op()(async ({ use }) => {
  const child = await use(Effect.fork(work));
  await use(Fiber.join(child));
});
const b = op()(async ({ use }) => {
  const child = await use(Effect.fork(work));
  return await use(Fiber.join(child));
});
```
```ts
const a = op()(async ({ use }) => {
  await use(scope(async (s) => {
    const child = s.spawn(work);
    unwrap(await child.done);
  }, { onExit: 'abort' }));
});
const b = op()(async ({ use }) => {
  return await use(scope(async (s) => {
    const child = s.spawn(work);
    return unwrap(await child.done);
  }, { onExit: 'abort' }));
});
```

```gherkin
@rule:migrate-concurrency @fix:auto @phase3 @DV-05 @SP-03 @map:Effect.fork @map:Fiber.interrupt
Scenario: a fork interrupted in the same body
  Given a child forked, other steps run, then `Fiber.interrupt(f)`
  When the rule runs with --fix
  Then the interrupt becomes `f.abort()` followed by `await f.done`, inside a scope with `{ onExit: 'abort' }`
```
```ts
const watcher = op()(async ({ use }) => {
  const f = await use(Effect.fork(poll));
  await use(step);
  await use(Fiber.interrupt(f));
});
```
```ts
const watcher = op()(async ({ use }) => {
  await use(scope(async (s) => {
    const f = s.spawn(poll);
    await use(step);
    f.abort();
    await f.done;
  }, { onExit: 'abort' }));
});
```

```gherkin
@rule:migrate-concurrency @fix:auto @phase3 @DV-05 @SP-03 @map:Effect.forkChild
Scenario: a fork whose fiber is never used
  Given `await use(Effect.forkChild(beat))` as a statement followed by other work
  When the rule runs with --fix
  Then the rest of the body moves into the scope and the child is spawned without a handle (the scope aborts it when the body ends, like Effect)
```
```ts
const server = op()(async ({ use }) => {
  await use(Effect.forkChild(beat));
  return await use(serve);
});
```
```ts
const server = op()(async ({ use }) => {
  return await use(scope(async (s) => {
    s.spawn(beat);
    return await use(serve);
  }, { onExit: 'abort' }));
});
```

```gherkin
@rule:migrate-concurrency @fix:auto @phase3 @SP-01 @D-YE-10 @FIX-MIG-02 @map:Effect.forEach
Scenario: explicit options are copied in their order
  Given `{ concurrency: 4, batching: true }`
  When the rule runs with --fix
  Then the given values are copied in their order and nothing is added
```
```ts
Effect.forEach(xs, f, { concurrency: 4, batching: true });
```
```ts
all(xs.map(f), { concurrency: 4, batching: true });
```

```gherkin
@rule:migrate-concurrency @fix:auto @phase3 @D-YE-01 @map:Effect.forEach @typed
Scenario: typed hosts spread a non-array iterable
  Given `Effect.forEach(set, f)` where the checker says `set` is a `Set<string>`
  When the rule runs with --fix in ESLint typed mode or rslint
  Then the output spreads the iterable (`all([...set].map(f), { concurrency: 1 })`)
  And oxlint (no type information) leaves `all(set.map(f), { concurrency: 1 })` for the typecheck step of the loop to flag
```
```ts
Effect.forEach(set, f);
```
```ts
all([...set].map(f), { concurrency: 1 });
```

```gherkin
@rule:migrate-concurrency @fix:auto @phase3 @SP-04 @D-YE-21 @T-874 @map:Effect.timeoutOrElse @e2e:sample/src/lookup.ts:30
Scenario: timeoutOrElse with a template duration in milliseconds
  Given `duration` is a template literal whose only expression is followed by the unit ` millis`, and a succeed fallback
  When the rule runs with --fix
  Then it reports `autoTimeout` and the expression itself is the millisecond argument (the template is not evaluated by hand)
```
```ts
Effect.timeoutOrElse(send, { duration: `${ms} millis`, orElse: () => Effect.succeed('timeout') });
```
```ts
timeout(send, ms, { orElse: () => 'timeout' });
```

```gherkin
@rule:migrate-concurrency @fix:auto @phase3 @SP-04 @D-YE-21 @T-874 @map:Effect.timeoutOrElse
Scenario: timeoutOrElse with a template duration in seconds
  Given `duration` is `${secs} seconds`
  When the rule runs with --fix
  Then the unit is folded into a multiplication: `secs * 1_000`
```
```ts
Effect.timeoutOrElse(send, { duration: `${secs} seconds`, orElse: () => Effect.succeed(null) });
```
```ts
timeout(send, secs * 1_000, { orElse: () => null });
```

```gherkin
@rule:migrate-concurrency @fix:auto @phase3 @SP-04 @D-03 @T-874 @map:Effect.timeoutOrElse @e2e:sample/src/lookup.ts:30
Scenario: timeoutOrElse whose fallback is an already migrated op call
  Given `orElse` returns `op()(async () => 'timeout')` (the inner rule converted the `succeed` first)
  When the rule runs with --fix
  Then it reports `autoTimeout`; core `timeout` accepts an op returned by `orElse`, so the callback is copied unchanged (an identifier or other expression stays `fallbackTimeoutFallback`)
```
```ts
Effect.timeoutOrElse(send, { duration: 5000, orElse: () => op()(async () => 'timeout') });
```
```ts
timeout(send, 5000, { orElse: () => op()(async () => 'timeout') });
```

## Fallback reports (no edit)

```gherkin
@rule:migrate-concurrency @fix:none @phase3 @SP-04 @map:Effect.timeoutOrElse
Scenario: timeoutOrElse whose fallback is not a succeed
  Given an `orElse` that returns an op call
  When the rule runs
  Then it reports `fallbackTimeoutFallback` and the text does not change (a throwing `orElse` would be wrong, the handler's result type changes)
```
```ts
Effect.timeoutOrElse(send, { duration: 1000, orElse: () => fallbackOp });
```

```gherkin
@rule:migrate-concurrency @fix:none @phase3 @SP-03 @map:Effect.fork
Scenario: a fiber that is stored, returned or passed on
  Given `await use(Effect.fork(job))` whose fiber is returned and another one stored in a registry
  When the rule runs
  Then each reports `fallbackFiber` and the text does not change
```
```ts
const start = op()(async ({ use }) => {
  return await use(Effect.fork(job));
});
const register = op()(async ({ use }) => {
  const f = await use(Effect.forkChild(other));
  registry.set(id, f);
});
```

```gherkin
@rule:migrate-concurrency @fix:none @phase3 @D-YE-10 @map:Effect.forEach
Scenario: inherited concurrency and a result-shape option
  Given `{ concurrency: 'inherit' }` and `Effect.all(xs, { mode: 'either' })`
  When the rule runs
  Then each reports `fallbackConcurrency` and the text does not change (there is no inherited concurrency, and `allSettled` has a different result shape)
```
```ts
Effect.forEach(xs, f, { concurrency: 'inherit' });
Effect.all(xs, { mode: 'either' });
```

## Valid, idempotency, host parity

```gherkin
@rule:migrate-concurrency @fix:none @D-YE-10
Scenario: already migrated
  Given `all(xs.map(f), { concurrency: 1 })`, `any([a, b])` and `timeout(x, 1000)`
  When the rule runs
  Then it reports 0 diagnostics
```
```ts
all(xs.map(f), { concurrency: 1 });
any([a, b]);
timeout(x, 1000);
```

```gherkin
@rule:migrate-concurrency @fix:none @D-YE-10
Scenario: Promise.all is not an effect call
  Given `Promise.all(xs.map(f))`
  When the rule runs
  Then there is no report
```
```ts
Promise.all(xs.map(f));
```

```gherkin
@rule:migrate-concurrency @fix:none @D-YE-05
Scenario: Idempotent second pass
  Given the output of every auto scenario above
  When the rule runs with --fix a second time
  Then it reports 0 diagnostics and the text does not change
```

```gherkin
@rule:migrate-concurrency @fix:auto @D-YE-01
Scenario Outline: Same output in oxlint, ESLint and rslint
  Given the source `Effect.forEach(xs, f)`
  When the rule runs with --fix in <host>
  Then the output is `all(xs.map(f), { concurrency: 1 })` byte for byte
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
import { migrateConcurrencyRule } from '../../src/rules/migrate-concurrency.ts';

// The scenarios omit imports; the Background lists what is imported from effect. This header is prepended to
// code and output of the cases that need it (reports then sit one line lower). Imports are not edited by the
// rule (D-YE-06), so the header is identical in the output.
const HEADER = "import { Duration, Effect, Fiber } from 'effect';\n";
const withHeader = (code: string): string => `${HEADER}${code}`;
const lines = (...rows: string[]): string => rows.join('\n');

const valid: ValidCase[] = [
  {
    name: '[migrate-concurrency] already migrated',
    code: withHeader(
      lines('all(xs.map(f), { concurrency: 1 });', 'any([a, b]);', 'timeout(x, 1000);'),
    ),
  },
  {
    name: '[migrate-concurrency] Promise.all is not an effect call',
    code: withHeader('Promise.all(xs.map(f));'),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[migrate-concurrency] timeoutOrElse with a template duration in milliseconds',
    code: withHeader(
      "Effect.timeoutOrElse(send, { duration: `${ms} millis`, orElse: () => Effect.succeed('timeout') });",
    ),
    errors: [report('autoTimeout')],
    output: withHeader("timeout(send, ms, { orElse: () => 'timeout' });"),
  },
  {
    name: '[migrate-concurrency] timeoutOrElse with a template duration in seconds',
    code: withHeader(
      'Effect.timeoutOrElse(send, { duration: `${secs} seconds`, orElse: () => Effect.succeed(null) });',
    ),
    errors: [report('autoTimeout')],
    output: withHeader('timeout(send, secs * 1_000, { orElse: () => null });'),
  },
  {
    name: '[migrate-concurrency] timeoutOrElse whose fallback is an already migrated op call',
    code: withHeader(
      "Effect.timeoutOrElse(send, { duration: 5000, orElse: () => op()(async () => 'timeout') });",
    ),
    errors: [report('autoTimeout')],
    output: withHeader("timeout(send, 5000, { orElse: () => op()(async () => 'timeout') });"),
  },
  {
    name: '[migrate-concurrency] forEach with unbounded concurrency',
    code: withHeader("Effect.forEach(targets, (t) => deliver(t), { concurrency: 'unbounded' });"),
    errors: [reportAt('autoAll', 2, 1)],
    output: withHeader("all(targets.map((t) => deliver(t)), { concurrency: 'unbounded' });"),
  },
  {
    name: "[migrate-concurrency] forEach without options keeps Effect's sequential default",
    code: withHeader('Effect.forEach(xs, f);'),
    errors: [report('autoAll')],
    output: withHeader('all(xs.map(f), { concurrency: 1 });'),
  },
  {
    name: '[migrate-concurrency] forEach with options lacking concurrency',
    code: withHeader('Effect.forEach(xs, f, { batching: true });'),
    errors: [report('autoAll')],
    output: withHeader('all(xs.map(f), { batching: true, concurrency: 1 });'),
  },
  {
    name: '[migrate-concurrency] forEach with a numeric concurrency and an index parameter',
    code: withHeader('Effect.forEach(xs, (x, i) => run(x, i), { concurrency: 4 });'),
    errors: [report('autoAll')],
    output: withHeader('all(xs.map((x, i) => run(x, i)), { concurrency: 4 });'),
  },
  {
    name: '[migrate-concurrency] forEach with discard',
    code: withHeader('Effect.forEach(xs, f, { concurrency: 2, discard: true });'),
    errors: [report('autoAll')],
    output: withHeader('map(all(xs.map(f), { concurrency: 2 }), () => undefined);'),
  },
  {
    name: '[migrate-concurrency] all over a record or tuple keeps its first argument',
    code: withHeader('Effect.all({ a, b }, { concurrency: 2 });'),
    errors: [report('autoAll')],
    output: withHeader('all({ a, b }, { concurrency: 2 });'),
  },
  {
    name: '[migrate-concurrency] all without options gets the explicit sequential default',
    code: withHeader('Effect.all([a, b]);'),
    errors: [report('autoAll')],
    output: withHeader('all([a, b], { concurrency: 1 });'),
  },
  {
    name: '[migrate-concurrency] a syntactically non-array iterable is spread',
    code: withHeader('Effect.forEach(new Set(ids), f);'),
    errors: [report('autoAll')],
    output: withHeader('all([...new Set(ids)].map(f), { concurrency: 1 });'),
  },
  {
    name: '[migrate-concurrency] race and raceAll become any',
    code: withHeader(lines('Effect.raceAll([a, b]);', 'Effect.race(a, b);', 'Effect.raceAll(xs);')),
    errors: [report('autoAny'), report('autoAny'), report('autoAny')],
    output: withHeader(lines('any([a, b]);', 'any([a, b]);', 'any(xs);')),
  },
  {
    name: '[migrate-concurrency] timeoutOrElse with a succeed fallback',
    code: withHeader(
      "Effect.timeoutOrElse(send, { duration: Duration.millis(ms), orElse: () => Effect.succeed({ status: 0, error: 'timeout' }) });",
    ),
    errors: [report('autoTimeout')],
    output: withHeader("timeout(send, ms, { orElse: () => ({ status: 0, error: 'timeout' }) });"),
  },
  {
    name: '[migrate-concurrency] timeoutOrElse with a simple string duration',
    code: withHeader(
      "Effect.timeoutOrElse(send, { duration: '5 seconds', orElse: () => Effect.succeed(null) });",
    ),
    errors: [report('autoTimeout')],
    output: withHeader('timeout(send, 5_000, { orElse: () => null });'),
  },
  {
    name: '[migrate-concurrency] timeout becomes timeout with milliseconds (the failure type gains TimeoutLimitError)',
    code: withHeader(
      lines("Effect.timeout(x, '5 seconds');", 'Effect.timeout(y, Duration.seconds(2));'),
    ),
    errors: [report('autoTimeout'), report('autoTimeout')],
    output: withHeader(lines('timeout(x, 5_000);', 'timeout(y, 2_000);')),
  },
  {
    name: '[migrate-concurrency] forkChild joined in the same body becomes a scope with an explicit exit',
    code: withHeader(
      lines(
        'const job = op()(async ({ use }) => {',
        '  const child = await use(Effect.forkChild(work));',
        '  const out = await use(Fiber.join(child));',
        '  return out;',
        '});',
      ),
    ),
    errors: [report('autoScope')],
    output: withHeader(
      lines(
        'const job = op()(async ({ use }) => {',
        '  return await use(scope(async (s) => {',
        '    const child = s.spawn(work);',
        '    const out = unwrap(await child.done);',
        '    return out;',
        "  }, { onExit: 'abort' }));",
        '});',
      ),
    ),
  },
  {
    name: '[migrate-concurrency] a join whose value is not used still rethrows, and a returned join stays a return',
    code: withHeader(
      lines(
        'const a = op()(async ({ use }) => {',
        '  const child = await use(Effect.fork(work));',
        '  await use(Fiber.join(child));',
        '});',
        'const b = op()(async ({ use }) => {',
        '  const child = await use(Effect.fork(work));',
        '  return await use(Fiber.join(child));',
        '});',
      ),
    ),
    errors: [report('autoScope'), report('autoScope')],
    output: withHeader(
      lines(
        'const a = op()(async ({ use }) => {',
        '  await use(scope(async (s) => {',
        '    const child = s.spawn(work);',
        '    unwrap(await child.done);',
        "  }, { onExit: 'abort' }));",
        '});',
        'const b = op()(async ({ use }) => {',
        '  return await use(scope(async (s) => {',
        '    const child = s.spawn(work);',
        '    return unwrap(await child.done);',
        "  }, { onExit: 'abort' }));",
        '});',
      ),
    ),
  },
  {
    name: '[migrate-concurrency] a fork interrupted in the same body',
    code: withHeader(
      lines(
        'const watcher = op()(async ({ use }) => {',
        '  const f = await use(Effect.fork(poll));',
        '  await use(step);',
        '  await use(Fiber.interrupt(f));',
        '});',
      ),
    ),
    errors: [report('autoScope')],
    output: withHeader(
      lines(
        'const watcher = op()(async ({ use }) => {',
        '  await use(scope(async (s) => {',
        '    const f = s.spawn(poll);',
        '    await use(step);',
        '    f.abort();',
        '    await f.done;',
        "  }, { onExit: 'abort' }));",
        '});',
      ),
    ),
  },
  {
    name: '[migrate-concurrency] a fork whose fiber is never used',
    code: withHeader(
      lines(
        'const server = op()(async ({ use }) => {',
        '  await use(Effect.forkChild(beat));',
        '  return await use(serve);',
        '});',
      ),
    ),
    errors: [report('autoScope')],
    output: withHeader(
      lines(
        'const server = op()(async ({ use }) => {',
        '  return await use(scope(async (s) => {',
        '    s.spawn(beat);',
        '    return await use(serve);',
        "  }, { onExit: 'abort' }));",
        '});',
      ),
    ),
  },
  {
    name: '[migrate-concurrency] explicit options are copied in their order',
    code: withHeader('Effect.forEach(xs, f, { concurrency: 4, batching: true });'),
    errors: [report('autoAll')],
    output: withHeader('all(xs.map(f), { concurrency: 4, batching: true });'),
  },
  {
    name: '[migrate-concurrency] an untyped host cannot see that the iterable is not an array',
    code: withHeader('Effect.forEach(set, f);'),
    errors: [report('autoAll')],
    output: withHeader('all(set.map(f), { concurrency: 1 });'),
  },
  {
    name: '[migrate-concurrency] timeoutOrElse whose fallback is not a succeed',
    code: withHeader('Effect.timeoutOrElse(send, { duration: 1000, orElse: () => fallbackOp });'),
    errors: [report('fallbackTimeoutFallback')],
    output: null,
  },
  {
    name: '[migrate-concurrency] a fiber that is stored, returned or passed on',
    code: withHeader(
      lines(
        'const start = op()(async ({ use }) => {',
        '  return await use(Effect.fork(job));',
        '});',
        'const register = op()(async ({ use }) => {',
        '  const f = await use(Effect.forkChild(other));',
        '  registry.set(id, f);',
        '});',
      ),
    ),
    errors: [report('fallbackFiber'), report('fallbackFiber')],
    output: null,
  },
  {
    name: '[migrate-concurrency] inherited concurrency and a result-shape option',
    code: withHeader(
      lines(
        "Effect.forEach(xs, f, { concurrency: 'inherit' });",
        "Effect.all(xs, { mode: 'either' });",
      ),
    ),
    errors: [report('fallbackConcurrency'), report('fallbackConcurrency')],
    output: null,
  },
];

runRuleCases(
  'migrate-concurrency',
  migrateConcurrencyRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

// Typed mode (ESLint with projectService only; oxlint has no type information, D-YE-01): the checker says
// the iterable is not an array, so the fix spreads it.
const typedInvalid: InvalidCase[] = [
  {
    name: '[migrate-concurrency] typed hosts spread a non-array iterable',
    code: lines(
      "import { Effect } from 'effect';",
      'declare const set: Set<string>;',
      'declare const f: (s: string) => Effect<void>;',
      'Effect.forEach(set, f);',
    ),
    errors: [report('autoAll')],
    output: lines(
      "import { Effect } from 'effect';",
      'declare const set: Set<string>;',
      'declare const f: (s: string) => Effect<void>;',
      'all([...set].map(f), { concurrency: 1 });',
    ),
  },
  {
    name: '[migrate-concurrency] typed hosts keep an array iterable as written',
    code: lines(
      "import { Effect } from 'effect';",
      'declare const xs: string[];',
      'declare const f: (s: string) => Effect<void>;',
      'Effect.forEach(xs, f);',
    ),
    errors: [report('autoAll')],
    output: lines(
      "import { Effect } from 'effect';",
      'declare const xs: string[];',
      'declare const f: (s: string) => Effect<void>;',
      'all(xs.map(f), { concurrency: 1 });',
    ),
  },
];

runRuleCases(
  'migrate-concurrency',
  migrateConcurrencyRule,
  { valid: [], invalid: typedInvalid },
  { hosts: ['eslint'], typed: true },
);
