/*
# Feature: yagni-effect/migrate-time (packages/lint, src/rules/migrate-time.ts)

Task T-773 (phase 3 re-plan; supersedes T-325/T-326/T-327 and the D-YE-21 string subset). Rule kind: migration. Mode: syntax. Fix: automatic everywhere; where the shape cannot be converted the rule still leaves valid code and reports a fallback line (no suggestion, no manual item, DL-24). Rule name in configs: `@better-effect/migrate-time`.

Targets (C-TEST fakeClock in `ai-plans/bdd/test/fake-clock.feature.md`, C-RUN in `ai-plans/bdd/core/run.feature.md`, core context `now()` / `sleep(ms)` in `ai-plans/bdd/core/clock.feature.md`): all durations are plain milliseconds (SP-06, D-21); `now()` and `sleep(ms)` are members of the op context, so a time effect outside an op body is wrapped in `op()(async ({ now, sleep }) => ...)`. A fake clock is `fakeClock({ now?, sleep: 'virtual' | 'real' })` from `@better-effect/test`, passed per run as the third argument `run(op, deps, { clock })`. Its movers are `advance(ms)` and `set(time)` and both are ASYNC: the output awaits them (decision #19 `tick` is dropped).

Rewrites:
- `Duration.millis(n)` becomes `n`; `seconds`, `minutes`, `hours`, `days`, `weeks` multiply by `1_000`, `60_000`, `3_600_000`, `86_400_000`, `604_800_000`; `Duration.zero` becomes `0`; `Duration.infinity` becomes `Infinity`; `Duration.toMillis(d)` becomes `d`. A numeric literal argument is folded (`Duration.seconds(2)` gives `2_000`); a non-trivial argument expression is parenthesised before multiplying. Nested constructors are rewritten inner-first.
- Duration strings use the full grammar of SP-06: `<number>[ ]<unit>` with the units nanos, micros, millis, seconds, minutes, hours, days, weeks (singular or plural, decimals allowed, one optional space) and the word `Infinity`. A literal in the grammar is folded to its millisecond value; sub-millisecond units give decimals. A string literal outside the grammar (a compound text such as `'1 minute 30 seconds'`, an unknown unit) and any non-literal string expression become `parseDurationMs(x)` from the generated module `src/migrated/duration.ts` (written by the CLI, which reads the whole grammar at run time and throws a `RangeError` on text it cannot read, the moment Effect's own decoder would have thrown). This rule only adds the call; the import comes from migrate-imports (D-YE-06).
- The type `Duration.Duration` becomes `number`.
- `Effect.sleep(d)` outside a generator becomes `op()(async ({ sleep }) => { await sleep(<ms>); })`; `Clock.currentTimeMillis` outside a generator becomes `op()(async ({ now }) => now())`. Inside `Effect.gen` / `Effect.fn` migrate-gen owns both (D-YE-05).
- A clock layer that pins the wall time to a constant and keeps the real sleep (a `Layer.succeed(Clock.Clock, { ...base, currentTimeMillis: <constant effect> })`, the router fixture) becomes `fakeClock({ now: <constant>, sleep: 'real' })` (DL-08, D-53 a). The constant may be written `Effect.succeed(x)`, `Effect.sync(() => x)` or `() => x`.
- `Effect.provide(program, <that clock>)` that is the first argument of an already migrated `run(...)` becomes the third argument of the run: `run(program, deps, { clock })` (migrate-run owns the run call; the option object is merged when one exists).
- `TestClock.adjust(d)` becomes `await clock.advance(ms)` and `TestClock.setTime(t)` becomes `await clock.set(t)`, where `clock` is the name of the one `fakeClock(...)` binding of the same file (inside an op body `await use(TestClock.adjust(d))` loses its `use`). Without such a binding the call stays and `fallbackClock` is reported.

Message ids and texts (what is wrong, then Fix):
- `autoDuration`: "A duration is a number of milliseconds. Fix: write the millisecond value, e.g. `5_000`."
- `autoNow`: "The ambient clock is `now()` in the op context. Fix: read `now()` instead of `Clock.currentTimeMillis`."
- `autoFakeClock`: "A pinned clock layer is a fake clock passed to the run. Fix: use `fakeClock({ now, sleep: 'real' })` and `run(op, deps, { clock })`."
- `autoClockMover`: "TestClock moves with async mover calls. Fix: `await clock.advance(ms)` or `await clock.set(time)`."
- `autoParseDuration`: "This duration text is not a plain literal in the grammar. Fix: `parseDurationMs(text)` from the generated duration helper."
- `fallbackClock`: "This clock use has no automatic rewrite. Fix: create `const clock = fakeClock({ now, sleep })` and pass `{ clock }` as the third argument of `run`."
- `pendingInner`: "The clock is provided to a runner that is not migrated yet. Fix: none needed here; `migrate-run` converts the runner first, then run this rule again."

Guide anchor `#time`. How to read this file: each scenario is a gherkin block followed by fenced `ts` blocks (source, then expected output). Unit tests are generated from this BDD description.

Background:
```gherkin
Background:
  Given the rule `@better-effect/migrate-time` is enabled at severity error
  And the file under lint is `src/sample.ts` with `Effect`, `Clock`, `Duration`, `Layer`, `TestClock` imported from effect
  And the host is any of oxlint, ESLint 10 or rslint
```

## Auto (kept from the earlier wave)

```gherkin
@rule:migrate-time @fix:auto @map:Duration.millis @D-YE-21 @pr55:src/delivery.ts:31
Scenario: Duration constructors
  Given the source below
  When the rule runs with --fix
  Then each declaration is rewritten and `Z` becomes `0`
```
```ts
const D = Duration.millis(250);
const S = Duration.seconds(n);
const Z = Duration.zero;
```
```ts
const D = 250;
const S = n * 1_000;
const Z = 0;
```

```gherkin
@rule:migrate-time @fix:auto @map:Duration.minutes @D-YE-21
Scenario: minutes and literal folding
  Given literal and identifier arguments
  When the rule runs with --fix
  Then a literal argument is folded and an identifier argument is multiplied
```
```ts
const A = Duration.minutes(2);
const B = Duration.minutes(m);
const C = Duration.seconds(5);
```
```ts
const A = 120_000;
const B = m * 60_000;
const C = 5_000;
```

```gherkin
@rule:migrate-time @fix:auto @map:Duration.seconds @D-YE-21
Scenario: a complex argument expression is parenthesised
  Given `Duration.seconds(a + b)`
  When the rule runs with --fix
  Then the argument is wrapped before the multiplication
```
```ts
const t = Duration.seconds(a + b);
```
```ts
const t = (a + b) * 1_000;
```

```gherkin
@rule:migrate-time @fix:auto @map:Duration.millis @D-YE-21 @pr55:src/delivery.ts:92
Scenario: a config-driven millis call
  Given `Duration.millis(request.timeoutMs)`
  When the rule runs with --fix
  Then it becomes the bare member expression `request.timeoutMs`
```
```ts
const limit = Duration.millis(request.timeoutMs);
```
```ts
const limit = request.timeoutMs;
```

```gherkin
@rule:migrate-time @fix:auto @map:Effect.sleep @D-YE-21
Scenario: string durations of the simple form
  Given `Effect.sleep('250 millis')` outside any generator
  When the rule runs with --fix
  Then it reports `autoDuration` and the output is the second block
```
```ts
const nap = Effect.sleep('250 millis');
```
```ts
const nap = op('nap')(async ({ sleep }) => { await sleep(250); });
```

```gherkin
@rule:migrate-time @fix:auto @map:Effect.sleep @D-YE-21
Scenario: singular and plural units
  Given `'1 second'`, `'2 minutes'` and `Duration.seconds(30)`
  When the rule runs with --fix
  Then each becomes its millisecond value
```
```ts
const a = Effect.sleep('1 second');
const b = Effect.sleep('2 minutes');
const c = Effect.sleep(Duration.seconds(30));
```
```ts
const a = op('a')(async ({ sleep }) => { await sleep(1_000); });
const b = op('b')(async ({ sleep }) => { await sleep(120_000); });
const c = op('c')(async ({ sleep }) => { await sleep(30_000); });
```

```gherkin
@rule:migrate-time @fix:auto @map:Clock.currentTimeMillis @D-YE-05
Scenario: Clock.currentTimeMillis outside a generator
  Given the source below
  When the rule runs with --fix
  Then the constant becomes an op reading `now()`, and the surrounding `Effect.map` is rewritten later by migrate-combinators
```
```ts
Effect.map(Clock.currentTimeMillis, (t) => t - s);
```
```ts
Effect.map(op('sample_L1')(async ({ now }) => now()), (t) => t - s);
```

```gherkin
@rule:migrate-time @fix:auto @map:Duration.toMillis @D-YE-21
Scenario: nested toMillis is rewritten inner-first
  Given `Duration.toMillis(Duration.seconds(2))`
  When the rule runs with --fix in pass 1
  Then the inner call is rewritten first
  And pass 2 removes `toMillis`
```
```ts
const ms = Duration.toMillis(Duration.seconds(2));
```
```ts
const ms = Duration.toMillis(2_000);
```
```ts
const ms = 2_000;
```

```gherkin
@rule:migrate-time @fix:auto @map:Duration.Duration @D-YE-21
Scenario: Duration type annotations become number
  Given parameters and return types annotated `Duration.Duration`
  When the rule runs with --fix
  Then each annotation becomes `number`
```
```ts
function wait(d: Duration.Duration): Duration.Duration { return d; }
```
```ts
function wait(d: number): number { return d; }
```

```gherkin
@rule:migrate-time @fix:auto @map:Duration.millis @D-YE-21 @pr55:src/delivery.ts:31
Scenario: a module-level delay constant
  Given `const RETRY_DELAY = Duration.millis(250)`
  When the rule runs with --fix
  Then it becomes `const RETRY_DELAY = 250` and its later uses are unchanged
```
```ts
const RETRY_DELAY = Duration.millis(250);
```
```ts
const RETRY_DELAY = 250;
```

## Auto (phase 3)

```gherkin
@rule:migrate-time @fix:auto @phase3 @SP-06 @map:Duration.hours @map:Duration.days @map:Duration.weeks
Scenario: hours, days and weeks constructors and the infinite duration
  Given literal and identifier arguments of the larger units and `Duration.infinity`
  When the rule runs with --fix
  Then literals are folded, identifiers are multiplied by the unit in milliseconds and `Duration.infinity` becomes `Infinity`
```
```ts
const H = Duration.hours(2);
const D = Duration.days(d);
const W = Duration.weeks(1);
const NEVER = Duration.infinity;
```
```ts
const H = 7_200_000;
const D = d * 86_400_000;
const W = 604_800_000;
const NEVER = Infinity;
```

```gherkin
@rule:migrate-time @fix:auto @phase3 @SP-06 @map:Effect.sleep
Scenario: every unit and decimals of the duration grammar in literal strings
  Given literal strings with the units hours, days, weeks, decimals, micros and no space before the unit
  When the rule runs with --fix
  Then each is folded to its millisecond value and sub-millisecond units give decimals
```
```ts
const a = Effect.sleep('1.5 hours');
const b = Effect.sleep('2 days');
const c = Effect.sleep('1 week');
const d = Effect.sleep('500 micros');
const e = Effect.sleep('10seconds');
```
```ts
const a = op('a')(async ({ sleep }) => { await sleep(5_400_000); });
const b = op('b')(async ({ sleep }) => { await sleep(172_800_000); });
const c = op('c')(async ({ sleep }) => { await sleep(604_800_000); });
const d = op('d')(async ({ sleep }) => { await sleep(0.5); });
const e = op('e')(async ({ sleep }) => { await sleep(10_000); });
```

```gherkin
@rule:migrate-time @fix:auto @phase3 @SP-06 @map:Effect.sleep
Scenario: the word Infinity is a duration
  Given `Effect.sleep('Infinity')`
  When the rule runs with --fix
  Then the sleep argument is `Infinity`
```
```ts
const forever = Effect.sleep('Infinity');
```
```ts
const forever = op('forever')(async ({ sleep }) => { await sleep(Infinity); });
```

```gherkin
@rule:migrate-time @fix:auto @phase3 @SP-06 @MG-01 @map:Effect.sleep
Scenario: a non-literal string duration goes through the generated parser
  Given a template literal duration
  When the rule runs with --fix
  Then it reports `autoParseDuration` and the argument is wrapped in `parseDurationMs(...)`
  And the import of `parseDurationMs` is left to migrate-imports (generated module `src/migrated/duration.ts`)
```
```ts
const nap = Effect.sleep(`${n} seconds`);
```
```ts
const nap = op('nap')(async ({ sleep }) => { await sleep(parseDurationMs(`${n} seconds`)); });
```

```gherkin
@rule:migrate-time @fix:auto @phase3 @SP-06 @map:Effect.sleep
Scenario: a compound or unsupported duration literal goes through the generated parser
  Given `'1 minute 30 seconds'` and `'1 fortnight'`, which are not `<number>[ ]<unit>`
  When the rule runs with --fix
  Then each reports `autoParseDuration` and keeps the written text inside `parseDurationMs(...)`
```
```ts
const a = Effect.sleep('1 minute 30 seconds');
const b = Effect.sleep('1 fortnight');
```
```ts
const a = op('a')(async ({ sleep }) => { await sleep(parseDurationMs('1 minute 30 seconds')); });
const b = op('b')(async ({ sleep }) => { await sleep(parseDurationMs('1 fortnight')); });
```

```gherkin
@rule:migrate-time @fix:auto @phase3 @DL-08 @D-53 @map:Clock.Clock @pr55:test/fixtures.ts:12
Scenario: a fixed-wall-time clock layer with real sleep becomes fakeClock
  Given the router fixture layer that pins `currentTimeMillis` to a constant and spreads a base clock for the rest
  When the rule runs with --fix
  Then it reports `autoFakeClock` at 2:20 and the whole `Layer.succeed(...)` call is replaced by `fakeClock({ now: NOW_MS, sleep: 'real' })`
```
```ts
const NOW_MS = Date.UTC(2026, 0, 1);
const fixedClock = Layer.succeed(Clock.Clock, { ...realClock, currentTimeMillis: Effect.succeed(NOW_MS) });
```
```ts
const NOW_MS = Date.UTC(2026, 0, 1);
const fixedClock = fakeClock({ now: NOW_MS, sleep: 'real' });
```

```gherkin
@rule:migrate-time @fix:auto @phase3 @DL-08 @D-53 @map:Clock.Clock
Scenario: the constant written as a thunk or as Effect.sync
  Given the pinned time is `() => x` in one layer and `Effect.sync(() => x)` in another
  When the rule runs with --fix
  Then both become `fakeClock({ now: x, sleep: 'real' })`
```
```ts
const a = Layer.succeed(Clock.Clock, { ...realClock, currentTimeMillis: () => T0 });
const b = Layer.succeed(Clock.Clock, { ...realClock, currentTimeMillis: Effect.sync(() => T0) });
```
```ts
const a = fakeClock({ now: T0, sleep: 'real' });
const b = fakeClock({ now: T0, sleep: 'real' });
```

```gherkin
@rule:migrate-time @fix:auto @phase3 @DL-08 @D-53 @map:Clock.Clock @map:Effect.provide
Scenario: providing the clock to a migrated run becomes a run option
  Given the clock constant of this file and a run whose first argument provides it
  When the rule runs with --fix
  Then it reports `autoFakeClock` and the provide is removed: the program is the first argument and `{ clock: fixedClock }` is the third
```
```ts
const fixedClock = fakeClock({ now: NOW_MS, sleep: 'real' });
const r = await run(Effect.provide(program, fixedClock), {});
```
```ts
const fixedClock = fakeClock({ now: NOW_MS, sleep: 'real' });
const r = await run(program, {}, { clock: fixedClock });
```

```gherkin
@rule:migrate-time @fix:auto @phase3 @DL-08 @D-53 @map:Clock.Clock @map:Effect.provide
Scenario: an existing run options object gets the clock added
  Given the run already passes `{ signal }`
  When the rule runs with --fix
  Then `clock` is added to the same object literal
```
```ts
const fixedClock = fakeClock({ now: NOW_MS, sleep: 'real' });
const r = await run(Effect.provide(program, fixedClock), {}, { signal });
```
```ts
const fixedClock = fakeClock({ now: NOW_MS, sleep: 'real' });
const r = await run(program, {}, { signal, clock: fixedClock });
```

```gherkin
@rule:migrate-time @fix:auto @phase3 @D-53 @MG-19 @map:TestClock.adjust @map:TestClock.setTime
Scenario: TestClock members become awaited mover calls on the file's fake clock
  Given a file with exactly one `fakeClock(...)` binding named `clock` and TestClock calls in an op body (after migrate-gen)
  When the rule runs with --fix
  Then `await use(TestClock.adjust(1000))` becomes `await clock.advance(1000)` and `await use(TestClock.setTime(t))` becomes `await clock.set(t)`
  And a duration string is folded, and the `use` wrapper is gone (`use` stays destructured only when still used)
  And it reports `autoClockMover` for each call
```
```ts
const clock = fakeClock({ now: NOW_MS });
const t = op()(async ({ use }) => {
  await use(TestClock.adjust(1000));
  await use(TestClock.adjust('2 seconds'));
  await use(TestClock.setTime(NOW_MS));
});
```
```ts
const clock = fakeClock({ now: NOW_MS });
const t = op()(async () => {
  await clock.advance(1000);
  await clock.advance(2_000);
  await clock.set(NOW_MS);
});
```


```gherkin
@rule:migrate-time @fix:auto @phase3 @DL-08 @D-53 @T-876 @map:TestClock.layer @e2e:e2e-sample/test/sample.test.ts:22
Scenario: TestClock.layer() becomes a virtual fake clock
  Given `const clock = TestClock.layer();`
  When the rule runs with --fix
  Then it reports `autoFakeClock` at 2:15 and the call becomes `fakeClock({ sleep: 'virtual' })` (the default start is 0, like the test clock)
```
```ts
const clock = TestClock.layer();
```
```ts
const clock = fakeClock({ sleep: 'virtual' });
```

```gherkin
@rule:migrate-time @fix:auto @phase3 @DL-08 @D-53 @T-876 @map:TestClock.layer @map:Effect.provide @e2e:e2e-sample/test/sample.test.ts:94
Scenario: a TestClock.layer provided to a migrated run becomes the run clock
  Given `const clock = TestClock.layer()` and `run(Effect.provide(program, clock), {})`
  When the rule runs with --fix
  Then it reports `autoFakeClock` for the constructor and for the provide
  And the program is the first argument of the run and `{ clock }` is the third (the clock is never handed to `run` as deps)
```
```ts
const clock = TestClock.layer();
const r = await run(Effect.provide(program, clock), {});
```
```ts
const clock = fakeClock({ sleep: 'virtual' });
const r = await run(program, {}, { clock });
```

```gherkin
@rule:migrate-time @fix:auto @T-1315 @DL-08 @D-53 @map:Clock.Clock @pr55:test/fixtures.ts:62
Scenario: a derived clock layer that pins the wall time becomes fakeClock
  Given `Layer.effect(Clock.Clock, Effect.map(Clock.Clock, (real) => ({ ... })))` in a helper `(nowMs) => ...`, where `currentTimeMillisUnsafe` and `currentTimeMillis` both pin `nowMs`, the nanosecond members derive from it and `monotonicTimeNanosUnsafe`, `monotonicTimeNanos` and `sleep` only delegate to `real`
  When the rule runs with --fix
  Then it reports `autoFakeClock` once at the `Layer.effect(` call, the whole call is replaced by `fakeClock({ now: nowMs, sleep: 'real' })` and the `Clock.Clock` references inside it report nothing
```
```ts
const fixedClock = (nowMs: number) => Layer.effect(Clock.Clock, Effect.map(Clock.Clock, (real) => ({
  currentTimeMillisUnsafe: () => nowMs,
  currentTimeMillis: Effect.succeed(nowMs),
  currentTimeNanosUnsafe: () => BigInt(nowMs) * 1_000_000n,
  currentTimeNanos: Effect.succeed(BigInt(nowMs) * 1_000_000n),
  monotonicTimeNanosUnsafe: () => real.monotonicTimeNanosUnsafe(),
  monotonicTimeNanos: real.monotonicTimeNanos,
  sleep: (duration) => real.sleep(duration),
})));
```
```ts
const fixedClock = (nowMs: number) => fakeClock({ now: nowMs, sleep: 'real' });
```

```gherkin
@rule:migrate-time @fix:auto @T-1315 @DL-08 @D-53 @map:Clock.Clock
Scenario: the pinned time already written as a migrated op or only as the unsafe thunk
  Given the same layer where `currentTimeMillis` is `op('currentTimeMillis')(async () => nowMs)` (another rule ran first), and a second layer that pins only `currentTimeMillisUnsafe`
  When the rule runs with --fix
  Then both become `fakeClock({ now: nowMs, sleep: 'real' })`
```
```ts
const a = (nowMs: number) => Layer.effect(Clock.Clock, Effect.map(Clock.Clock, (real) => ({ currentTimeMillisUnsafe: () => nowMs, currentTimeMillis: op('currentTimeMillis')(async () => nowMs), sleep: real.sleep })));
const b = (nowMs: number) => Layer.effect(Clock.Clock, Effect.map(Clock.Clock, (real) => ({ currentTimeMillisUnsafe: () => nowMs, sleep: real.sleep })));
```
```ts
const a = (nowMs: number) => fakeClock({ now: nowMs, sleep: 'real' });
const b = (nowMs: number) => fakeClock({ now: nowMs, sleep: 'real' });
```

```gherkin
@rule:migrate-time @fix:auto @T-1315
Scenario: the output of the derived clock rewrite is stable
  Given `const clock = (nowMs: number) => fakeClock({ now: nowMs, sleep: 'real' });`
  When the rule runs
  Then it reports nothing
```

```gherkin
@rule:migrate-time @fix:none @T-1315 @DL-24 @map:Clock.Clock
Scenario: a derived clock layer that is not a plain pin
  Given the same layer shape where the wall time is read from `Date.now()`, or the two pinned members differ, or `sleep` does not delegate to `real`, or a member is unknown, or the mapper returns a spread
  When the rule runs with --fix
  Then it reports `fallbackClock` once at the `Layer.effect(` call and the text does not change
```

```gherkin
@rule:migrate-time @fix:none @T-1315 @DL-24 @map:Clock.Clock
Scenario: Effect.map over the clock outside a layer keeps its per-reference fallback
  Given `Effect.map(Clock.Clock, (real) => real)` that is not the second argument of `Layer.effect`
  When the rule runs
  Then it reports `fallbackClock` at the `Clock.Clock` reference
```
```ts
const probe = Effect.map(Clock.Clock, (real) => real);
```

## Fallback reports (code stays valid)

```gherkin
@rule:migrate-time @fix:none @phase3 @DL-24 @map:Clock.Clock
Scenario: a clock implementation that is not a pinned constant
  Given a clock layer whose `currentTimeMillis` reads another source
  When the rule runs with --fix
  Then it reports `fallbackClock` at 1:16 and the text does not change
```
```ts
const skewed = Layer.succeed(Clock.Clock, { ...realClock, currentTimeMillis: Effect.sync(() => Date.now() + skew) });
```

```gherkin
@rule:migrate-time @fix:none @phase3 @DL-24 @map:TestClock.adjust
Scenario: TestClock with no fake clock binding in the file
  Given `TestClock.adjust(1000)` and no `fakeClock(...)` binding in the file
  When the rule runs with --fix
  Then it reports `fallbackClock` and the text does not change
```
```ts
await use(TestClock.adjust(1000));
```

```gherkin
@rule:migrate-time @fix:none @phase3 @DL-24 @map:TestClock.adjust
Scenario: TestClock with two fake clock bindings is ambiguous
  Given two `fakeClock(...)` bindings in the file
  When the rule runs with --fix
  Then it reports `fallbackClock` and the text does not change
```
```ts
const a = fakeClock();
const b = fakeClock();
await use(TestClock.adjust(1000));
```

```gherkin
@rule:migrate-time @fix:none @phase3 @DL-08 @map:Effect.provide
Scenario: the clock is provided to a runner that is not migrated yet
  Given `Effect.runPromise(Effect.provide(program, fixedClock))`
  When the rule runs with --fix
  Then it reports `pendingInner` and changes nothing (migrate-run converts the runner first, then this rule moves the clock)
```
```ts
const fixedClock = fakeClock({ now: NOW_MS, sleep: 'real' });
const v = await Effect.runPromise(Effect.provide(program, fixedClock));
```

## Valid, idempotency, host parity

```gherkin
@rule:migrate-time @fix:none @D-YE-05
Scenario: inside a generator the generator rule owns Clock.currentTimeMillis
  Given `yield* Clock.currentTimeMillis` inside `Effect.gen`
  When the rule runs
  Then there is no report from migrate-time (no double report)
```
```ts
Effect.gen(function* () { const t = yield* Clock.currentTimeMillis; return t; });
```

```gherkin
@rule:migrate-time @fix:none @D-YE-05
Scenario: already migrated
  Given `const D = 250` and an op reading `now()`
  When the rule runs
  Then it reports 0 diagnostics
```
```ts
const D = 250;
const t = op()(async ({ now }) => now());
```

```gherkin
@rule:migrate-time @fix:none @D-YE-21
Scenario: a Duration helper from another library
  Given `Duration` is imported from a package other than effect
  When the rule runs
  Then there is no report
```
```ts
import { Duration } from 'luxon';
const d = Duration.fromMillis(250);
```

```gherkin
@rule:migrate-time @fix:none @phase3 @D-53
Scenario: a fake clock that is already a fakeClock call
  Given `fakeClock({ now: NOW_MS, sleep: 'real' })` and a string that is not passed to a sleep
  When the rule runs
  Then there is no report
```
```ts
const clock = fakeClock({ now: NOW_MS, sleep: 'real' });
const label = '5 seconds';
```

```gherkin
@rule:migrate-time @fix:none @D-YE-05
Scenario: Idempotent second pass
  Given the output of every auto scenario above
  When the rule runs with --fix a second time
  Then it reports 0 diagnostics and the text does not change
```

```gherkin
@rule:migrate-time @fix:auto @D-YE-01
Scenario Outline: Same output in oxlint, ESLint and rslint
  Given the source `const S = Duration.seconds(n)`
  When the rule runs with --fix in <host>
  Then the output is `const S = n * 1_000` byte for byte
  Examples:
    | host   |
    | oxlint |
    | eslint |
    | rslint |
```

## Gap scenarios from the e2e re-run #3 (T-889)

```gherkin
@rule:migrate-time @fix:auto @phase3 @DL-08 @D-53 @T-889 @map:TestClock.layer @e2e:e2e-sample/test/sample.test.ts:2
Scenario: TestClock imported from effect/testing is recognised
  Given `import { TestClock } from 'effect/testing';` (the real home of the test clock in Effect 4) and `const clock = TestClock.layer();`
  When the rule runs with --fix
  Then it reports `autoFakeClock` at 2:15 and the call becomes `fakeClock({ sleep: 'virtual' })`, exactly as for a TestClock imported from `effect`
  And the same holds for `Effect.provide(program, clock)` as the first argument of a migrated run, which becomes `run(program, {}, { clock })`
```
```ts
import { TestClock } from 'effect/testing';
const clock = TestClock.layer();
```
```ts
import { TestClock } from 'effect/testing';
const clock = fakeClock({ sleep: 'virtual' });
```
```ts
import { TestClock } from 'effect/testing';
const clock = TestClock.layer();
const r = await run(Effect.provide(program, clock), {});
```
```ts
import { TestClock } from 'effect/testing';
const clock = fakeClock({ sleep: 'virtual' });
const r = await run(program, {}, { clock });
```

## Named ops (SP-15, DL-50, DV-37, T-1030d)

Every op this rule writes is named where it is defined, in its final SP-15 form, `op<Spec>('name')(async (ctx) => …)`: the name is the string argument of `op` and the body stays an arrow. The name is, in order: the string of a `withSpan('name')` wrapped around the whole call, the const the op is initialised to, the const that holds the arrow function whose body is the op, the property key the op is the value of; otherwise the fallback site name `<file stem>_L<line>`. A name that the body already mentions as an identifier gets the suffix `Op`. A body that uses `this` or `arguments` stays an arrow and is named like any other op. Naming is shared with migrate-combinators (`kit/op-naming.ts`).

```gherkin
@rule:migrate-time @fix:auto @SP-15 @DL-50 @DV-37 @map:Effect.sleep
Scenario: an op that is a property value is named by its key
  Given `Effect.sleep('1 second')` as the value of the property `pause`
  When the rule runs with --fix
  Then the op is named `'pause'`
```
```ts
const api = { pause: Effect.sleep('1 second') };
```
```ts
const api = { pause: op('pause')(async ({ sleep }) => { await sleep(1_000); }) };
```

```gherkin
@rule:migrate-time @fix:auto @SP-15 @DL-50 @DV-37 @map:Effect.sleep
Scenario: an op returned by a named arrow takes the arrow's name
  Given `const wait = () => Effect.sleep('1 second')`
  When the rule runs with --fix
  Then the op is named `'wait'`
```
```ts
const wait = () => Effect.sleep('1 second');
```
```ts
const wait = () => op('wait')(async ({ sleep }) => { await sleep(1_000); });
```

```gherkin
@rule:migrate-time @fix:auto @SP-15 @DL-50 @DV-37 @map:Clock.currentTimeMillis
Scenario: an op with no binding gets the fallback site name
  Given `Clock.currentTimeMillis` passed as an argument in `src/sample.ts` on line 2
  When the rule runs with --fix
  Then the op is named `'sample_L2'`
```
```ts
run(Clock.currentTimeMillis);
```
```ts
run(op('sample_L2')(async ({ now }) => now()));
```

```gherkin
@rule:migrate-time @fix:auto @SP-15 @DL-50 @DV-37 @map:Clock.currentTimeMillis
Scenario: a binding named like a context member gets a suffixed name
  Given `const now = Clock.currentTimeMillis`
  When the rule runs with --fix
  Then the op is named `'nowOp'`, so the context `now` is not shadowed
```
```ts
const now = Clock.currentTimeMillis;
```
```ts
const now = op('nowOp')(async ({ now }) => now());
```

```gherkin
@rule:migrate-time @fix:auto @SP-15 @DL-50 @DV-37 @map:Effect.sleep
Scenario: a body that uses this stays an arrow and is named
  Given `Effect.sleep(Duration.millis(this.delay))`, whose body would change meaning as a function expression
  When the rule runs with --fix
  Then the op keeps `async ({ sleep }) =>`
```
```ts
const nap = Effect.sleep(Duration.millis(this.delay));
```
```ts
const nap = op('nap')(async ({ sleep }) => { await sleep(this.delay); });
```

```gherkin
@rule:migrate-time @SP-15 @DL-50 @DV-37
Scenario: an already named op is left alone
  Given `const nap = op('nap')(async ({ sleep }) => { await sleep(250); })`
  When the rule runs
  Then it reports nothing
```
```ts
const nap = op('nap')(async ({ sleep }) => { await sleep(250); });
```

```gherkin
@rule:migrate-time @fix:auto @T-1201 @DL-58 @PC-118 @map:TestClock.setTime
Scenario: setTime with a constant Date becomes the epoch-millisecond number
  Given a file with one `fakeClock(...)` binding named `clock` and `await use(TestClock.setTime(new Date('2024-01-01T00:00:00Z')))` in an op body
  When the rule runs with --fix
  Then the call becomes `await clock.set(1704067200000)`
  And it reports `autoClockMover`
```
```ts
const clock = fakeClock({ now: NOW_MS });
const t = op()(async ({ use }) => {
  await use(TestClock.setTime(new Date('2024-01-01T00:00:00Z')));
});
```
```ts
const clock = fakeClock({ now: NOW_MS });
const t = op()(async () => {
  await clock.set(1704067200000);
});
```

```gherkin
@rule:migrate-time @fix:auto @T-1201 @DL-58 @PC-118 @map:TestClock.setTime
Scenario: setTime with a computed Date reads its epoch milliseconds
  Given `await use(TestClock.setTime(new Date(start + 1000)))` and a one-argument `new Date(0)`
  When the rule runs with --fix
  Then the computed Date becomes `new Date(start + 1000).getTime()` and `new Date(0)` becomes `0`
```
```ts
const clock = fakeClock({ now: NOW_MS });
const t = op()(async ({ use }) => {
  await use(TestClock.setTime(new Date(start + 1000)));
  await use(TestClock.setTime(new Date(0)));
});
```
```ts
const clock = fakeClock({ now: NOW_MS });
const t = op()(async () => {
  await clock.set(new Date(start + 1000).getTime());
  await clock.set(0);
});
```

```gherkin
@rule:migrate-time @fix:auto @T-1201 @DL-58 @PC-118 @map:TestClock.setTime
Scenario: an unreadable date text keeps the Date so the run still fails the way Effect would
  Given `await use(TestClock.setTime(new Date('nope')))`
  When the rule runs with --fix
  Then the call becomes `await clock.set(new Date('nope').getTime())` (NaN, which `set` rejects with RangeError)
```
```ts
const clock = fakeClock({ now: NOW_MS });
const t = op()(async ({ use }) => {
  await use(TestClock.setTime(new Date('nope')));
});
```
```ts
const clock = fakeClock({ now: NOW_MS });
const t = op()(async () => {
  await clock.set(new Date('nope').getTime());
});
```

```gherkin
@rule:migrate-time @fix:auto @T-1201 @DL-58 @PC-118 @map:TestClock.setTime
Scenario: setTime with a number or a name is left as written
  Given `await use(TestClock.setTime(NOW_MS + 5))`
  When the rule runs with --fix
  Then the call becomes `await clock.set(NOW_MS + 5)` with no `.getTime()`
```
```ts
const clock = fakeClock({ now: NOW_MS });
const t = op()(async ({ use }) => {
  await use(TestClock.setTime(NOW_MS + 5));
});
```
```ts
const clock = fakeClock({ now: NOW_MS });
const t = op()(async () => {
  await clock.set(NOW_MS + 5);
});
```

Unit tests are generated from this BDD description.
*/

import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report, reportAt } from '../support/cases.ts';
import { migrateTimeRule } from '../../src/rules/migrate-time.ts';

// The scenarios omit imports; the Background lists what is imported from effect. This header is prepended to
// code and output of the cases that need it (reports then sit one line lower). Imports are not edited by the
// rule (D-YE-06), so the header is identical in the output.
const HEADER = "import { Clock, Duration, Effect, Layer, TestClock } from 'effect';\n";
const withHeader = (code: string): string => `${HEADER}${code}`;
const lines = (...rows: string[]): string => rows.join('\n');

const derivedClock = (...members: string[]): string =>
  lines(
    'const fixedClock = (nowMs: number) =>',
    '  Layer.effect(',
    '    Clock.Clock,',
    '    Effect.map(Clock.Clock, (real) => ({',
    ...members.map((member) => `      ${member},`),
    '    })),',
    '  );',
  );

const ROUTER_MEMBERS = [
  'currentTimeMillisUnsafe: () => nowMs',
  'currentTimeMillis: Effect.succeed(nowMs)',
  'currentTimeNanosUnsafe: () => BigInt(nowMs) * 1_000_000n',
  'currentTimeNanos: Effect.succeed(BigInt(nowMs) * 1_000_000n)',
  'monotonicTimeNanosUnsafe: () => real.monotonicTimeNanosUnsafe()',
  'monotonicTimeNanos: real.monotonicTimeNanos',
  'sleep: (duration) => real.sleep(duration)',
];

const FAKE_REAL = lines(
  'const fixedClock = (nowMs: number) =>',
  "  fakeClock({ now: nowMs, sleep: 'real' });",
);

const derivedFallback = (name: string, ...members: string[]): InvalidCase => {
  const code = withHeader(derivedClock(...members));
  return {
    name: `[migrate-time] [T-1315] a derived clock layer that is not a plain pin: ${name}`,
    code,
    errors: [reportAt('fallbackClock', 3, 3)],
    output: null,
  };
};

const valid: ValidCase[] = [
  {
    name: '[migrate-time] an already named op is left alone',
    code: withHeader("const nap = op('nap')(async ({ sleep }) => { await sleep(250); });"),
  },
  {
    name: '[migrate-time] inside a generator the generator rule owns Clock.currentTimeMillis',
    code: withHeader(
      'Effect.gen(function* () { const t = yield* Clock.currentTimeMillis; return t; });',
    ),
  },
  {
    name: '[migrate-time] already migrated',
    code: withHeader(lines('const D = 250;', 'const t = op()(async ({ now }) => now());')),
  },
  {
    name: '[migrate-time] a Duration helper from another library',
    code: lines("import { Duration } from 'luxon';", 'const d = Duration.fromMillis(250);'),
  },
  {
    name: '[migrate-time] a fake clock that is already a fakeClock call',
    code: withHeader(
      lines(
        "const clock = fakeClock({ now: NOW_MS, sleep: 'real' });",
        "const label = '5 seconds';",
      ),
    ),
  },
  {
    name: '[migrate-time] [T-1315] the derived clock rewrite is stable',
    code: withHeader("const clock = (nowMs: number) => fakeClock({ now: nowMs, sleep: 'real' });"),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[migrate-time] an op that is a property value is named by its key',
    code: withHeader("const api = { pause: Effect.sleep('1 second') };"),
    errors: [report('autoDuration')],
    output: withHeader(
      "const api = { pause: op('pause')(async ({ sleep }) => { await sleep(1_000); }) };",
    ),
  },
  {
    name: '[migrate-time] an op returned by a named arrow takes the arrow name',
    code: withHeader("const wait = () => Effect.sleep('1 second');"),
    errors: [report('autoDuration')],
    output: withHeader(
      "const wait = () => op('wait')(async ({ sleep }) => { await sleep(1_000); });",
    ),
  },
  {
    name: '[migrate-time] an op with no binding gets the fallback site name',
    filename: 'src/sample.ts',
    code: withHeader('run(Clock.currentTimeMillis);'),
    errors: [report('autoNow')],
    output: withHeader("run(op('sample_L2')(async ({ now }) => now()));"),
  },
  {
    name: '[migrate-time] a binding named like a context member gets a suffixed name',
    code: withHeader('const now = Clock.currentTimeMillis;'),
    errors: [report('autoNow')],
    output: withHeader("const now = op('nowOp')(async ({ now }) => now());"),
  },
  {
    name: '[migrate-time] a body that uses this stays an arrow and is named',
    code: withHeader('const nap = Effect.sleep(Duration.millis(this.delay));'),
    errors: [report('autoDuration')],
    output: withHeader("const nap = op('nap')(async ({ sleep }) => { await sleep(this.delay); });"),
  },
  {
    name: '[migrate-time] Duration constructors',
    code: withHeader(
      lines(
        'const D = Duration.millis(250);',
        'const S = Duration.seconds(n);',
        'const Z = Duration.zero;',
      ),
    ),
    errors: [report('autoDuration'), report('autoDuration'), report('autoDuration')],
    output: withHeader(lines('const D = 250;', 'const S = n * 1_000;', 'const Z = 0;')),
  },
  {
    name: '[migrate-time] minutes and literal folding',
    code: withHeader(
      lines(
        'const A = Duration.minutes(2);',
        'const B = Duration.minutes(m);',
        'const C = Duration.seconds(5);',
      ),
    ),
    errors: [report('autoDuration'), report('autoDuration'), report('autoDuration')],
    output: withHeader(lines('const A = 120_000;', 'const B = m * 60_000;', 'const C = 5_000;')),
  },
  {
    name: '[migrate-time] a complex argument expression is parenthesised',
    code: withHeader('const t = Duration.seconds(a + b);'),
    errors: [report('autoDuration')],
    output: withHeader('const t = (a + b) * 1_000;'),
  },
  {
    name: '[migrate-time] a config-driven millis call',
    code: withHeader('const limit = Duration.millis(request.timeoutMs);'),
    errors: [report('autoDuration')],
    output: withHeader('const limit = request.timeoutMs;'),
  },
  {
    name: '[migrate-time] string durations of the simple form',
    code: withHeader("const nap = Effect.sleep('250 millis');"),
    errors: [report('autoDuration')],
    output: withHeader("const nap = op('nap')(async ({ sleep }) => { await sleep(250); });"),
  },
  {
    name: '[migrate-time] singular and plural units',
    code: withHeader(
      lines(
        "const a = Effect.sleep('1 second');",
        "const b = Effect.sleep('2 minutes');",
        'const c = Effect.sleep(Duration.seconds(30));',
      ),
    ),
    errors: [report('autoDuration'), report('autoDuration'), report('autoDuration')],
    output: withHeader(
      lines(
        "const a = op('a')(async ({ sleep }) => { await sleep(1_000); });",
        "const b = op('b')(async ({ sleep }) => { await sleep(120_000); });",
        "const c = op('c')(async ({ sleep }) => { await sleep(30_000); });",
      ),
    ),
  },
  {
    name: '[migrate-time] Clock.currentTimeMillis outside a generator',
    filename: 'src/sample.ts',
    code: withHeader('Effect.map(Clock.currentTimeMillis, (t) => t - s);'),
    errors: [report('autoNow')],
    output: withHeader("Effect.map(op('sample_L2')(async ({ now }) => now()), (t) => t - s);"),
  },
  {
    name: '[migrate-time] nested toMillis is rewritten inner-first (pass 1)',
    code: withHeader('const ms = Duration.toMillis(Duration.seconds(2));'),
    errors: [report('autoDuration'), report('autoDuration')],
    output: withHeader('const ms = Duration.toMillis(2_000);'),
    followUp: true,
  },
  {
    name: '[migrate-time] nested toMillis is rewritten inner-first (pass 2)',
    code: withHeader('const ms = Duration.toMillis(2_000);'),
    errors: [report('autoDuration')],
    output: withHeader('const ms = 2_000;'),
  },
  {
    name: '[migrate-time] Duration type annotations become number',
    code: withHeader('function wait(d: Duration.Duration): Duration.Duration { return d; }'),
    errors: [report('autoDuration'), report('autoDuration')],
    output: withHeader('function wait(d: number): number { return d; }'),
  },
  {
    name: '[migrate-time] a module-level delay constant',
    code: withHeader('const RETRY_DELAY = Duration.millis(250);'),
    errors: [report('autoDuration')],
    output: withHeader('const RETRY_DELAY = 250;'),
  },
  {
    name: '[migrate-time] hours, days and weeks constructors and the infinite duration',
    code: withHeader(
      lines(
        'const H = Duration.hours(2);',
        'const D = Duration.days(d);',
        'const W = Duration.weeks(1);',
        'const NEVER = Duration.infinity;',
      ),
    ),
    errors: [
      report('autoDuration'),
      report('autoDuration'),
      report('autoDuration'),
      report('autoDuration'),
    ],
    output: withHeader(
      lines(
        'const H = 7_200_000;',
        'const D = d * 86_400_000;',
        'const W = 604_800_000;',
        'const NEVER = Infinity;',
      ),
    ),
  },
  {
    name: '[migrate-time] every unit and decimals of the duration grammar in literal strings',
    code: withHeader(
      lines(
        "const a = Effect.sleep('1.5 hours');",
        "const b = Effect.sleep('2 days');",
        "const c = Effect.sleep('1 week');",
        "const d = Effect.sleep('500 micros');",
        "const e = Effect.sleep('10seconds');",
      ),
    ),
    errors: [
      report('autoDuration'),
      report('autoDuration'),
      report('autoDuration'),
      report('autoDuration'),
      report('autoDuration'),
    ],
    output: withHeader(
      lines(
        "const a = op('a')(async ({ sleep }) => { await sleep(5_400_000); });",
        "const b = op('b')(async ({ sleep }) => { await sleep(172_800_000); });",
        "const c = op('c')(async ({ sleep }) => { await sleep(604_800_000); });",
        "const d = op('d')(async ({ sleep }) => { await sleep(0.5); });",
        "const e = op('e')(async ({ sleep }) => { await sleep(10_000); });",
      ),
    ),
  },
  {
    name: '[migrate-time] the word Infinity is a duration',
    code: withHeader("const forever = Effect.sleep('Infinity');"),
    errors: [report('autoDuration')],
    output: withHeader(
      "const forever = op('forever')(async ({ sleep }) => { await sleep(Infinity); });",
    ),
  },
  {
    name: '[migrate-time] a non-literal string duration goes through the generated parser',
    code: withHeader('const nap = Effect.sleep(`${n} seconds`);'),
    errors: [report('autoParseDuration')],
    output: withHeader(
      "const nap = op('nap')(async ({ sleep }) => { await sleep(parseDurationMs(`${n} seconds`)); });",
    ),
  },
  {
    name: '[migrate-time] a compound or unsupported duration literal goes through the generated parser',
    code: withHeader(
      lines(
        "const a = Effect.sleep('1 minute 30 seconds');",
        "const b = Effect.sleep('1 fortnight');",
      ),
    ),
    errors: [report('autoParseDuration'), report('autoParseDuration')],
    output: withHeader(
      lines(
        "const a = op('a')(async ({ sleep }) => { await sleep(parseDurationMs('1 minute 30 seconds')); });",
        "const b = op('b')(async ({ sleep }) => { await sleep(parseDurationMs('1 fortnight')); });",
      ),
    ),
  },
  {
    name: '[migrate-time] a fixed-wall-time clock layer with real sleep becomes fakeClock',
    code: withHeader(
      lines(
        'const NOW_MS = Date.UTC(2026, 0, 1);',
        'const fixedClock = Layer.succeed(Clock.Clock, { ...realClock, currentTimeMillis: Effect.succeed(NOW_MS) });',
      ),
    ),
    errors: [reportAt('autoFakeClock', 3, 20)],
    output: withHeader(
      lines(
        'const NOW_MS = Date.UTC(2026, 0, 1);',
        "const fixedClock = fakeClock({ now: NOW_MS, sleep: 'real' });",
      ),
    ),
  },
  {
    name: '[migrate-time] the constant written as a thunk or as Effect.sync',
    code: withHeader(
      lines(
        'const a = Layer.succeed(Clock.Clock, { ...realClock, currentTimeMillis: () => T0 });',
        'const b = Layer.succeed(Clock.Clock, { ...realClock, currentTimeMillis: Effect.sync(() => T0) });',
      ),
    ),
    errors: [report('autoFakeClock'), report('autoFakeClock')],
    output: withHeader(
      lines(
        "const a = fakeClock({ now: T0, sleep: 'real' });",
        "const b = fakeClock({ now: T0, sleep: 'real' });",
      ),
    ),
  },
  {
    name: '[migrate-time] providing the clock to a migrated run becomes a run option',
    code: withHeader(
      lines(
        "const fixedClock = fakeClock({ now: NOW_MS, sleep: 'real' });",
        'const r = await run(Effect.provide(program, fixedClock), {});',
      ),
    ),
    errors: [report('autoFakeClock')],
    output: withHeader(
      lines(
        "const fixedClock = fakeClock({ now: NOW_MS, sleep: 'real' });",
        'const r = await run(program, {}, { clock: fixedClock });',
      ),
    ),
  },
  {
    name: '[migrate-time] an existing run options object gets the clock added',
    code: withHeader(
      lines(
        "const fixedClock = fakeClock({ now: NOW_MS, sleep: 'real' });",
        'const r = await run(Effect.provide(program, fixedClock), {}, { signal });',
      ),
    ),
    errors: [report('autoFakeClock')],
    output: withHeader(
      lines(
        "const fixedClock = fakeClock({ now: NOW_MS, sleep: 'real' });",
        'const r = await run(program, {}, { signal, clock: fixedClock });',
      ),
    ),
  },
  {
    name: "[migrate-time] TestClock members become awaited mover calls on the file's fake clock",
    code: withHeader(
      lines(
        'const clock = fakeClock({ now: NOW_MS });',
        'const t = op()(async ({ use }) => {',
        '  await use(TestClock.adjust(1000));',
        "  await use(TestClock.adjust('2 seconds'));",
        '  await use(TestClock.setTime(NOW_MS));',
        '});',
      ),
    ),
    errors: [report('autoClockMover'), report('autoClockMover'), report('autoClockMover')],
    output: withHeader(
      lines(
        'const clock = fakeClock({ now: NOW_MS });',
        'const t = op()(async () => {',
        '  await clock.advance(1000);',
        '  await clock.advance(2_000);',
        '  await clock.set(NOW_MS);',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-time] setTime with a constant Date becomes the epoch-millisecond number',
    code: withHeader(
      lines(
        'const clock = fakeClock({ now: NOW_MS });',
        'const t = op()(async ({ use }) => {',
        "  await use(TestClock.setTime(new Date('2024-01-01T00:00:00Z')));",
        '});',
      ),
    ),
    errors: [report('autoClockMover')],
    output: withHeader(
      lines(
        'const clock = fakeClock({ now: NOW_MS });',
        'const t = op()(async () => {',
        '  await clock.set(1704067200000);',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-time] setTime with a computed Date reads its epoch milliseconds',
    code: withHeader(
      lines(
        'const clock = fakeClock({ now: NOW_MS });',
        'const t = op()(async ({ use }) => {',
        '  await use(TestClock.setTime(new Date(start + 1000)));',
        '  await use(TestClock.setTime(new Date(0)));',
        '});',
      ),
    ),
    errors: [report('autoClockMover'), report('autoClockMover')],
    output: withHeader(
      lines(
        'const clock = fakeClock({ now: NOW_MS });',
        'const t = op()(async () => {',
        '  await clock.set(new Date(start + 1000).getTime());',
        '  await clock.set(0);',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-time] an unreadable date text keeps the Date so the run still fails the way Effect would',
    code: withHeader(
      lines(
        'const clock = fakeClock({ now: NOW_MS });',
        'const t = op()(async ({ use }) => {',
        "  await use(TestClock.setTime(new Date('nope')));",
        '});',
      ),
    ),
    errors: [report('autoClockMover')],
    output: withHeader(
      lines(
        'const clock = fakeClock({ now: NOW_MS });',
        'const t = op()(async () => {',
        "  await clock.set(new Date('nope').getTime());",
        '});',
      ),
    ),
  },
  {
    name: '[migrate-time] setTime with a number or a name is left as written',
    code: withHeader(
      lines(
        'const clock = fakeClock({ now: NOW_MS });',
        'const t = op()(async ({ use }) => {',
        '  await use(TestClock.setTime(NOW_MS + 5));',
        '});',
      ),
    ),
    errors: [report('autoClockMover')],
    output: withHeader(
      lines(
        'const clock = fakeClock({ now: NOW_MS });',
        'const t = op()(async () => {',
        '  await clock.set(NOW_MS + 5);',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-time] a clock implementation that is not a pinned constant',
    code: withHeader(
      'const skewed = Layer.succeed(Clock.Clock, { ...realClock, currentTimeMillis: Effect.sync(() => Date.now() + skew) });',
    ),
    errors: [reportAt('fallbackClock', 2, 16)],
    output: null,
  },
  {
    name: '[migrate-time] TestClock with no fake clock binding in the file',
    code: withHeader('await use(TestClock.adjust(1000));'),
    errors: [report('fallbackClock')],
    output: null,
  },
  {
    name: '[migrate-time] TestClock with two fake clock bindings is ambiguous',
    code: withHeader(
      lines(
        'const a = fakeClock();',
        'const b = fakeClock();',
        'await use(TestClock.adjust(1000));',
      ),
    ),
    errors: [report('fallbackClock')],
    output: null,
  },
  {
    name: '[migrate-time] the clock is provided to a runner that is not migrated yet',
    code: withHeader(
      lines(
        "const fixedClock = fakeClock({ now: NOW_MS, sleep: 'real' });",
        'const v = await Effect.runPromise(Effect.provide(program, fixedClock));',
      ),
    ),
    errors: [report('pendingInner')],
    output: null,
  },
  {
    name: '[migrate-time] TestClock.layer() becomes a virtual fake clock',
    code: withHeader('const clock = TestClock.layer();'),
    errors: [reportAt('autoFakeClock', 2, 15)],
    output: withHeader("const clock = fakeClock({ sleep: 'virtual' });"),
  },
  {
    name: '[migrate-time] a TestClock.layer provided to a migrated run becomes the run clock',
    code: withHeader(
      lines(
        'const clock = TestClock.layer();',
        'const r = await run(Effect.provide(program, clock), {});',
      ),
    ),
    errors: [reportAt('autoFakeClock', 2, 15), report('autoFakeClock')],
    output: withHeader(
      lines(
        "const clock = fakeClock({ sleep: 'virtual' });",
        'const r = await run(program, {}, { clock });',
      ),
    ),
  },
  {
    name: '[migrate-time] TestClock imported from effect/testing is recognised',
    code: lines("import { TestClock } from 'effect/testing';", 'const clock = TestClock.layer();'),
    errors: [reportAt('autoFakeClock', 2, 15)],
    output: lines(
      "import { TestClock } from 'effect/testing';",
      "const clock = fakeClock({ sleep: 'virtual' });",
    ),
  },
  {
    name: '[migrate-time] a TestClock from effect/testing provided to a migrated run becomes the run clock',
    code: lines(
      "import { TestClock } from 'effect/testing';",
      'const clock = TestClock.layer();',
      'const r = await run(Effect.provide(program, clock), {});',
    ),
    errors: [reportAt('autoFakeClock', 2, 15), reportAt('autoFakeClock', 3, 21)],
    output: lines(
      "import { TestClock } from 'effect/testing';",
      "const clock = fakeClock({ sleep: 'virtual' });",
      'const r = await run(program, {}, { clock });',
    ),
  },
  {
    name: '[migrate-time] [T-1315] a derived clock layer that pins the wall time becomes fakeClock',
    code: withHeader(derivedClock(...ROUTER_MEMBERS)),
    errors: [reportAt('autoFakeClock', 3, 3)],
    output: withHeader(FAKE_REAL),
  },
  {
    name: '[migrate-time] [T-1315] the pinned time written as a migrated op or only as the unsafe thunk',
    code: withHeader(
      lines(
        "const a = (nowMs: number) => Layer.effect(Clock.Clock, Effect.map(Clock.Clock, (real) => ({ currentTimeMillisUnsafe: () => nowMs, currentTimeMillis: op('currentTimeMillis')(async () => nowMs), sleep: real.sleep })));",
        'const b = (nowMs: number) => Layer.effect(Clock.Clock, Effect.map(Clock.Clock, (real) => ({ currentTimeMillisUnsafe: () => nowMs, sleep: real.sleep })));',
      ),
    ),
    errors: [reportAt('autoFakeClock', 2, 30), reportAt('autoFakeClock', 3, 30)],
    output: withHeader(
      lines(
        "const a = (nowMs: number) => fakeClock({ now: nowMs, sleep: 'real' });",
        "const b = (nowMs: number) => fakeClock({ now: nowMs, sleep: 'real' });",
      ),
    ),
  },
  derivedFallback(
    'the time is read from Date.now()',
    'currentTimeMillisUnsafe: () => Date.now()',
    'sleep: real.sleep',
  ),
  derivedFallback(
    'the two pinned members differ',
    'currentTimeMillisUnsafe: () => nowMs',
    'currentTimeMillis: Effect.succeed(other)',
    'sleep: real.sleep',
  ),
  derivedFallback(
    'sleep does not delegate to the real clock',
    'currentTimeMillisUnsafe: () => nowMs',
    'sleep: () => Effect.void',
  ),
  derivedFallback(
    'a member is unknown',
    'currentTimeMillisUnsafe: () => nowMs',
    'sleep: real.sleep',
    'tick: real.sleep',
  ),
  derivedFallback('no member pins the time', 'sleep: real.sleep'),
  derivedFallback('the mapper returns a spread', '...real', 'currentTimeMillisUnsafe: () => nowMs'),
  {
    name: '[migrate-time] [T-1315] Effect.map over the clock outside a layer keeps its per-reference fallback',
    code: withHeader('const probe = Effect.map(Clock.Clock, (real) => real);'),
    errors: [reportAt('fallbackClock', 2, 26)],
    output: null,
  },
];

runRuleCases('migrate-time', migrateTimeRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });
