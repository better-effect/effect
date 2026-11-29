/*
# Feature: yagni-effect/migrate-schedule (packages/eslint-plugin-yagni-effect, src/rules/migrate-schedule.ts)

Task T-331. Rule kind: migration. Mode: syntax. Fix: auto and suggest. Target: `retry(op, { times, delay | policy, retryIf, retryOnError })` and `repeat(op, ...)` from `@better-effect/schedule`, plus the policy constructors `exponential`, `fixed`, `jitter` (see `ai-plans/bdd/schedule/retry.feature.md`, `policies.feature.md`).

Semantics that drive the rewrites:
- Effect's `retry` with `times` retries that many times after the first attempt, the same counting as better-effect (`times: 3` gives four attempts).
- `Schedule.spaced(d)` is a constant wait between attempts, which is `delay: <ms>`. `Schedule.recurs(n)` is a limit, which is `times: n`. `Schedule.exponential(base, factor)` has no jitter, so the target spells `jitter: false` to keep the timing (final policy signature: VERIFY V-11).
- `Schedule.fixed(d)` aligns attempts to a fixed interval and is not the same as a constant wait, so it is manual even though a `fixed` policy exists.
- Effect's `retry` with neither a limit nor a schedule retries forever; better-effect requires a bound, so that call is manual.
- Duration arguments follow D-YE-21: `Duration.millis(n)` and simple strings are converted, anything else is manual.
- Inside `Effect.gen` the generator rule owns the surrounding yield (D-YE-05).

Message ids: `autoRetry`, `autoRepeat` (auto), `suggestRetryOnValue` (suggestion id `retryOnValue`, guide `#retry-on-value`), `manualSchedule` (no fix, guide `#retry`), `manualRetryUnbounded` (no fix, guide `#retry`). Guide anchor `#retry`. Imports are not edited here (D-YE-06). How to read this file: each scenario is a gherkin block followed by fenced `ts` blocks (source, then expected output). Unit tests are generated from this BDD description.

Background:
```gherkin
Background:
  Given the rule `yagni-effect/migrate-schedule` is enabled at severity error
  And the file under lint is `src/sample.ts` with `Effect`, `Schedule`, `Duration` imported from effect
  And the host is any of oxlint, ESLint 10 or rslint
```

## Auto

```gherkin
@rule:migrate-schedule @fix:auto @map:Effect.retry @D-YE-05 @D-YE-21 @pr55:src/delivery.ts:153
Scenario: times combined with spaced
  Given the source below
  When the rule runs with --fix
  Then it reports `autoRetry` at 1:1 and the output is the second block
```
```ts
Effect.retry(attempt, { times: 1, schedule: Schedule.spaced(Duration.millis(250)) });
```
```ts
retry(attempt, { times: 1, delay: 250 });
```

```gherkin
@rule:migrate-schedule @fix:auto @map:Effect.retry @D-YE-21 @pr55:src/delivery.ts:153
Scenario: spaced with a named constant keeps the constant
  Given `Schedule.spaced(RETRY_DELAY)` where `RETRY_DELAY` was converted to a number by migrate-time
  When the rule runs with --fix
  Then the identifier is used as the delay
```
```ts
Effect.retry(attempt, { times: 1, schedule: Schedule.spaced(RETRY_DELAY) });
```
```ts
retry(attempt, { times: 1, delay: RETRY_DELAY });
```

```gherkin
@rule:migrate-schedule @fix:auto @map:Schedule.recurs @D-YE-05
Scenario: a schedule only, recurs
  Given `Effect.retry(x, Schedule.recurs(3))`
  When the rule runs with --fix
  Then the limit becomes `times`
```
```ts
Effect.retry(x, Schedule.recurs(3));
```
```ts
retry(x, { times: 3 });
```

```gherkin
@rule:migrate-schedule @fix:auto @map:Schedule.exponential @D-YE-21
Scenario: exponential
  Given `Schedule.exponential('100 millis', 2)`
  When the rule runs with --fix
  Then the policy is spelled out with `jitter: false`
```
```ts
Effect.retry(x, { times: 5, schedule: Schedule.exponential('100 millis', 2) });
```
```ts
retry(x, { times: 5, policy: exponential({ base: 100, factor: 2, jitter: false }) });
```

```gherkin
@rule:migrate-schedule @fix:auto @map:Schedule.exponential @D-YE-21
Scenario: exponential without a factor uses Effect's default factor 2
  Given `Schedule.exponential(Duration.millis(50))`
  When the rule runs with --fix
  Then `factor: 2` is written explicitly
```
```ts
Effect.retry(x, { times: 2, schedule: Schedule.exponential(Duration.millis(50)) });
```
```ts
retry(x, { times: 2, policy: exponential({ base: 50, factor: 2, jitter: false }) });
```

```gherkin
@rule:migrate-schedule @fix:auto @map:Effect.retry @D-YE-05
Scenario: times alone retries immediately
  Given `Effect.retry(x, { times: 3 })`
  When the rule runs with --fix
  Then an explicit `delay: 0` is added, because the better-effect default would wait
```
```ts
Effect.retry(x, { times: 3 });
```
```ts
retry(x, { times: 3, delay: 0 });
```

```gherkin
@rule:migrate-schedule @fix:auto @map:Effect.retry @D-YE-05
Scenario: times 0 is kept
  Given `{ times: 0 }`
  When the rule runs with --fix
  Then `times: 0` is kept (a single attempt)
```
```ts
Effect.retry(x, { times: 0, schedule: Schedule.spaced(10) });
```
```ts
retry(x, { times: 0, delay: 10 });
```

```gherkin
@rule:migrate-schedule @fix:auto @map:Effect.repeat @D-YE-05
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

## Suggest

```gherkin
@rule:migrate-schedule @fix:suggest @map:Effect.retry @D-YE-05 @pr55:src/delivery.ts:131
Scenario: the fake-error retry-on-value pattern (after the other rules ran)
  Given an op that fails with a local `Retryable` error to force a retry, wrapped by `retry` and recovered by tag
  When the rule runs with suggestions applied
  Then it reports `suggestRetryOnValue`, the autofix output equals the input
  And suggestion `retryOnValue` turns the check into `retryIf` on the value, removes the `recover` wrapper and deletes the local `Retryable` class when it has no other use
```
```ts
const attempt = op<{ errors: Retryable }>()(async ({ fail }) => {
  const last = await send();
  if (isRetryable(last)) return fail(new Retryable({ outcome: last }));
  return last;
});
export const out = recover(retry(attempt, { times: 1, delay: 250 }), { Retryable: (e) => e.outcome });
```
```ts
const attempt = op()(async () => {
  const last = await send();
  return last;
});
export const out = retry(attempt, { times: 1, delay: 250, retryIf: (last) => isRetryable(last) });
```

```gherkin
@rule:migrate-schedule @fix:suggest @map:Effect.retry @D-YE-05
Scenario: the pattern is not offered when the fake error is also thrown elsewhere
  Given the local error class is constructed in two places
  When the rule runs with suggestions applied
  Then it reports `suggestRetryOnValue` without a suggestion and the guide link explains the manual step
```
```ts
class Retryable extends Tagged('Retryable') {}
const a = op<{ errors: Retryable }>()(async ({ fail }) => fail(new Retryable()));
const b = op<{ errors: Retryable }>()(async ({ fail }) => fail(new Retryable()));
export const out = recover(retry(a, { times: 1, delay: 5 }), { Retryable: () => 0 });
```

```gherkin
@rule:migrate-schedule @fix:suggest @map:Effect.retry @D-YE-05 @T-390
Scenario: retry-on-value is still suggested when the error class is also used in a type annotation
  Given the fake-error pattern plus `let last: Retryable | undefined;` elsewhere in the module
  When the rule runs
  Then the retry-on-value suggestion is offered
  And the class stays, because the annotation still refers to it
```
```ts
class Retryable extends Tagged('Retryable') {}
let last: Retryable | undefined;
const attempt = op<{ errors: Retryable }>()(async ({ fail }) => {
  const last = await send();
  if (isRetryable(last)) return fail(new Retryable({ outcome: last }));
  return last;
});
export const out = recover(retry(attempt, { times: 1, delay: 250 }), { Retryable: (e) => e.outcome });
```
```ts
class Retryable extends Tagged('Retryable') {}
let last: Retryable | undefined;
const attempt = op()(async () => {
  const last = await send();
  return last;
});
export const out = retry(attempt, { times: 1, delay: 250, retryIf: (last) => isRetryable(last) });
```

```gherkin
@rule:migrate-schedule @fix:suggest @map:Effect.retry @D-YE-05 @T-390
Scenario: retry-on-value is not suggested when the error class is exported
  Given the fake-error pattern with `export class Retryable extends Tagged('Retryable') {}`
  When the rule runs
  Then no retry-on-value suggestion is offered (other modules may depend on the failure)
```
```ts
export class Retryable extends Tagged('Retryable') {}
const attempt = op<{ errors: Retryable }>()(async ({ fail }) => {
  const last = await send();
  if (isRetryable(last)) return fail(new Retryable({ outcome: last }));
  return last;
});
export const out = recover(retry(attempt, { times: 1, delay: 250 }), { Retryable: (e) => e.outcome });
```

```gherkin
@rule:migrate-schedule @fix:suggest @map:Effect.retry @D-YE-05 @T-390
Scenario: retry-on-value is not suggested when the error class is constructed outside the guarded fail
  Given the pattern plus a second `new Retryable(...)` in another function
  When the rule runs
  Then no retry-on-value suggestion is offered
```
```ts
class Retryable extends Tagged('Retryable') {}
function other() { return new Retryable({ outcome: 1 }); }
const attempt = op<{ errors: Retryable }>()(async ({ fail }) => {
  const last = await send();
  if (isRetryable(last)) return fail(new Retryable({ outcome: last }));
  return last;
});
export const out = recover(retry(attempt, { times: 1, delay: 250 }), { Retryable: (e) => e.outcome });
```

## Manual

```gherkin
@rule:migrate-schedule @fix:manual @map:Effect.retry @D-YE-05
Scenario: while and until predicates and composed schedules
  Given `{ while: (e) => e._tag === 'T' }` and a schedule built with `Schedule.intersect`
  When the rule runs
  Then each reports `manualSchedule` with link `#retry` and offers no fix
```
```ts
Effect.retry(x, { while: (e) => e._tag === 'T' });
Effect.retry(y, Schedule.intersect(Schedule.recurs(3), Schedule.spaced(10)));
```

```gherkin
@rule:migrate-schedule @fix:manual @map:Schedule.fixed @D-YE-05
Scenario: Schedule.fixed
  Given `Schedule.fixed('1 second')`
  When the rule runs
  Then it reports `manualSchedule`, because a fixed interval is aligned to start times and is not a constant wait
```
```ts
const every = Schedule.fixed('1 second');
```

```gherkin
@rule:migrate-schedule @fix:manual @map:Effect.retry @D-YE-05
Scenario: retry without a bound
  Given `Effect.retry(x, {})`
  When the rule runs
  Then it reports `manualRetryUnbounded` (Effect retries forever, better-effect requires a bound) and offers no fix
```
```ts
Effect.retry(x, {});
```

```gherkin
@rule:migrate-schedule @fix:manual @map:Effect.retry @D-YE-21
Scenario: a duration that cannot be converted
  Given `Schedule.spaced(`${n} seconds`)`
  When the rule runs
  Then it reports `manualSchedule` and offers no fix
```
```ts
Effect.retry(x, { times: 2, schedule: Schedule.spaced(`${n} seconds`) });
```

## Valid, idempotency, host parity

```gherkin
@rule:migrate-schedule @fix:none @D-YE-05
Scenario: already migrated
  Given `retry(x, { times: 3 })` imported from `@better-effect/schedule`
  When the rule runs
  Then it reports 0 diagnostics (the name is bound to the better-effect import, so it is not confused with an Effect call)
```
```ts
import { retry } from '@better-effect/schedule';
retry(x, { times: 3 });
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
  Then the output is `retry(x, { times: 3 })` byte for byte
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
import { migrateScheduleRule } from '../../src/rules/migrate-schedule.ts';

// The scenarios omit imports; the Background says `Effect`, `Schedule`, `Duration` are imported from effect.
// This header is prepended to code and output of the cases that need it (reports then sit on line 2).
const HEADER = "import { Duration, Effect, Schedule } from 'effect';\n";
const withHeader = (code: string): string => `${HEADER}${code}`;
const lines = (...rows: string[]): string => rows.join('\n');

const valid: ValidCase[] = [
  {
    name: '[migrate-schedule] already migrated',
    code: lines("import { retry } from '@better-effect/schedule';", 'retry(x, { times: 3 });'),
  },
  {
    name: '[migrate-schedule] a retry method of another library',
    code: withHeader('client.retry(x, { times: 3 });'),
  },
  {
    name: '[migrate-schedule] a local object named Effect (not imported from effect)',
    code: lines('const Effect = { retry: (a: number) => a };', 'Effect.retry(1);'),
  },
];

/** One auto scenario: `count` reports of `messageId` and the rewritten source. */
function auto(
  title: string,
  messageId: 'autoRetry' | 'autoRepeat',
  code: string,
  output: string,
  count = 1,
): InvalidCase {
  return {
    name: `[migrate-schedule] ${title}`,
    code: withHeader(code),
    errors: Array.from({ length: count }, () => report(messageId)),
    output: withHeader(output),
  };
}

/** One manual scenario: reports of `messageId` without a fix. */
function manual(
  title: string,
  messageId: 'manualSchedule' | 'manualRetryUnbounded',
  code: string,
  count = 1,
): InvalidCase {
  return {
    name: `[migrate-schedule] ${title}`,
    code: withHeader(code),
    errors: Array.from({ length: count }, () => report(messageId)),
    output: null,
  };
}

// The scenario shows the pattern after the other rules ran; the local error class it refers to is declared first.
const RETRYABLE_CLASS = "class Retryable extends Tagged('Retryable') {}";

// The fake-error pattern that follows the local class declaration in the T-390 scenarios.
const FAKE_ERROR_BODY = [
  'const attempt = op<{ errors: Retryable }>()(async ({ fail }) => {',
  '  const last = await send();',
  '  if (isRetryable(last)) return fail(new Retryable({ outcome: last }));',
  '  return last;',
  '});',
  'export const out = recover(retry(attempt, { times: 1, delay: 250 }), { Retryable: (e) => e.outcome });',
];

const invalid: InvalidCase[] = [
  {
    name: '[migrate-schedule] times combined with spaced',
    code: withHeader(
      'Effect.retry(attempt, { times: 1, schedule: Schedule.spaced(Duration.millis(250)) });',
    ),
    errors: [reportAt('autoRetry', 2, 1)],
    output: withHeader('retry(attempt, { times: 1, delay: 250 });'),
  },
  auto(
    'spaced with a named constant keeps the constant',
    'autoRetry',
    'Effect.retry(attempt, { times: 1, schedule: Schedule.spaced(RETRY_DELAY) });',
    'retry(attempt, { times: 1, delay: RETRY_DELAY });',
  ),
  auto(
    'a schedule only, recurs',
    'autoRetry',
    'Effect.retry(x, Schedule.recurs(3));',
    'retry(x, { times: 3 });',
  ),
  auto(
    'exponential',
    'autoRetry',
    "Effect.retry(x, { times: 5, schedule: Schedule.exponential('100 millis', 2) });",
    'retry(x, { times: 5, policy: exponential({ base: 100, factor: 2, jitter: false }) });',
  ),
  auto(
    "exponential without a factor uses Effect's default factor 2",
    'autoRetry',
    'Effect.retry(x, { times: 2, schedule: Schedule.exponential(Duration.millis(50)) });',
    'retry(x, { times: 2, policy: exponential({ base: 50, factor: 2, jitter: false }) });',
  ),
  auto(
    'times alone retries immediately',
    'autoRetry',
    'Effect.retry(x, { times: 3 });',
    'retry(x, { times: 3, delay: 0 });',
  ),
  auto(
    'times 0 is kept',
    'autoRetry',
    'Effect.retry(x, { times: 0, schedule: Schedule.spaced(10) });',
    'retry(x, { times: 0, delay: 10 });',
  ),
  {
    name: '[migrate-schedule] repeat with recurs and spaced',
    code: withHeader('Effect.repeat(x, { times: 2, schedule: Schedule.spaced(1000) });'),
    errors: [reportAt('autoRepeat', 2, 1)],
    output: withHeader('repeat(x, { times: 2, delay: 1000 });'),
  },
  {
    name: '[migrate-schedule] the fake-error retry-on-value pattern (after the other rules ran)',
    code: withHeader(
      lines(
        RETRYABLE_CLASS,
        'const attempt = op<{ errors: Retryable }>()(async ({ fail }) => {',
        '  const last = await send();',
        '  if (isRetryable(last)) return fail(new Retryable({ outcome: last }));',
        '  return last;',
        '});',
        'export const out = recover(retry(attempt, { times: 1, delay: 250 }), { Retryable: (e) => e.outcome });',
      ),
    ),
    errors: [
      reportWithSuggestions('suggestRetryOnValue', [
        {
          messageId: 'retryOnValue',
          output: withHeader(
            lines(
              'const attempt = op()(async () => {',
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
    name: '[migrate-schedule] the pattern is not offered when the fake error is also thrown elsewhere',
    code: withHeader(
      lines(
        RETRYABLE_CLASS,
        'const a = op<{ errors: Retryable }>()(async ({ fail }) => fail(new Retryable()));',
        'const b = op<{ errors: Retryable }>()(async ({ fail }) => fail(new Retryable()));',
        'export const out = recover(retry(a, { times: 1, delay: 5 }), { Retryable: () => 0 });',
      ),
    ),
    errors: [reportWithSuggestions('suggestRetryOnValue', [])],
    output: null,
  },
  {
    name: '[migrate-schedule] retry-on-value is still suggested when the error class is also used in a type annotation',
    code: withHeader(
      lines(RETRYABLE_CLASS, 'let last: Retryable | undefined;', ...FAKE_ERROR_BODY),
    ),
    errors: [
      reportWithSuggestions('suggestRetryOnValue', [
        {
          messageId: 'retryOnValue',
          output: withHeader(
            lines(
              RETRYABLE_CLASS,
              'let last: Retryable | undefined;',
              'const attempt = op()(async () => {',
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
    name: '[migrate-schedule] retry-on-value is not suggested when the error class is exported',
    code: withHeader(lines(`export ${RETRYABLE_CLASS}`, ...FAKE_ERROR_BODY)),
    errors: [reportWithSuggestions('suggestRetryOnValue', [])],
    output: null,
  },
  {
    name: '[migrate-schedule] retry-on-value is not suggested when the error class is constructed outside the guarded fail',
    code: withHeader(
      lines(
        RETRYABLE_CLASS,
        'function other() { return new Retryable({ outcome: 1 }); }',
        ...FAKE_ERROR_BODY,
      ),
    ),
    errors: [reportWithSuggestions('suggestRetryOnValue', [])],
    output: null,
  },
  manual(
    'while and until predicates and composed schedules',
    'manualSchedule',
    lines(
      "Effect.retry(x, { while: (e) => e._tag === 'T' });",
      'Effect.retry(y, Schedule.intersect(Schedule.recurs(3), Schedule.spaced(10)));',
    ),
    2,
  ),
  manual('Schedule.fixed', 'manualSchedule', "const every = Schedule.fixed('1 second');"),
  manual('retry without a bound', 'manualRetryUnbounded', 'Effect.retry(x, {});'),
  manual(
    'a duration that cannot be converted',
    'manualSchedule',
    'Effect.retry(x, { times: 2, schedule: Schedule.spaced(`${n} seconds`) });',
  ),
];

runRuleCases(
  'migrate-schedule',
  migrateScheduleRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
