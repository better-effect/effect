/*
# Feature: yagni-effect/migrate-concurrency (packages/eslint-plugin-yagni-effect, src/rules/migrate-concurrency.ts)

Task T-328. Rule kind: migration. Mode: syntax. Fix: auto, suggest and manual.

Targets (core.d.ts section 7): `all(ops, { concurrency })`, `race(ops)`, `timeout(op, ms, { orElse })`; `fork` and fibers have no direct counterpart (`scope` / `s.spawn`).

Decisions and facts:
- D-YE-10: Effect runs `forEach` / `all` sequentially unless told otherwise, while better-effect's `all` default is unbounded. So a call without `concurrency` gets an explicit `{ concurrency: 1 }`; a given `concurrency` value (a number or `'unbounded'`) is kept verbatim. `'inherit'` is manual.
- `Effect.forEach(xs, f, o)` becomes `all(xs.map(f), o)`; the callback is passed as written, so an index parameter `(x, i)` still works because `Array.prototype.map` passes it. `Effect.all(x, o)` keeps its first argument (array, tuple or record).
- Syntax-only iterable rule (D-YE-01, same output in all hosts): the first argument is mapped with `.map` directly, and spread to `[...xs]` only when it is syntactically a `new Set(...)`, `new Map(...)`, or a call of `.values()`, `.keys()` or `.entries()`. A typed host additionally offers suggestion `spreadIterable` when the checker says the argument is not an array (see scenario). This resolves the conflict in the task list between "always spread" and the array-shaped router example.
- `Effect.timeoutOrElse(x, { duration, orElse })` becomes `timeout(x, ms, { orElse })`; an `orElse` that returns `Effect.succeed(v)` becomes `() => v` (callback-return ownership belongs to this rule, D-YE-05). The option names are `duration` and `orElse` (VERIFY V-06 is settled in T-301). `Effect.timeout(x, d)` changes the failure type to `Timeout`, so it is only a suggestion.
- `Effect.race(a, b)` and `Effect.raceAll([a, b])` become `race([a, b])`.
- `discard: true` becomes `map(all(...), () => undefined)` (an op that yields no list).

Message ids: `autoAll`, `autoRace`, `autoTimeoutOrElse` (auto), `suggestTimeout` (suggestion id `timeout`, guide `#timeout`), `suggestSpreadIterable` (typed, suggestion id `spreadIterable`), `manualConcurrency`, `manualFork` (no fix). Guide anchor `#concurrency`.

Imports are not edited here (D-YE-06). How to read this file: each scenario is a gherkin block followed by fenced `ts` blocks (source, then expected output). Unit tests are generated from this BDD description.

Background:
```gherkin
Background:
  Given the rule `yagni-effect/migrate-concurrency` is enabled at severity error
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
@rule:migrate-concurrency @fix:auto @map:Effect.timeoutOrElse @D-YE-05 @pr55:src/delivery.ts:90
Scenario: timeoutOrElse with a succeed fallback
  Given the source below
  When the rule runs with --fix
  Then the duration is converted to milliseconds, the succeed wrapper in `orElse` is removed, and it reports `autoTimeoutOrElse`
```
```ts
Effect.timeoutOrElse(send, { duration: Duration.millis(ms), orElse: () => Effect.succeed({ status: 0, error: 'timeout' }) });
```
```ts
timeout(send, ms, { orElse: () => ({ status: 0, error: 'timeout' }) });
```

```gherkin
@rule:migrate-concurrency @fix:auto @map:Effect.timeoutOrElse @D-YE-21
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
@rule:migrate-concurrency @fix:auto @map:Effect.raceAll @D-YE-05
Scenario: race and raceAll
  Given one call of each spelling
  When the rule runs with --fix
  Then both become `race` over an array
```
```ts
Effect.raceAll([a, b]);
Effect.race(a, b);
```
```ts
race([a, b]);
race([a, b]);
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

## Suggest

```gherkin
@rule:migrate-concurrency @fix:suggest @map:Effect.timeout @D-YE-05
Scenario: timeout changes the failure type to Timeout
  Given `Effect.timeout(x, '5 seconds')`
  When the rule runs with suggestions applied
  Then it reports `suggestTimeout` with link `#timeout`, the autofix output equals the input
  And the suggestion is `timeout(x, 5_000)` with the note that the typed failure union now contains `Timeout`
```
```ts
Effect.timeout(x, '5 seconds');
```
```ts
timeout(x, 5_000);
```

```gherkin
@rule:migrate-concurrency @fix:suggest @map:Effect.forEach @D-YE-01
Scenario: typed hosts suggest spreading a non-array iterable
  Given `Effect.forEach(set, f)` where the checker says `set` is a `Set<string>`
  When the rule runs with suggestions applied in ESLint typed mode or rslint
  Then the autofix output is `all(set.map(f), { concurrency: 1 })` (same as oxlint)
  And suggestion `spreadIterable` replaces `set.map(f)` by `[...set].map(f)`
  And oxlint offers no such suggestion
```
```ts
Effect.forEach(set, f);
```
```ts
all([...set].map(f), { concurrency: 1 });
```

```gherkin
@rule:migrate-concurrency @fix:suggest @map:Effect.timeoutOrElse @D-YE-05
Scenario: timeoutOrElse whose fallback is not a succeed
  Given an `orElse` that returns an op call
  When the rule runs with suggestions applied
  Then the callee and duration are converted by autofix-less suggestion only, because the handler's result type changes, and the handler text is kept
```
```ts
Effect.timeoutOrElse(send, { duration: 1000, orElse: () => fallbackOp });
```
```ts
timeout(send, 1000, { orElse: () => fallbackOp });
```

## Manual

```gherkin
@rule:migrate-concurrency @fix:manual @map:Effect.forEach @D-YE-10
Scenario: inherited concurrency
  Given `{ concurrency: 'inherit' }`
  When the rule runs
  Then it reports `manualConcurrency` and offers no fix
```
```ts
Effect.forEach(xs, f, { concurrency: 'inherit' });
```

```gherkin
@rule:migrate-concurrency @fix:manual @map:Effect.fork @D-YE-05
Scenario: fork and fibers
  Given `Effect.fork(job)` and `Fiber.join(f)`
  When the rule runs
  Then each reports `manualFork` with the hint "use scope and s.spawn" and link `#concurrency`, and offers no fix
```
```ts
Effect.fork(job);
Fiber.join(f);
```

```gherkin
@rule:migrate-concurrency @fix:manual @map:Effect.all @D-YE-10
Scenario: all with a result-shape option
  Given `Effect.all(xs, { mode: 'either' })`
  When the rule runs
  Then it reports `manualConcurrency` with the hint that `allSettled` has a different shape
```
```ts
Effect.all(xs, { mode: 'either' });
```

## Valid, idempotency, host parity

```gherkin
@rule:migrate-concurrency @fix:none @D-YE-10
Scenario: already migrated
  Given `all(xs.map(f), { concurrency: 1 })`
  When the rule runs
  Then it reports 0 diagnostics
```
```ts
all(xs.map(f), { concurrency: 1 });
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
import { report, reportAt, reportWithSuggestions } from '../support/cases.ts';
import { migrateConcurrencyRule } from '../../src/rules/migrate-concurrency.ts';

// The scenarios omit imports; the Background says `Effect`, `Duration`, `Fiber` are imported from effect.
// This header is prepended to code and output of the cases that need it (reports then sit on line 2).
const HEADER = "import { Duration, Effect, Fiber } from 'effect';\n";
const withHeader = (code: string): string => `${HEADER}${code}`;
const lines = (...rows: string[]): string => rows.join('\n');

const valid: ValidCase[] = [
  {
    name: '[migrate-concurrency] already migrated',
    code: withHeader('all(xs.map(f), { concurrency: 1 });'),
  },
  {
    name: '[migrate-concurrency] Promise.all is not an effect call',
    code: withHeader('Promise.all(xs.map(f));'),
  },
  {
    name: '[migrate-concurrency] a local object named Effect (not imported from effect)',
    code: lines('const Effect = { forEach: (a: number) => a };', 'Effect.forEach(1);'),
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
    name: `[migrate-concurrency] ${title}`,
    code: withHeader(code),
    errors: Array.from({ length: count }, () => report(messageId)),
    output: withHeader(output),
  };
}

/** One manual scenario: reports without a fix. */
function manual(title: string, code: string, count = 1): InvalidCase {
  return {
    name: `[migrate-concurrency] ${title}`,
    code: withHeader(code),
    errors: Array.from({ length: count }, () => report('manualConcurrency')),
    output: null,
  };
}

const invalid: InvalidCase[] = [
  {
    name: '[migrate-concurrency] forEach with unbounded concurrency',
    code: withHeader("Effect.forEach(targets, (t) => deliver(t), { concurrency: 'unbounded' });"),
    errors: [reportAt('autoAll', 2, 1)],
    output: withHeader("all(targets.map((t) => deliver(t)), { concurrency: 'unbounded' });"),
  },
  auto(
    "forEach without options keeps Effect's sequential default",
    'autoAll',
    'Effect.forEach(xs, f);',
    'all(xs.map(f), { concurrency: 1 });',
  ),
  auto(
    'forEach with options lacking concurrency',
    'autoAll',
    'Effect.forEach(xs, f, { batching: true });',
    'all(xs.map(f), { batching: true, concurrency: 1 });',
  ),
  auto(
    'forEach with a numeric concurrency and an index parameter',
    'autoAll',
    'Effect.forEach(xs, (x, i) => run(x, i), { concurrency: 4 });',
    'all(xs.map((x, i) => run(x, i)), { concurrency: 4 });',
  ),
  auto(
    'forEach with discard',
    'autoAll',
    'Effect.forEach(xs, f, { concurrency: 2, discard: true });',
    'map(all(xs.map(f), { concurrency: 2 }), () => undefined);',
  ),
  auto(
    'all over a record or tuple keeps its first argument',
    'autoAll',
    'Effect.all({ a, b }, { concurrency: 2 });',
    'all({ a, b }, { concurrency: 2 });',
  ),
  auto(
    'all without options gets the explicit sequential default',
    'autoAll',
    'Effect.all([a, b]);',
    'all([a, b], { concurrency: 1 });',
  ),
  {
    name: '[migrate-concurrency] timeoutOrElse with a succeed fallback',
    code: withHeader(
      "Effect.timeoutOrElse(send, { duration: Duration.millis(ms), orElse: () => Effect.succeed({ status: 0, error: 'timeout' }) });",
    ),
    errors: [reportAt('autoTimeoutOrElse', 2, 1)],
    output: withHeader("timeout(send, ms, { orElse: () => ({ status: 0, error: 'timeout' }) });"),
  },
  auto(
    'timeoutOrElse with a simple string duration',
    'autoTimeoutOrElse',
    "Effect.timeoutOrElse(send, { duration: '5 seconds', orElse: () => Effect.succeed(null) });",
    'timeout(send, 5_000, { orElse: () => null });',
  ),
  auto(
    'race and raceAll',
    'autoRace',
    lines('Effect.raceAll([a, b]);', 'Effect.race(a, b);'),
    lines('race([a, b]);', 'race([a, b]);'),
    2,
  ),
  auto(
    'a syntactically non-array iterable is spread',
    'autoAll',
    'Effect.forEach(new Set(ids), f);',
    'all([...new Set(ids)].map(f), { concurrency: 1 });',
  ),
  {
    name: '[migrate-concurrency] timeout changes the failure type to Timeout',
    code: withHeader("Effect.timeout(x, '5 seconds');"),
    errors: [
      reportWithSuggestions('suggestTimeout', [
        { messageId: 'timeout', output: withHeader('timeout(x, 5_000);') },
      ]),
    ],
    output: null,
  },
  {
    name: '[migrate-concurrency] timeoutOrElse whose fallback is not a succeed',
    code: withHeader('Effect.timeoutOrElse(send, { duration: 1000, orElse: () => fallbackOp });'),
    errors: [
      reportWithSuggestions('suggestTimeout', [
        {
          messageId: 'timeout',
          output: withHeader('timeout(send, 1000, { orElse: () => fallbackOp });'),
        },
      ]),
    ],
    output: null,
  },
  manual('inherited concurrency', "Effect.forEach(xs, f, { concurrency: 'inherit' });"),
  manual('all with a result-shape option', "Effect.all(xs, { mode: 'either' });"),
  {
    name: '[migrate-concurrency] fork and fibers',
    code: withHeader(lines('Effect.fork(job);', 'Fiber.join(f);')),
    errors: [report('manualFork'), report('manualFork')],
    output: null,
  },
];

