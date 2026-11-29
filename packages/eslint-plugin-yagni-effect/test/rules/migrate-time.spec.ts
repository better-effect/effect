/*
# Feature: yagni-effect/migrate-time (packages/eslint-plugin-yagni-effect, src/rules/migrate-time.ts)

Task T-325. Rule kind: migration. Mode: syntax. Fix: auto and manual. Core facts (core.d.ts section 3): all durations are plain milliseconds (D-21); `now()` and `sleep(ms)` are members of the op context, not standalone exports (VERIFY V-13), so a time effect outside an op body gets wrapped in `op()(async ({ now, sleep }) => ...)`.

Rewrites:
- `Duration.millis(n)` becomes `n`; `Duration.seconds(n)` becomes `n * 1_000`; `Duration.minutes(n)` becomes `n * 60_000`; `Duration.zero` becomes `0`; `Duration.toMillis(d)` becomes `d` (a duration already is a number). A numeric literal argument is folded: `Duration.seconds(2)` becomes `2_000`. A non-trivial argument expression is parenthesised before multiplying.
- Strings are converted only for the form `'<int> millis|seconds|minutes'` with singular or plural unit (D-YE-21). Any other string (templates, other units, compound forms) is manual.
- The type `Duration.Duration` becomes `number`.
- `Effect.sleep(d)` outside a generator becomes `op()(async ({ sleep }) => { await sleep(<ms>); })`. `Clock.currentTimeMillis` outside a generator becomes `op()(async ({ now }) => now())`. Inside `Effect.gen` / `Effect.fn` the generator rule owns both (D-YE-05).
- The `Clock.Clock` service, `TestClock` and a layer that provides them are manual: the run takes `{ clock }` in its context.
- Nested constructors are rewritten inner-first: `Duration.toMillis(Duration.seconds(2))` first gives `Duration.toMillis(2_000)`, then `2_000`.

Message ids: `autoDuration`, `autoDurationType`, `autoSleep`, `autoClock` (auto), `manualClock`, `manualDuration` (no fix). Guide anchor `#time`. Imports are not edited here (D-YE-06). How to read this file: each scenario is a gherkin block followed by fenced `ts` blocks (source, then expected output). Unit tests are generated from this BDD description.

Background:
```gherkin
Background:
  Given the rule `yagni-effect/migrate-time` is enabled at severity error
  And the file under lint is `src/sample.ts` with `Effect`, `Clock`, `Duration`, `Layer` imported from effect
  And the host is any of oxlint, ESLint 10 or rslint
```

## Auto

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
  Then it reports `autoSleep` and the output is the second block
```
```ts
const nap = Effect.sleep('250 millis');
```
```ts
const nap = op()(async ({ sleep }) => { await sleep(250); });
```

```gherkin
@rule:migrate-time @fix:auto @map:Effect.sleep @D-YE-21
Scenario: singular and plural units
  Given `'1 second'`, `'2 minutes'` and `'30 seconds'`
  When the rule runs with --fix
  Then each string becomes its millisecond value
```
```ts
const a = Effect.sleep('1 second');
const b = Effect.sleep('2 minutes');
const c = Effect.sleep(Duration.seconds(30));
```
```ts
const a = op()(async ({ sleep }) => { await sleep(1_000); });
const b = op()(async ({ sleep }) => { await sleep(120_000); });
const c = op()(async ({ sleep }) => { await sleep(30_000); });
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
Effect.map(op()(async ({ now }) => now()), (t) => t - s);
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

## Manual

```gherkin
@rule:migrate-time @fix:manual @map:Clock.Clock @D-YE-05 @pr55:test/fixtures.ts:12
Scenario: Clock service layer and TestClock
  Given the fixed-clock fixture layer
  When the rule runs
  Then it reports `manualClock` at 1:15 with link `#time`, hint "pass { clock } in the RunContext", and offers no fix
```
```ts
const fixedClockLayer = Layer.succeed(Clock.Clock, fixed);
```

```gherkin
@rule:migrate-time @fix:manual @map:TestClock @D-YE-05
Scenario: TestClock members are reported
  Given `TestClock.adjust(1000)`
  When the rule runs
  Then it reports `manualClock` and the hint names `fakeClock` from `@better-effect/test`
```
```ts
TestClock.adjust(1000);
```

```gherkin
@rule:migrate-time @fix:manual @map:Effect.sleep @D-YE-21
Scenario: a non-literal string duration
  Given a template literal duration
  When the rule runs
  Then it reports `manualDuration` and offers no fix
```
```ts
const nap = Effect.sleep(`${n} seconds`);
```

```gherkin
@rule:migrate-time @fix:manual @map:Duration.seconds @D-YE-21
Scenario: a compound or unsupported duration string
  Given `'1 hour'` and `'1 minute 30 seconds'`
  When the rule runs
  Then each reports `manualDuration`
```
```ts
const a = Effect.sleep('1 hour');
const b = Effect.sleep('1 minute 30 seconds');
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
  Given `const D = 250`
  When the rule runs
  Then it reports 0 diagnostics
```
```ts
const D = 250;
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

Unit tests are generated from this BDD description.
*/

import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateTimeRule } from '../../src/rules/migrate-time.ts';

// The feature omits imports from its examples and says the file imports Effect, Clock, Duration and Layer
// from effect (Background); this header is prepended to code and output of those scenarios.
const HEADER = "import { Clock, Duration, Effect, Layer } from 'effect';\n";
const withHeader = (code: string): string => `${HEADER}${code}`;

const valid: ValidCase[] = [
  {
    name: '[migrate-time] inside a generator the generator rule owns Clock.currentTimeMillis',
    code: withHeader(
      'Effect.gen(function* () { const t = yield* Clock.currentTimeMillis; return t; });',
    ),
  },
  { name: '[migrate-time] already migrated', code: 'const D = 250;' },
  {
    name: '[migrate-time] a Duration helper from another library',
    code: ["import { Duration } from 'luxon';", 'const d = Duration.fromMillis(250);'].join('\n'),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[migrate-time] Duration constructors',
    code: withHeader(
      [
        'const D = Duration.millis(250);',
        'const S = Duration.seconds(n);',
        'const Z = Duration.zero;',
      ].join('\n'),
    ),
    errors: [report('autoDuration'), report('autoDuration'), report('autoDuration')],
    output: withHeader(['const D = 250;', 'const S = n * 1_000;', 'const Z = 0;'].join('\n')),
  },
  {
    name: '[migrate-time] minutes and literal folding',
    code: withHeader(
      [
        'const A = Duration.minutes(2);',
        'const B = Duration.minutes(m);',
        'const C = Duration.seconds(5);',
      ].join('\n'),
    ),
    errors: [report('autoDuration'), report('autoDuration'), report('autoDuration')],
    output: withHeader(
      ['const A = 120_000;', 'const B = m * 60_000;', 'const C = 5_000;'].join('\n'),
    ),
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
    errors: [report('autoSleep')],
    output: withHeader('const nap = op()(async ({ sleep }) => { await sleep(250); });'),
  },
  {
    name: '[migrate-time] singular and plural units',
    code: withHeader(
      [
        "const a = Effect.sleep('1 second');",
        "const b = Effect.sleep('2 minutes');",
        'const c = Effect.sleep(Duration.seconds(30));',
      ].join('\n'),
    ),
    errors: [report('autoSleep'), report('autoSleep'), report('autoSleep')],
    output: withHeader(
      [
        'const a = op()(async ({ sleep }) => { await sleep(1_000); });',
        'const b = op()(async ({ sleep }) => { await sleep(120_000); });',
        'const c = op()(async ({ sleep }) => { await sleep(30_000); });',
      ].join('\n'),
    ),
  },
  {
    name: '[migrate-time] Clock.currentTimeMillis outside a generator',
    code: withHeader('Effect.map(Clock.currentTimeMillis, (t) => t - s);'),
    errors: [report('autoClock')],
    output: withHeader('Effect.map(op()(async ({ now }) => now()), (t) => t - s);'),
  },
  {
    name: '[migrate-time] nested toMillis is rewritten inner-first (pass 1)',
    code: withHeader('const ms = Duration.toMillis(Duration.seconds(2));'),
    errors: [report('autoDuration'), report('autoDuration')],
    output: withHeader('const ms = Duration.toMillis(2_000);'),
    followUp: true,
  },
  {
    name: '[migrate-time] nested toMillis is rewritten inner-first (pass 2 removes toMillis)',
    code: withHeader('const ms = Duration.toMillis(2_000);'),
    errors: [report('autoDuration')],
    output: withHeader('const ms = 2_000;'),
  },
  {
    name: '[migrate-time] Duration type annotations become number',
    code: withHeader('function wait(d: Duration.Duration): Duration.Duration { return d; }'),
    errors: [report('autoDurationType'), report('autoDurationType')],
    output: withHeader('function wait(d: number): number { return d; }'),
  },
  {
    name: '[migrate-time] a module-level delay constant',
    code: withHeader('const RETRY_DELAY = Duration.millis(250);'),
    errors: [report('autoDuration')],
    output: withHeader('const RETRY_DELAY = 250;'),
  },
  {
    name: '[migrate-time] Clock service layer and TestClock',
    code: withHeader('const fixedClockLayer = Layer.succeed(Clock.Clock, fixed);'),
    errors: [report('manualClock')],
    output: null,
  },
  {
    name: '[migrate-time] TestClock members are reported',
    code: withHeader('TestClock.adjust(1000);'),
    errors: [report('manualClock')],
    output: null,
  },
  {
    name: '[migrate-time] a non-literal string duration',
    code: withHeader('const nap = Effect.sleep(`${n} seconds`);'),
    errors: [report('manualDuration')],
    output: null,
  },
  {
    name: '[migrate-time] a compound or unsupported duration string',
    code: withHeader(
      ["const a = Effect.sleep('1 hour');", "const b = Effect.sleep('1 minute 30 seconds');"].join(
        '\n',
      ),
    ),
    errors: [report('manualDuration'), report('manualDuration')],
    output: null,
  },
];

runRuleCases('migrate-time', migrateTimeRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });
