/*
# Feature: yagni-effect/migrate-schedule (packages/lint, src/rules/migrate-schedule.ts)

Task T-763 (phase 3 re-plan; supersedes T-331). Rule kind: migration. Mode: syntax. Fix: automatic everywhere; shapes without a safe rewrite are reported as fallbacks and left unchanged. One opt-in suggestion exists (`modernize: true`, not in the migrate preset). Rule name in configs: `@better-effect/migrate-schedule`.

Target (C-RETRY, `ai-plans/bdd/schedule/retry.feature.md`, `repeat.feature.md`, `policies.feature.md`): `retry(op, { times | policy, delay?, retryIf?, retryOnError?, onAttempt? })` and `repeat(op, { times?, delay?, policy? })`. `times` or `policy` is REQUIRED (a type error otherwise); there is no default count and no default wait; without `delay` or `policy` the next attempt starts at once (DL-33, DV-15, matching Effect). `policy` is a plain function `(info) => ms | stop`; `exponential({ base, factor })` is a policy constructor (options last, PC-022; core wave B, T-720). `times: Infinity` is REJECTED by `retry`, so an unbounded Effect schedule becomes a `policy`.

Rewrites (literal translation first, `migration-automatic.md` section 7.7):
- SP-05: `times` and `retryOnError` are always written, so the Effect semantics stay visible: `retryOnError: () => true` when the old call had no filter (Effect retries every typed failure; defects and aborts are never retried here either).
- `Schedule.spaced(d)` is `delay: <ms>`; `Schedule.recurs(n)` alone is `times: n`; `{ times }` alone is `times` with no delay (it retries at once, like Effect); `times: 0` is kept.
- `Schedule.exponential(base, factor = 2)` is `policy: exponential({ base: <ms>, factor })` with the Effect default factor 2 written out (no jitter: Effect has none, so none is requested, DV-17).
- An unbounded `Schedule.spaced(d)` or `retry(x, {})` becomes `policy: () => <ms>` (no `times`).
- `Effect.repeat(x, { times, schedule: Schedule.spaced(d) })` becomes `repeat(x, { times, delay })`.
- Durations: `Duration.millis(n)` and simple strings are folded to milliseconds (D-YE-21, SP-06); anything not foldable is reported (`fallbackDuration`).
- T-1051 (D-H7-05): a duration written in milliseconds (`'<n> millis'` or `Duration.millis(<number>)`) whose value is above 0 and below the `no-suspicious-duration` threshold (its default minimum, 50) is written with the unit comment `/* ms *\/` right after the number, so the migrated code is not reported by `no-suspicious-duration`. Values in other units, values at or above the threshold, `0`, names and bare numbers (no unit in the source, so the intent is unknown) get no comment.
- Not supported before the schedule compiler exists (backlog T-06): `Schedule.fixed`, `until`, a `while` without a bound, composed schedules (`intersect`, `union`, `andThen`, `jittered`) are reported (`fallbackSchedule`) and left unchanged.
- T-874 (e2e sample): `while: (e) => cond` next to a bound (`times` or `Schedule.recurs`) becomes `retryOnError: (e) => cond`; the written default `() => true` is then NOT added. A `while` with no bound stays `fallbackSchedule`.
- The retry-on-value pattern (a local fake error raised only to force a retry, recovered right after) is NOT touched by default. With rule option `{ modernize: true }` it is offered as a suggestion (Q-MIG-09, T-391).
- Inside `Effect.gen` the generator rule owns the surrounding `yield*` (D-YE-05). Imports are not edited here (D-YE-06). Guide anchor `#retry`.

Message ids and texts (what is wrong, then Fix):
- `autoRetry`: "Effect's schedule options map to explicit `retry` options. Fix: write `times`, `delay` or `policy`, and `retryOnError`."
- `autoRepeat`: "Effect's `repeat` options map to `repeat(op, { times, delay })`. Fix: write the count and the wait explicitly."
- `suggestRetryOnValue` (modernize only, suggestion id `retryOnValue`): "A fake error forces this retry. Fix: use `retryIf` on the value and delete the fake error."
- `fallbackSchedule`: "This schedule has no `retry` counterpart yet. Fix: express it with `times`, `delay` or a `policy` function by hand."
- `fallbackDuration`: "This duration is not a constant. Fix: compute the milliseconds yourself and pass the number."

How to read this file: each scenario is a gherkin block followed by fenced `ts` blocks (source, then expected output). Unit tests are generated from this BDD description.

Background:
```gherkin
Background:
  Given the rule `@better-effect/migrate-schedule` is enabled at severity error
  And the file under lint is `src/sample.ts` with `Effect`, `Schedule`, `Duration` imported from effect
  And the host is any of oxlint, ESLint 10 or rslint
```

## Auto

```gherkin
@rule:migrate-schedule @fix:auto @phase3 @SP-05 @DV-15 @map:Effect.retry @pr55:src/delivery.ts:156
Scenario: times combined with spaced
  Given the source below
  When the rule runs with --fix
  Then it reports `autoRetry` at 1:1 and the output is the second block
  And `retryOnError` is written explicitly because the old call had no filter
```
```ts
Effect.retry(attempt, { times: 1, schedule: Schedule.spaced(Duration.millis(250)) });
```
```ts
retry(attempt, { times: 1, delay: 250, retryOnError: () => true });
```

```gherkin
@rule:migrate-schedule @fix:auto @phase3 @SP-05 @D-YE-21 @map:Effect.retry @pr55:src/delivery.ts:156
Scenario: spaced with a named constant keeps the constant
  Given `Schedule.spaced(RETRY_DELAY)` where `RETRY_DELAY` was converted to a number by migrate-time
  When the rule runs with --fix
  Then the identifier is used as the delay
```
```ts
Effect.retry(attempt, { times: 1, schedule: Schedule.spaced(RETRY_DELAY) });
```
```ts
retry(attempt, { times: 1, delay: RETRY_DELAY, retryOnError: () => true });
```

```gherkin
@rule:migrate-schedule @fix:auto @phase3 @SP-05 @map:Schedule.recurs
Scenario: a schedule only, recurs
  Given `Effect.retry(x, Schedule.recurs(3))`
  When the rule runs with --fix
  Then the limit becomes `times`
```
```ts
Effect.retry(x, Schedule.recurs(3));
```
```ts
retry(x, { times: 3, retryOnError: () => true });
```

```gherkin
@rule:migrate-schedule @fix:auto @phase3 @SP-05 @DV-17 @map:Schedule.exponential
Scenario: exponential with an explicit factor
  Given `Schedule.exponential('100 millis', 2)`
  When the rule runs with --fix
  Then the wait becomes a `policy` built by `exponential` with the options object
```
```ts
Effect.retry(x, { times: 5, schedule: Schedule.exponential('100 millis', 2) });
```
```ts
retry(x, { times: 5, policy: exponential({ base: 100, factor: 2 }), retryOnError: () => true });
```

```gherkin
@rule:migrate-schedule @fix:auto @phase3 @SP-05 @DV-17 @map:Schedule.exponential
Scenario: exponential without a factor writes Effect's default factor 2
  Given `Schedule.exponential(Duration.millis(50))`
  When the rule runs with --fix
  Then `factor: 2` is written explicitly
```
```ts
Effect.retry(x, { times: 2, schedule: Schedule.exponential(Duration.millis(50)) });
```
```ts
retry(x, { times: 2, policy: exponential({ base: 50, factor: 2 }), retryOnError: () => true });
```

```gherkin
@rule:migrate-schedule @fix:auto @phase3 @DL-33 @DV-15 @map:Effect.retry
Scenario: times alone retries at once and no delay is written
  Given `Effect.retry(x, { times: 3 })`
  When the rule runs with --fix
  Then no `delay` is added, because retry without `delay` or `policy` does not wait (same as Effect)
```
```ts
Effect.retry(x, { times: 3 });
```
```ts
retry(x, { times: 3, retryOnError: () => true });
```

```gherkin
@rule:migrate-schedule @fix:auto @phase3 @SP-05 @map:Effect.retry
Scenario: times 0 is kept
  Given `{ times: 0 }`
  When the rule runs with --fix
  Then `times: 0` is kept (a single attempt)
```
```ts
Effect.retry(x, { times: 0, schedule: Schedule.spaced(10) });
```
```ts
retry(x, { times: 0, delay: 10, retryOnError: () => true });
```

```gherkin
@rule:migrate-schedule @fix:auto @phase3 @SP-05 @DL-33 @map:Effect.retry
Scenario: an unbounded spaced schedule becomes a policy (times Infinity is rejected by retry)
  Given `Effect.retry(x, Schedule.spaced(10))` and `Effect.retry(y, {})`
  When the rule runs with --fix
  Then each becomes a `policy` function without `times`
```
```ts
Effect.retry(x, Schedule.spaced(10));
Effect.retry(y, {});
```
```ts
retry(x, { policy: () => 10, retryOnError: () => true });
retry(y, { policy: () => 0, retryOnError: () => true });
```

```gherkin
@rule:migrate-schedule @fix:auto @phase3 @DV-15 @map:Effect.repeat
Scenario: repeat with recurs and spaced
  Given `Effect.repeat(x, { times: 2, schedule: Schedule.spaced(1000) })`
  When the rule runs with --fix
  Then it reports `autoRepeat` and becomes `repeat(x, { times: 2, delay: 1000 })`
```
```ts
Effect.repeat(x, { times: 2, schedule: Schedule.spaced(1000) });
```
```ts
repeat(x, { times: 2, delay: 1000 });
```

```gherkin
@rule:migrate-schedule @fix:auto @phase3 @DV-15 @map:Effect.repeat
Scenario: repeat with recurs only
  Given `Effect.repeat(x, Schedule.recurs(4))`
  When the rule runs with --fix
  Then it becomes `repeat(x, { times: 4 })`
```
```ts
Effect.repeat(x, Schedule.recurs(4));
```
```ts
repeat(x, { times: 4 });
```

```gherkin
@rule:migrate-schedule @fix:auto @phase3 @SP-05 @T-874 @map:Effect.retry @e2e:sample/src/lookup.ts:9
Scenario: a while predicate next to a bound and a spaced schedule becomes retryOnError
  Given `Effect.retry(x, { times: 2, schedule: Schedule.spaced('10 millis'), while: (e) => e._tag === 'Unavailable' })`
  When the rule runs with --fix
  Then it reports `autoRetry`, the duration is folded to 10 with the unit comment (T-1051), and the `while` predicate (it receives the typed failure) is the `retryOnError` filter, so `() => true` is NOT written
```
```ts
Effect.retry(x, { times: 2, schedule: Schedule.spaced('10 millis'), while: (e) => e._tag === 'Unavailable' });
```
```ts
retry(x, { times: 2, delay: 10 /* ms *\/, retryOnError: (e) => e._tag === 'Unavailable' });
```

```gherkin
@rule:migrate-schedule @fix:auto @phase3 @SP-05 @T-874 @map:Effect.retry
Scenario: a while predicate next to times only
  Given `Effect.retry(x, { times: 3, while: (e) => e.transient })`
  When the rule runs with --fix
  Then `times` is kept, no delay is invented, and the predicate becomes `retryOnError`
```
```ts
Effect.retry(x, { times: 3, while: (e) => e.transient });
```
```ts
retry(x, { times: 3, retryOnError: (e) => e.transient });
```

## Millisecond unit comment (T-1051)

```gherkin
@rule:migrate-schedule @fix:auto @D-H7-05 @T-1051 @map:Schedule.spaced @e2e:sample/src/lookup.ts:11
Scenario: a small duration in millis is written with the unit comment
  Given `Schedule.spaced('10 millis')` next to a bound
  When the rule runs with --fix
  Then the delay is `10 /* ms *\/`
```
```ts
Effect.retry(x, { times: 2, schedule: Schedule.spaced('10 millis') });
```
```ts
retry(x, { times: 2, delay: 10 /* ms *\/, retryOnError: () => true });
```

```gherkin
@rule:migrate-schedule @fix:auto @D-H7-05 @T-1051 @map:Duration.millis
Scenario: a small Duration.millis is written with the unit comment
  Given `Schedule.spaced(Duration.millis(5))` in a `repeat`
  When the rule runs with --fix
  Then the delay is `5 /* ms *\/`
```
```ts
Effect.repeat(x, { times: 3, schedule: Schedule.spaced(Duration.millis(5)) });
```
```ts
repeat(x, { times: 3, delay: 5 /* ms *\/ });
```

```gherkin
@rule:migrate-schedule @fix:auto @D-H7-05 @T-1051 @map:Schedule.exponential
Scenario: a small exponential base in millis is written with the unit comment
  Given `Schedule.exponential('20 millis')`
  When the rule runs with --fix
  Then the policy base is `20 /* ms *\/`
```
```ts
Effect.retry(x, { times: 4, schedule: Schedule.exponential('20 millis') });
```
```ts
retry(x, { times: 4, policy: exponential({ base: 20 /* ms *\/, factor: 2 }), retryOnError: () => true });
```

```gherkin
@rule:migrate-schedule @fix:auto @D-H7-05 @T-1051 @map:Schedule.spaced
Scenario: an unbounded small spaced schedule in millis keeps the unit comment in the policy
  Given `Effect.retry(x, Schedule.spaced('49 millis'))`
  When the rule runs with --fix
  Then the policy returns `49 /* ms *\/`
```
```ts
Effect.retry(x, Schedule.spaced('49 millis'));
```
```ts
retry(x, { policy: () => 49 /* ms *\/, retryOnError: () => true });
```

```gherkin
@rule:migrate-schedule @fix:auto @D-H7-05 @T-1051 @map:Schedule.spaced
Scenario: a duration in seconds gets no unit comment
  Given `Schedule.spaced('2 seconds')`
  When the rule runs with --fix
  Then the delay is `2_000` without a comment
```
```ts
Effect.retry(x, { times: 2, schedule: Schedule.spaced('2 seconds') });
```
```ts
retry(x, { times: 2, delay: 2_000, retryOnError: () => true });
```

```gherkin
@rule:migrate-schedule @fix:auto @D-H7-05 @T-1051 @map:Schedule.spaced
Scenario: a millis value at the threshold gets no unit comment
  Given `Schedule.spaced('50 millis')` (50 is the default minimum of no-suspicious-duration)
  When the rule runs with --fix
  Then the delay is `50` without a comment
```
```ts
Effect.retry(x, { times: 2, schedule: Schedule.spaced('50 millis') });
```
```ts
retry(x, { times: 2, delay: 50, retryOnError: () => true });
```

```gherkin
@rule:migrate-schedule @fix:auto @D-H7-05 @T-1051 @map:Schedule.spaced
Scenario: zero millis gets no unit comment
  Given `Schedule.spaced('0 millis')`
  When the rule runs with --fix
  Then the delay is `0` without a comment (0 is never suspicious)
```
```ts
Effect.retry(x, { times: 2, schedule: Schedule.spaced('0 millis') });
```
```ts
retry(x, { times: 2, delay: 0, retryOnError: () => true });
```

```gherkin
@rule:migrate-schedule @fix:auto @D-H7-05 @T-1051 @map:Duration.millis
Scenario: Duration.millis of a name gets no unit comment
  Given `Schedule.spaced(Duration.millis(pause))`
  When the rule runs with --fix
  Then the delay is `pause` without a comment (its value is not known)
```
```ts
Effect.retry(x, { times: 2, schedule: Schedule.spaced(Duration.millis(pause)) });
```
```ts
retry(x, { times: 2, delay: pause, retryOnError: () => true });
```

```gherkin
@rule:migrate-schedule @fix:auto @D-H7-05 @T-1051 @rule:no-suspicious-duration
Scenario: the migrated output passes no-suspicious-duration
  Given the source below in a file that imports `retry` from `@better-effect/schedule`
  When migrate-schedule runs with --fix and then `no-suspicious-duration` runs at its default options on the output
  Then the output is the second block and `no-suspicious-duration` reports 0 diagnostics
```
```ts
Effect.retry(x, { times: 2, schedule: Schedule.spaced('10 millis') });
```
```ts
retry(x, { times: 2, delay: 10 /* ms *\/, retryOnError: () => true });
```

```gherkin
@rule:migrate-schedule @fix:auto @D-H7-05 @T-1051 @rule:no-suspicious-duration
Scenario: a bare small number has no unit, so no-suspicious-duration still reports the output
  Given `Schedule.spaced(10)` (a number without a unit) in a file that imports `retry` from `@better-effect/schedule`
  When migrate-schedule runs with --fix and then `no-suspicious-duration` runs at its default options on the output
  Then the delay is `10` without a comment and `no-suspicious-duration` reports 1 diagnostic `suspiciousDuration` (the author must say what was meant)
```
```ts
Effect.retry(x, { times: 2, schedule: Schedule.spaced(10) });
```
```ts
retry(x, { times: 2, delay: 10, retryOnError: () => true });
```

## Fallback reports (no edit)

```gherkin
@rule:migrate-schedule @fix:none @phase3 @map:Effect.retry
Scenario: while and until predicates and composed schedules
  Given `{ while: ... }` and a schedule built with `Schedule.intersect`
  When the rule runs
  Then each reports `fallbackSchedule` and the text does not change
```
```ts
Effect.retry(x, { while: (e) => e._tag === 'T' });
Effect.retry(y, Schedule.intersect(Schedule.recurs(3), Schedule.spaced(10)));
```

```gherkin
@rule:migrate-schedule @fix:none @phase3 @map:Schedule.fixed
Scenario: Schedule.fixed
  Given `Schedule.fixed('1 second')`
  When the rule runs
  Then it reports `fallbackSchedule` (a fixed interval is aligned to start times, so it is not a constant wait) and the text does not change
```
```ts
const every = Schedule.fixed('1 second');
```

```gherkin
@rule:migrate-schedule @fix:none @phase3 @D-YE-21 @map:Effect.retry
Scenario: a duration that cannot be converted
  Given a template-literal duration with a runtime part
  When the rule runs
  Then it reports `fallbackDuration` and the text does not change
```
```ts
Effect.retry(x, { times: 2, schedule: Schedule.spaced(`${n} seconds`) });
```

## Valid

```gherkin
@rule:migrate-schedule @fix:none @phase3 @Q-MIG-09
Scenario: the fake-error retry-on-value pattern is not reported by default
  Given the pattern after the other rules ran, and the rule at its default options
  When the rule runs
  Then it reports 0 diagnostics (the migrate preset does not offer the modernisation)
```
```ts
const attempt = op<{ errors: Retryable }>()(async ({ fail }) => {
  const last = await send();
  if (isRetryable(last)) return fail(new Retryable({ outcome: last }));
  return last;
});
export const out = recover(retry(attempt, { times: 1, delay: 250, retryOnError: () => true }), { Retryable: (e) => e.outcome });
```

```gherkin
@rule:migrate-schedule @fix:none @D-YE-05
Scenario: already migrated
  Given `retry(x, { times: 3, retryOnError: () => true })` imported from `@better-effect/schedule`
  When the rule runs
  Then it reports 0 diagnostics (the name is bound to the better-effect import, so it is not confused with an Effect call)
```
```ts
import { retry } from '@better-effect/schedule';
retry(x, { times: 3, retryOnError: () => true });
```

```gherkin
@rule:migrate-schedule @fix:none @D-YE-05
Scenario: a retry method of another library
  Given `client.retry(x, { times: 3 })`
  When the rule runs
  Then there is no report
```
```ts
client.retry(x, { times: 3 });
```

## Modernize (option `{ modernize: true }`, suggestion only)

The op that the `retryOnValue` suggestion rewrites is named where it is defined (SP-15, DL-50, DV-37, T-1162), as a named async function body, because core `op()` has no name argument yet and `name-your-ops` (error in `recommended`) accepts a named body. The name is the const the op is initialised to (the pattern is only recognised for an op held by a top-level const). A name that the rewritten body already mentions as an identifier gets the suffix `Op`. A body that uses `this` or `arguments` stays an unnamed arrow. Naming is shared with migrate-combinators (`migrate-combinators/naming.ts`). Behaviour never changes (DL-56): only the body function gets a name.

```gherkin
@rule:migrate-schedule @fix:suggest @modernize @phase3 @Q-MIG-09 @map:Effect.retry @pr55:src/delivery.ts:131
Scenario: the fake-error retry-on-value pattern with modernize enabled
  Given the same pattern and the rule option `modernize: true`
  When the rule runs with suggestions applied
  Then it reports `suggestRetryOnValue`, the autofix output equals the input
  And suggestion `retryOnValue` turns the check into `retryIf` on the value, removes the `recover` wrapper and the now useless `retryOnError`, and deletes the local `Retryable` class when it has no other use
  And the rewritten op body is the async function named after its const, `attempt`
```
```ts
const attempt = op<{ errors: Retryable }>()(async ({ fail }) => {
  const last = await send();
  if (isRetryable(last)) return fail(new Retryable({ outcome: last }));
  return last;
});
export const out = recover(retry(attempt, { times: 1, delay: 250, retryOnError: () => true }), { Retryable: (e) => e.outcome });
```
```ts
const attempt = op()(async function attempt() {
  const last = await send();
  return last;
});
export const out = retry(attempt, { times: 1, delay: 250, retryIf: (last) => isRetryable(last) });
```

```gherkin
@rule:migrate-schedule @fix:suggest @modernize @phase3 @Q-MIG-09 @SP-15 @DL-50 @DV-37
Scenario: modernize names the rewritten op with the Op suffix when its body already uses the const name
  Given the same pattern where the op body keeps the value in a local variable that has the op's const name `attempt`, and `modernize: true`
  When the rule runs with suggestions applied
  Then suggestion `retryOnValue` writes the op body as the async function `attemptOp`, so the local `attempt` is not shadowed
  And the `retryIf` parameter takes the local variable's name
```
```ts
const attempt = op<{ errors: Retryable }>()(async ({ fail }) => {
  const attempt = await send();
  if (isRetryable(attempt)) return fail(new Retryable({ outcome: attempt }));
  return attempt;
});
export const out = recover(retry(attempt, { times: 1, delay: 250, retryOnError: () => true }), { Retryable: (e) => e.outcome });
```
```ts
const attempt = op()(async function attemptOp() {
  const attempt = await send();
  return attempt;
});
export const out = retry(attempt, { times: 1, delay: 250, retryIf: (attempt) => isRetryable(attempt) });
```

```gherkin
@rule:migrate-schedule @fix:suggest @modernize @phase3 @Q-MIG-09
Scenario: modernize does not offer the change when the fake error is also raised elsewhere
  Given the local error class is constructed in two places and `modernize: true`
  When the rule runs with suggestions applied
  Then it reports `suggestRetryOnValue` without a suggestion and the guide link explains the manual step
```
```ts
class Retryable extends Tagged('Retryable') {}
const a = op<{ errors: Retryable }>()(async ({ fail }) => fail(new Retryable()));
const b = op<{ errors: Retryable }>()(async ({ fail }) => fail(new Retryable()));
export const out = recover(retry(a, { times: 1, delay: 5, retryOnError: () => true }), { Retryable: () => 0 });
```

## Idempotent mark over a timeout (T-1177)

SP-17 (DL-48, DV-38, Q-MIG-20). Our `retry` does not compile around an op that can fail with `Timeout` unless the op is marked `idempotent(op)`. To keep what the old code did, the rule writes the mark exactly where the old code retried an effect that could time out, and nowhere else: `retry(idempotent(timeout(x, ms)), { ... })`. The mark is a promise nobody made, so every mark is reported, with its own message id, for the upgrade report to list ("Marked idempotent, not proven").

- An operand "could time out" when it is a core `timeout(op, ms)` call WITHOUT a fallback option, or such a call wrapped only by `map`, `tap`, `provide` or `shield` (they keep the error type). The call is found through the file's import from `@better-effect/core`, alias included; a function of another name or source is not a deadline. The old `Effect.timeout(x, d)` is rewritten by `migrate-concurrency` first (inner-first ownership), so the retry is rewritten in the next pass and the mark is decided then.
- A `timeout` with a fallback (`{ orElse }`) cannot fail with `Timeout`; `recover` and `mapError` around a deadline may swallow or change it. None of them gets a mark.
- Message id `autoRetryIdempotent` (fix: auto): "A retry around a deadline needs the `idempotent` mark. Fix: check that the call is safe to repeat, or remove the retry; see `#retry`". It replaces `autoRetry` on the marked site, at the same position, and carries the same fix plus the mark. The mark is written by the same edit; the `idempotent` import is added by `migrate-imports` (a known core name).
- Nothing else changes: the old call is never removed, `repeat` gets no mark, an operand that is already `idempotent(...)` is not wrapped twice.

```gherkin
@rule:migrate-schedule @fix:auto @SP-17 @DL-48 @DV-38 @T-20 @Q-MIG-20
Scenario: a retry over a deadline marks the op
  Given `Effect.retry(timeout(x, 500), { times: 3 })` with `timeout` imported from `@better-effect/core`
  When the rule runs with --fix
  Then it reports `autoRetryIdempotent` at the retry call
  And the output is `retry(idempotent(timeout(x, 500)), { times: 3, retryOnError: () => true })`
```
```ts
Effect.retry(timeout(x, 500), { times: 3 });
```
```ts
retry(idempotent(timeout(x, 500)), { times: 3, retryOnError: () => true });
```

```gherkin
@rule:migrate-schedule @fix:auto @SP-17 @DL-48
Scenario: the mark goes around the whole operand when the deadline is wrapped by a pass-through combinator
  Given `Effect.retry(map(timeout(x, 500), f), { times: 2 })`
  When the rule runs with --fix
  Then it reports `autoRetryIdempotent`
  And the mark wraps the `map` call, not the inner call
```
```ts
Effect.retry(map(timeout(x, 500), f), { times: 2 });
```
```ts
retry(idempotent(map(timeout(x, 500), f)), { times: 2, retryOnError: () => true });
```

```gherkin
@rule:migrate-schedule @fix:auto @SP-17 @DL-48
Scenario: a deadline imported under another name is still a deadline
  Given `import { timeout as within } from '@better-effect/core'` and `Effect.retry(within(x, 500), Schedule.recurs(2))`
  When the rule runs with --fix
  Then it reports `autoRetryIdempotent` and the output marks the operand
```
```ts
Effect.retry(within(x, 500), Schedule.recurs(2));
```
```ts
retry(idempotent(within(x, 500)), { times: 2, retryOnError: () => true });
```

```gherkin
@rule:migrate-schedule @fix:auto @SP-17 @DL-48
Scenario: only the retry that could time out is marked
  Given two retries in one file, the first over a deadline and the second over a plain op
  When the rule runs with --fix
  Then the first is reported `autoRetryIdempotent` and marked
  And the second is reported `autoRetry` and not marked
```
```ts
Effect.retry(timeout(a, 500), { times: 1 });
Effect.retry(b, { times: 1 });
```
```ts
retry(idempotent(timeout(a, 500)), { times: 1, retryOnError: () => true });
retry(b, { times: 1, retryOnError: () => true });
```

```gherkin
@rule:migrate-schedule @fix:auto @SP-17 @DL-48 @exceptional
Scenario: an operand that is already marked is not wrapped twice
  Given `Effect.retry(idempotent(timeout(x, 500)), { times: 2 })`
  When the rule runs with --fix
  Then it reports `autoRetry` and the output keeps the single mark
```
```ts
Effect.retry(idempotent(timeout(x, 500)), { times: 2 });
```
```ts
retry(idempotent(timeout(x, 500)), { times: 2, retryOnError: () => true });
```

```gherkin
@rule:migrate-schedule @fix:auto @SP-17 @DL-48
Scenario: no deadline, no mark
  Given `Effect.retry(fetchRow, { times: 3 })` and `Effect.retry(map(x, f), { times: 3 })`
  When the rule runs with --fix
  Then both are reported `autoRetry` and neither is marked
```
```ts
Effect.retry(fetchRow, { times: 3 });
Effect.retry(map(x, f), { times: 3 });
```
```ts
retry(fetchRow, { times: 3, retryOnError: () => true });
retry(map(x, f), { times: 3, retryOnError: () => true });
```

```gherkin
@rule:migrate-schedule @fix:auto @SP-17 @DL-48
Scenario: a deadline with a fallback, or one that is recovered or re-mapped, gets no mark
  Given `Effect.retry(timeout(x, 500, { orElse: g }), ...)`, `Effect.retry(recover(timeout(x, 500), h), ...)` and `Effect.retry(mapError(timeout(x, 500), f), ...)`
  When the rule runs with --fix
  Then each is reported `autoRetry` and none is marked
```
```ts
Effect.retry(timeout(x, 500, { orElse: g }), { times: 1 });
Effect.retry(recover(timeout(x, 500), h), { times: 1 });
Effect.retry(mapError(timeout(x, 500), f), { times: 1 });
```
```ts
retry(timeout(x, 500, { orElse: g }), { times: 1, retryOnError: () => true });
retry(recover(timeout(x, 500), h), { times: 1, retryOnError: () => true });
retry(mapError(timeout(x, 500), f), { times: 1, retryOnError: () => true });
```

```gherkin
@rule:migrate-schedule @fix:auto @SP-17 @DL-48
Scenario: repeat over a deadline gets no mark
  Given `Effect.repeat(timeout(x, 500), { times: 2 })`
  When the rule runs with --fix
  Then it reports `autoRepeat` and the operand is not marked
```
```ts
Effect.repeat(timeout(x, 500), { times: 2 });
```
```ts
repeat(timeout(x, 500), { times: 2 });
```

```gherkin
@rule:migrate-schedule @fix:none @SP-17 @DL-48
Scenario: a deadline without a retry is not reported
  Given `timeout(x, 500)` alone, imported from `@better-effect/core`
  When the rule runs
  Then it reports 0 diagnostics
```
```ts
export const timed = timeout(x, 500);
```

```gherkin
@rule:migrate-schedule @fix:none @SP-17 @DL-48 @exceptional
Scenario: a function named timeout that is not the core deadline is not one
  Given a local `function timeout(op, ms)` and `Effect.retry(timeout(x, 500), { times: 2 })`
  When the rule runs with --fix
  Then it reports `autoRetry` and the operand is not marked
```
```ts
function timeout(op: unknown, ms: number): unknown {
  return [op, ms];
}
Effect.retry(timeout(x, 500), { times: 2 });
```
```ts
function timeout(op: unknown, ms: number): unknown {
  return [op, ms];
}
retry(timeout(x, 500), { times: 2, retryOnError: () => true });
```

```gherkin
@rule:migrate-schedule @fix:none @SP-17 @DL-48 @exceptional
Scenario: a schedule that cannot be rewritten leaves a retry over a deadline alone
  Given `Effect.retry(timeout(x, 500), Schedule.intersect(Schedule.recurs(3), Schedule.spaced(10)))`
  When the rule runs with --fix
  Then it reports `fallbackSchedule` and the text does not change (no mark without a rewrite)
```
```ts
Effect.retry(timeout(x, 500), Schedule.intersect(Schedule.recurs(3), Schedule.spaced(10)));
```

```gherkin
@rule:migrate-schedule @fix:none @SP-17 @DL-48
Scenario: the old deadline is rewritten first and the mark is decided in the next pass
  Given `Effect.retry(Effect.timeout(x, '1 second'), { times: 2 })` in a file that still imports Effect
  When the rule runs with --fix
  Then it reports `autoRetry` without a fix (the inner `Effect.timeout` is rewritten by its own rule first)
  And no mark is written in this pass
```
```ts
Effect.retry(Effect.timeout(x, '1 second'), { times: 2 });
```

```gherkin
@rule:migrate-schedule @fix:none @SP-17 @DL-48
Scenario: the marked output is already migrated
  Given `retry(idempotent(timeout(x, 500)), { times: 3, retryOnError: () => true })` with the imports of the better-effect names
  When the rule runs with --fix a second time
  Then it reports 0 diagnostics and the text does not change
```
```ts
import { idempotent, timeout } from '@better-effect/core';
import { retry } from '@better-effect/schedule';
retry(idempotent(timeout(x, 500)), { times: 3, retryOnError: () => true });
```

## Idempotency, host parity

```gherkin
@rule:migrate-schedule @fix:none @D-YE-05
Scenario: Idempotent second pass
  Given the output of every auto scenario above
  When the rule runs with --fix a second time
  Then it reports 0 diagnostics and the text does not change
```

```gherkin
@rule:migrate-schedule @fix:auto @D-YE-01
Scenario Outline: Same output in oxlint, ESLint and rslint
  Given the source `Effect.retry(x, Schedule.recurs(3))`
  When the rule runs with --fix in <host>
  Then the output is `retry(x, { times: 3, retryOnError: () => true })` byte for byte
  Examples:
    | host   |
    | oxlint |
    | eslint |
    | rslint |
```

Unit tests are generated from this BDD description.
*/

import { describe, expect, it } from '@rstest/core';
import { eslintCompatPlugin } from '@oxlint/plugins';
import { Linter } from 'eslint';
import type { Rule } from 'eslint';
import tseslint from 'typescript-eslint';
import type { YagniRule } from '../../src/kit/create-rule.ts';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report, reportAt, reportWithSuggestions } from '../support/cases.ts';
import { migrateScheduleRule } from '../../src/rules/migrate-schedule.ts';
import { noSuspiciousDurationRule } from '../../src/rules/no-suspicious-duration.ts';

// The scenarios omit imports; the Background lists what is imported from effect. This header is prepended to
// code and output of the cases that need it (reports then sit one line lower). Imports are not edited by the
// rule (D-YE-06), so the header is identical in the output.
const HEADER = "import { Duration, Effect, Schedule } from 'effect';\n";
const withHeader = (code: string): string => `${HEADER}${code}`;
const lines = (...rows: string[]): string => rows.join('\n');

// T-1177: the better-effect names the operand of a retry can be built from (the deadline and the combinators
// that keep the error type, or change it).
const CORE_HEADER = `${HEADER}import { map, mapError, recover, timeout } from '@better-effect/core';\n`;
const withCore = (code: string): string => `${CORE_HEADER}${code}`;

const valid: ValidCase[] = [
  {
    name: '[migrate-schedule] the fake-error retry-on-value pattern is not reported by default',
    code: withHeader(
      lines(
        'const attempt = op<{ errors: Retryable }>()(async ({ fail }) => {',
        '  const last = await send();',
        '  if (isRetryable(last)) return fail(new Retryable({ outcome: last }));',
        '  return last;',
        '});',
        'export const out = recover(retry(attempt, { times: 1, delay: 250, retryOnError: () => true }), { Retryable: (e) => e.outcome });',
      ),
    ),
  },
  {
    name: '[migrate-schedule] already migrated',
    code: withHeader(
      lines(
        "import { retry } from '@better-effect/schedule';",
        'retry(x, { times: 3, retryOnError: () => true });',
      ),
    ),
  },
  {
    name: '[migrate-schedule] [SP-17] a deadline without a retry is not reported',
    code: "import { timeout } from '@better-effect/core';\nexport const timed = timeout(x, 500);",
  },
  {
    name: '[migrate-schedule] [SP-17] the marked output is already migrated',
    code: lines(
      "import { idempotent, timeout } from '@better-effect/core';",
      "import { retry } from '@better-effect/schedule';",
      'retry(idempotent(timeout(x, 500)), { times: 3, retryOnError: () => true });',
    ),
  },
  {
    name: '[migrate-schedule] a retry method of another library',
    code: withHeader('client.retry(x, { times: 3 });'),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[migrate-schedule] a while predicate next to a bound and a spaced schedule becomes retryOnError',
    code: withHeader(
      "Effect.retry(x, { times: 2, schedule: Schedule.spaced('10 millis'), while: (e) => e._tag === 'Unavailable' });",
    ),
    errors: [report('autoRetry')],
    output: withHeader(
      "retry(x, { times: 2, delay: 10 /* ms */, retryOnError: (e) => e._tag === 'Unavailable' });",
    ),
  },
  {
    name: '[migrate-schedule] a while predicate next to times only',
    code: withHeader('Effect.retry(x, { times: 3, while: (e) => e.transient });'),
    errors: [report('autoRetry')],
    output: withHeader('retry(x, { times: 3, retryOnError: (e) => e.transient });'),
  },
  {
    name: '[migrate-schedule] times combined with spaced',
    code: withHeader(
      'Effect.retry(attempt, { times: 1, schedule: Schedule.spaced(Duration.millis(250)) });',
    ),
    errors: [reportAt('autoRetry', 2, 1)],
    output: withHeader('retry(attempt, { times: 1, delay: 250, retryOnError: () => true });'),
  },
  {
    name: '[migrate-schedule] spaced with a named constant keeps the constant',
    code: withHeader(
      'Effect.retry(attempt, { times: 1, schedule: Schedule.spaced(RETRY_DELAY) });',
    ),
    errors: [report('autoRetry')],
    output: withHeader(
      'retry(attempt, { times: 1, delay: RETRY_DELAY, retryOnError: () => true });',
    ),
  },
  {
    name: '[migrate-schedule] a schedule only, recurs',
    code: withHeader('Effect.retry(x, Schedule.recurs(3));'),
    errors: [report('autoRetry')],
    output: withHeader('retry(x, { times: 3, retryOnError: () => true });'),
  },
  {
    name: '[migrate-schedule] exponential with an explicit factor',
    code: withHeader(
      "Effect.retry(x, { times: 5, schedule: Schedule.exponential('100 millis', 2) });",
    ),
    errors: [report('autoRetry')],
    output: withHeader(
      'retry(x, { times: 5, policy: exponential({ base: 100, factor: 2 }), retryOnError: () => true });',
    ),
  },
  {
    name: "[migrate-schedule] exponential without a factor writes Effect's default factor 2",
    code: withHeader(
      'Effect.retry(x, { times: 2, schedule: Schedule.exponential(Duration.millis(50)) });',
    ),
    errors: [report('autoRetry')],
    output: withHeader(
      'retry(x, { times: 2, policy: exponential({ base: 50, factor: 2 }), retryOnError: () => true });',
    ),
  },
  {
    name: '[migrate-schedule] times alone retries at once and no delay is written',
    code: withHeader('Effect.retry(x, { times: 3 });'),
    errors: [report('autoRetry')],
    output: withHeader('retry(x, { times: 3, retryOnError: () => true });'),
  },
  {
    name: '[migrate-schedule] times 0 is kept',
    code: withHeader('Effect.retry(x, { times: 0, schedule: Schedule.spaced(10) });'),
    errors: [report('autoRetry')],
    output: withHeader('retry(x, { times: 0, delay: 10, retryOnError: () => true });'),
  },
  {
    name: '[migrate-schedule] an unbounded spaced schedule becomes a policy (times Infinity is rejected by retry)',
    code: withHeader(lines('Effect.retry(x, Schedule.spaced(10));', 'Effect.retry(y, {});')),
    errors: [report('autoRetry'), report('autoRetry')],
    output: withHeader(
      lines(
        'retry(x, { policy: () => 10, retryOnError: () => true });',
        'retry(y, { policy: () => 0, retryOnError: () => true });',
      ),
    ),
  },
  {
    name: '[migrate-schedule] repeat with recurs and spaced',
    code: withHeader('Effect.repeat(x, { times: 2, schedule: Schedule.spaced(1000) });'),
    errors: [report('autoRepeat')],
    output: withHeader('repeat(x, { times: 2, delay: 1000 });'),
  },
  {
    name: '[migrate-schedule] repeat with recurs only',
    code: withHeader('Effect.repeat(x, Schedule.recurs(4));'),
    errors: [report('autoRepeat')],
    output: withHeader('repeat(x, { times: 4 });'),
  },
  {
    name: '[T-1051] a small duration in millis is written with the unit comment',
    code: withHeader("Effect.retry(x, { times: 2, schedule: Schedule.spaced('10 millis') });"),
    errors: [report('autoRetry')],
    output: withHeader('retry(x, { times: 2, delay: 10 /* ms */, retryOnError: () => true });'),
  },
  {
    name: '[T-1051] a small Duration.millis is written with the unit comment',
    code: withHeader(
      'Effect.repeat(x, { times: 3, schedule: Schedule.spaced(Duration.millis(5)) });',
    ),
    errors: [report('autoRepeat')],
    output: withHeader('repeat(x, { times: 3, delay: 5 /* ms */ });'),
  },
  {
    name: '[T-1051] a small exponential base in millis is written with the unit comment',
    code: withHeader("Effect.retry(x, { times: 4, schedule: Schedule.exponential('20 millis') });"),
    errors: [report('autoRetry')],
    output: withHeader(
      'retry(x, { times: 4, policy: exponential({ base: 20 /* ms */, factor: 2 }), retryOnError: () => true });',
    ),
  },
  {
    name: '[T-1051] an unbounded small spaced schedule in millis keeps the unit comment in the policy',
    code: withHeader("Effect.retry(x, Schedule.spaced('49 millis'));"),
    errors: [report('autoRetry')],
    output: withHeader('retry(x, { policy: () => 49 /* ms */, retryOnError: () => true });'),
  },
  {
    name: '[T-1051] a duration in seconds gets no unit comment',
    code: withHeader("Effect.retry(x, { times: 2, schedule: Schedule.spaced('2 seconds') });"),
    errors: [report('autoRetry')],
    output: withHeader('retry(x, { times: 2, delay: 2_000, retryOnError: () => true });'),
  },
  {
    name: '[T-1051] a millis value at the threshold gets no unit comment',
    code: withHeader("Effect.retry(x, { times: 2, schedule: Schedule.spaced('50 millis') });"),
    errors: [report('autoRetry')],
    output: withHeader('retry(x, { times: 2, delay: 50, retryOnError: () => true });'),
  },
  {
    name: '[T-1051] zero millis gets no unit comment',
    code: withHeader("Effect.retry(x, { times: 2, schedule: Schedule.spaced('0 millis') });"),
    errors: [report('autoRetry')],
    output: withHeader('retry(x, { times: 2, delay: 0, retryOnError: () => true });'),
  },
  {
    name: '[T-1051] Duration.millis of a name gets no unit comment',
    code: withHeader(
      'Effect.retry(x, { times: 2, schedule: Schedule.spaced(Duration.millis(pause)) });',
    ),
    errors: [report('autoRetry')],
    output: withHeader('retry(x, { times: 2, delay: pause, retryOnError: () => true });'),
  },
  {
    name: '[migrate-schedule] [SP-17] a retry over a deadline marks the op',
    code: withCore('Effect.retry(timeout(x, 500), { times: 3 });'),
    errors: [reportAt('autoRetryIdempotent', 3, 1)],
    output: withCore('retry(idempotent(timeout(x, 500)), { times: 3, retryOnError: () => true });'),
  },
  {
    name: '[migrate-schedule] [SP-17] the mark goes around the whole operand when the deadline is wrapped by a pass-through combinator',
    code: withCore('Effect.retry(map(timeout(x, 500), f), { times: 2 });'),
    errors: [report('autoRetryIdempotent')],
    output: withCore(
      'retry(idempotent(map(timeout(x, 500), f)), { times: 2, retryOnError: () => true });',
    ),
  },
  {
    name: '[migrate-schedule] [SP-17] a deadline imported under another name is still a deadline',
    code: `${HEADER}import { timeout as within } from '@better-effect/core';\nEffect.retry(within(x, 500), Schedule.recurs(2));`,
    errors: [report('autoRetryIdempotent')],
    output: `${HEADER}import { timeout as within } from '@better-effect/core';\nretry(idempotent(within(x, 500)), { times: 2, retryOnError: () => true });`,
  },
  {
    name: '[migrate-schedule] [SP-17] only the retry that could time out is marked',
    code: withCore(
      lines('Effect.retry(timeout(a, 500), { times: 1 });', 'Effect.retry(b, { times: 1 });'),
    ),
    errors: [report('autoRetryIdempotent'), report('autoRetry')],
    output: withCore(
      lines(
        'retry(idempotent(timeout(a, 500)), { times: 1, retryOnError: () => true });',
        'retry(b, { times: 1, retryOnError: () => true });',
      ),
    ),
  },
  {
    name: '[migrate-schedule] [SP-17] an operand that is already marked is not wrapped twice',
    code: `${CORE_HEADER}import { idempotent } from '@better-effect/core';\nEffect.retry(idempotent(timeout(x, 500)), { times: 2 });`,
    errors: [report('autoRetry')],
    output: `${CORE_HEADER}import { idempotent } from '@better-effect/core';\nretry(idempotent(timeout(x, 500)), { times: 2, retryOnError: () => true });`,
  },
  {
    name: '[migrate-schedule] [SP-17] no deadline, no mark',
    code: withCore(
      lines('Effect.retry(fetchRow, { times: 3 });', 'Effect.retry(map(x, f), { times: 3 });'),
    ),
    errors: [report('autoRetry'), report('autoRetry')],
    output: withCore(
      lines(
        'retry(fetchRow, { times: 3, retryOnError: () => true });',
        'retry(map(x, f), { times: 3, retryOnError: () => true });',
      ),
    ),
  },
  {
    name: '[migrate-schedule] [SP-17] a deadline with a fallback, or one that is recovered or re-mapped, gets no mark',
    code: withCore(
      lines(
        'Effect.retry(timeout(x, 500, { orElse: g }), { times: 1 });',
        'Effect.retry(recover(timeout(x, 500), h), { times: 1 });',
        'Effect.retry(mapError(timeout(x, 500), f), { times: 1 });',
      ),
    ),
    errors: [report('autoRetry'), report('autoRetry'), report('autoRetry')],
    output: withCore(
      lines(
        'retry(timeout(x, 500, { orElse: g }), { times: 1, retryOnError: () => true });',
        'retry(recover(timeout(x, 500), h), { times: 1, retryOnError: () => true });',
        'retry(mapError(timeout(x, 500), f), { times: 1, retryOnError: () => true });',
      ),
    ),
  },
  {
    name: '[migrate-schedule] [SP-17] repeat over a deadline gets no mark',
    code: withCore('Effect.repeat(timeout(x, 500), { times: 2 });'),
    errors: [report('autoRepeat')],
    output: withCore('repeat(timeout(x, 500), { times: 2 });'),
  },
  {
    name: '[migrate-schedule] [SP-17] a function named timeout that is not the core deadline is not one',
    code: withHeader(
      lines(
        'function timeout(op: unknown, ms: number): unknown {',
        '  return [op, ms];',
        '}',
        'Effect.retry(timeout(x, 500), { times: 2 });',
      ),
    ),
    errors: [report('autoRetry')],
    output: withHeader(
      lines(
        'function timeout(op: unknown, ms: number): unknown {',
        '  return [op, ms];',
        '}',
        'retry(timeout(x, 500), { times: 2, retryOnError: () => true });',
      ),
    ),
  },
  {
    name: '[migrate-schedule] [SP-17] a schedule that cannot be rewritten leaves a retry over a deadline alone',
    code: withCore(
      'Effect.retry(timeout(x, 500), Schedule.intersect(Schedule.recurs(3), Schedule.spaced(10)));',
    ),
    errors: [report('fallbackSchedule')],
    output: null,
  },
  {
    name: '[migrate-schedule] [SP-17] the old deadline is rewritten first and the mark is decided in the next pass',
    code: withHeader("Effect.retry(Effect.timeout(x, '1 second'), { times: 2 });"),
    errors: [report('autoRetry')],
    output: null,
  },
  {
    name: '[migrate-schedule] while and until predicates and composed schedules',
    code: withHeader(
      lines(
        "Effect.retry(x, { while: (e) => e._tag === 'T' });",
        'Effect.retry(y, Schedule.intersect(Schedule.recurs(3), Schedule.spaced(10)));',
      ),
    ),
    errors: [report('fallbackSchedule'), report('fallbackSchedule')],
    output: null,
  },
  {
    name: '[migrate-schedule] Schedule.fixed',
    code: withHeader("const every = Schedule.fixed('1 second');"),
    errors: [report('fallbackSchedule')],
    output: null,
  },
  {
    name: '[migrate-schedule] a duration that cannot be converted',
    code: withHeader('Effect.retry(x, { times: 2, schedule: Schedule.spaced(`${n} seconds`) });'),
    errors: [report('fallbackDuration')],
    output: null,
  },
  {
    name: '[migrate-schedule] the fake-error retry-on-value pattern with modernize enabled',
    code: withHeader(
      lines(
        'const attempt = op<{ errors: Retryable }>()(async ({ fail }) => {',
        '  const last = await send();',
        '  if (isRetryable(last)) return fail(new Retryable({ outcome: last }));',
        '  return last;',
        '});',
        'export const out = recover(retry(attempt, { times: 1, delay: 250, retryOnError: () => true }), { Retryable: (e) => e.outcome });',
      ),
    ),
    options: [{ modernize: true }],
    errors: [
      reportWithSuggestions('suggestRetryOnValue', [
        {
          messageId: 'retryOnValue',
          output: withHeader(
            lines(
              'const attempt = op()(async function attempt() {',
              '  const last = await send();',
              '  return last;',
              '});',
              'export const out = retry(attempt, { times: 1, delay: 250, retryIf: (last) => isRetryable(last) });',
            ),
          ),
        },
      ]),
    ],
    output: null,
  },
  {
    name: '[migrate-schedule] modernize names the rewritten op with the Op suffix when its body already uses the const name',
    code: withHeader(
      lines(
        'const attempt = op<{ errors: Retryable }>()(async ({ fail }) => {',
        '  const attempt = await send();',
        '  if (isRetryable(attempt)) return fail(new Retryable({ outcome: attempt }));',
        '  return attempt;',
        '});',
        'export const out = recover(retry(attempt, { times: 1, delay: 250, retryOnError: () => true }), { Retryable: (e) => e.outcome });',
      ),
    ),
    options: [{ modernize: true }],
    errors: [
      reportWithSuggestions('suggestRetryOnValue', [
        {
          messageId: 'retryOnValue',
          output: withHeader(
            lines(
              'const attempt = op()(async function attemptOp() {',
              '  const attempt = await send();',
              '  return attempt;',
              '});',
              'export const out = retry(attempt, { times: 1, delay: 250, retryIf: (attempt) => isRetryable(attempt) });',
            ),
          ),
        },
      ]),
    ],
    output: null,
  },
  {
    name: '[migrate-schedule] modernize does not offer the change when the fake error is also raised elsewhere',
    code: withHeader(
      lines(
        "class Retryable extends Tagged('Retryable') {}",
        'const a = op<{ errors: Retryable }>()(async ({ fail }) => fail(new Retryable()));',
        'const b = op<{ errors: Retryable }>()(async ({ fail }) => fail(new Retryable()));',
        'export const out = recover(retry(a, { times: 1, delay: 5, retryOnError: () => true }), { Retryable: () => 0 });',
      ),
    ),
    options: [{ modernize: true }],
    errors: [reportWithSuggestions('suggestRetryOnValue', [])],
    output: null,
  },
];

runRuleCases(
  'migrate-schedule',
  migrateScheduleRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

// Cross-rule scenarios (T-1051): migrate-schedule fixes the source, then no-suspicious-duration lints the
// output. ESLint 10 only: the harness compares hosts per rule; both rules are syntax-only text rewrites.
const CROSS_HEADER =
  "import { retry } from '@better-effect/schedule';\nimport { Effect, Schedule } from 'effect';\n";

function eslintRuleOf(name: string, rule: YagniRule): Rule.RuleModule {
  const plugin = eslintCompatPlugin({
    meta: { name: 'better-effect-lint-cross' },
    rules: { [name]: rule },
  });
  return plugin.rules[name] as unknown as Rule.RuleModule;
}

function configFor(name: string, rule: YagniRule): Linter.Config[] {
  return [
    {
      files: ['**/*.ts'],
      languageOptions: { parser: tseslint.parser },
      plugins: { h: { rules: { [name]: eslintRuleOf(name, rule) } } },
      rules: { [`h/${name}`]: 'error' },
    },
  ];
}

/** Output of migrate-schedule (fixed) and the message ids no-suspicious-duration reports on it. */
function migrateThenCheck(code: string): {
  readonly output: string;
  readonly findings: readonly string[];
} {
  const linter = new Linter();
  const fixed = linter.verifyAndFix(
    `${CROSS_HEADER}${code}`,
    configFor('migrate-schedule', migrateScheduleRule),
    'src/sample.ts',
  );
  const messages = linter.verify(
    fixed.output,
    configFor('no-suspicious-duration', noSuspiciousDurationRule),
    'src/sample.ts',
  );
  return {
    output: fixed.output.slice(CROSS_HEADER.length),
    findings: messages.map((message) => message.messageId ?? message.message),
  };
}

describe('migrate-schedule output under no-suspicious-duration', () => {
  it('[T-1051] the migrated output passes no-suspicious-duration', () => {
    const result = migrateThenCheck(
      "Effect.retry(x, { times: 2, schedule: Schedule.spaced('10 millis') });",
    );
    expect(result.output).toBe(
      'retry(x, { times: 2, delay: 10 /* ms */, retryOnError: () => true });',
    );
    expect(result.findings).toEqual([]);
  });

  it('[T-1051] a bare small number has no unit, so no-suspicious-duration still reports the output', () => {
    const result = migrateThenCheck(
      'Effect.retry(x, { times: 2, schedule: Schedule.spaced(10) });',
    );
    expect(result.output).toBe('retry(x, { times: 2, delay: 10, retryOnError: () => true });');
    expect(result.findings).toEqual(['suspiciousDuration']);
  });
});