runRuleCases(
  'migrate-concurrency',
  migrateConcurrencyRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

// Typed mode (ESLint with projectService only; oxlint has no type information, D-YE-01).
const typedInvalid: InvalidCase[] = [
  {
    name: '[migrate-concurrency] typed hosts suggest spreading a non-array iterable',
    code: lines(
      "import { Effect } from 'effect';",
      'declare const set: Set<string>;',
      'declare const f: (s: string) => Effect<void>;',
      'Effect.forEach(set, f);',
    ),
    errors: [
      reportWithSuggestions('autoAll', [
        {
          messageId: 'spreadIterable',
          output: lines(
            "import { Effect } from 'effect';",
            'declare const set: Set<string>;',
            'declare const f: (s: string) => Effect<void>;',
            'all([...set].map(f), { concurrency: 1 });',
          ),
        },
      ]),
    ],
    output: lines(
      "import { Effect } from 'effect';",
      'declare const set: Set<string>;',
      'declare const f: (s: string) => Effect<void>;',
      'all(set.map(f), { concurrency: 1 });',
    ),
  },
  {
    name: '[migrate-concurrency] typed hosts offer no spread suggestion for an array',
    code: lines(
      "import { Effect } from 'effect';",
      'declare const xs: string[];',
      'declare const f: (s: string) => Effect<void>;',
      'Effect.forEach(xs, f);',
    ),
    errors: [reportWithSuggestions('autoAll', [])],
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
