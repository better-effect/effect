/*
# Feature: migrated airlocks pass the run signal to a call that can be cancelled (T-1598)

Source: feedback-worker run 3 (T-1517), `src/routes/feedback.ts:128`, gap R3: `Effect.tryPromise({ try: () => fetch(url, {...}), catch })` became `airlock({ classify, retry: false })(() => fetch(url, {...}))` and the check reports `forward-signal`. Specs: `packages/lint/test/rules/migrate-promise-interop-signal.spec.ts`. The frozen spec `migrate-promise-interop.spec.ts` keeps its scenario "no signal in the old try means no signal parameter" (it uses an unknown call, `get()`); this feature only adds the calls the rule `forward-signal` knows.

The airlock hands the run signal to its callback as the first positional parameter: `(signal) => ...` (not the op-body form `({ signal })`). The options of the cancellable call take it last, as `forward-signal` writes it. Known calls are those of `forward-signal`'s default list: `fetch` (options at argument 2, key `signal`), `setTimeout` of `node:timers/promises`, `request` of `node:http` and `node:https`, `send` of a member call (key `abortSignal`).

```gherkin
@rule:migrate-promise-interop @fix:auto @T-1598 @T-1517:R3 @G3
Scenario: fetch with options gets the signal last
  Given `Effect.tryPromise({ try: () => fetch(url, { method: 'POST', body }), catch: toErr })`
  When the rule runs with --fix
  Then the output is `airlock({ classify: toErr, retry: false })((signal) => fetch(url, { method: 'POST', body, signal }))`
```

```gherkin
@rule:migrate-promise-interop @fix:auto @T-1598
Scenario: fetch without options gets an options object
  Given `Effect.tryPromise({ try: () => fetch(url), catch: toErr })`
  Then the call is `(signal) => fetch(url, { signal })`
```

```gherkin
@rule:migrate-promise-interop @fix:auto @T-1598
Scenario: an async block body with several calls passes the signal to each
  Given `try: async () => { const a = await fetch(u1, { method: 'GET' }); const b = await fetch(u2); return [a, b]; }`
  Then the callback is `async (signal) => ...` and both calls carry `signal`
```

```gherkin
@rule:migrate-promise-interop @fix:auto @T-1598
Scenario: Effect.promise passes the signal the same way
  Given `Effect.promise(() => fetch(url))`
  Then the call is `(signal) => fetch(url, { signal })` and `classify` still rethrows
```

```gherkin
@rule:migrate-promise-interop @fix:auto @T-1598
Scenario: the old try declared the signal but did not pass it
  Given `try: (signal) => fetch(url)`
  Then the declared name is used: `(signal) => fetch(url, { signal })`
```

```gherkin
@rule:migrate-promise-interop @fix:auto @T-1598
Scenario: a call that already has a signal in its options is left alone (exceptional)
  Given `try: () => fetch(url, { signal: AbortSignal.timeout(5000) })`
  Then the callback stays `() => ...` and the options are unchanged
```

```gherkin
@rule:migrate-promise-interop @fix:auto @T-1598
Scenario: options the rule cannot judge are left alone (exceptional)
  Given `try: () => fetch(url, opts)` and `try: () => fetch(url, { ...opts })`
  Then the callback stays `() => ...` and the call is unchanged (`forward-signal` still reports it)
```

```gherkin
@rule:migrate-promise-interop @fix:auto @T-1598
Scenario: a method named fetch and an unknown call get no signal (exceptional)
  Given `try: () => client.fetch(url)`
  Then the call is unchanged, no signal parameter
```

```gherkin
@rule:migrate-promise-interop @fix:auto @T-1598
Scenario: a `signal` binding in the callback is never hidden (exceptional)
  Given `try: () => { const signal = other(); return fetch(url, { method: 'GET' }); }`
  Then the callback is unchanged (no guess at another name)
```

```gherkin
@rule:migrate-promise-interop @T-1598
Scenario: the output is stable (idempotent)
  Given `airlock({ classify: toErr, retry: false })((signal) => fetch(url, { signal }))`
  Then the rule reports nothing
```

Unit tests are generated from this BDD description.
*/
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migratePromiseInteropRule } from '../../src/rules/migrate-promise-interop.ts';

// Imports are not edited by the rule (D-YE-06); this header is prepended to code and output alike.
const HEADER = "import { Effect } from 'effect';\n";
const withHeader = (code: string): string => `${HEADER}${code}`;
const lines = (...rows: string[]): string => rows.join('\n');

const valid: ValidCase[] = [
  {
    name: '[migrate-promise-interop][T-1598] the airlock with the signal passed is stable (idempotent)',
    code: withHeader(
      'airlock({ classify: toErr, retry: false })((signal) => fetch(url, { signal }));',
    ),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[migrate-promise-interop][T-1598] fetch with options gets the signal last',
    code: withHeader(
      "Effect.tryPromise({ try: () => fetch(url, { method: 'POST', body }), catch: toErr });",
    ),
    errors: [report('autoAirlock')],
    output: withHeader(
      "airlock({ classify: toErr, retry: false })((signal) => fetch(url, { method: 'POST', body, signal }));",
    ),
  },
  {
    name: '[migrate-promise-interop][T-1598] fetch without options gets an options object',
    code: withHeader('Effect.tryPromise({ try: () => fetch(url), catch: toErr });'),
    errors: [report('autoAirlock')],
    output: withHeader(
      'airlock({ classify: toErr, retry: false })((signal) => fetch(url, { signal }));',
    ),
  },
  {
    name: '[migrate-promise-interop][T-1598] an async block body with several calls passes the signal to each',
    code: withHeader(
      lines(
        'Effect.tryPromise({',
        '  try: async () => {',
        "    const a = await fetch(u1, { method: 'GET' });",
        '    const b = await fetch(u2);',
        '    return [a, b];',
        '  },',
        '  catch: toErr,',
        '});',
      ),
    ),
    errors: [report('autoAirlock')],
    output: withHeader(
      lines(
        'airlock({ classify: toErr, retry: false })(async (signal) => {',
        "    const a = await fetch(u1, { method: 'GET', signal });",
        '    const b = await fetch(u2, { signal });',
        '    return [a, b];',
        '  });',
      ),
    ),
  },
  {
    name: '[migrate-promise-interop][T-1598] Effect.promise passes the signal the same way',
    code: withHeader('Effect.promise(() => fetch(url));'),
    errors: [report('autoAirlock')],
    output: withHeader(
      'airlock({ classify: (cause) => { throw cause; }, retry: false })((signal) => fetch(url, { signal }));',
    ),
  },
  {
    name: '[migrate-promise-interop][T-1598] the old try declared the signal but did not pass it',
    code: withHeader('Effect.tryPromise({ try: (signal) => fetch(url), catch: toErr });'),
    errors: [report('autoAirlock')],
    output: withHeader(
      'airlock({ classify: toErr, retry: false })((signal) => fetch(url, { signal }));',
    ),
  },
  {
    name: '[migrate-promise-interop][T-1598] a call that already has a signal in its options is left alone (exceptional)',
    code: withHeader(
      'Effect.tryPromise({ try: () => fetch(url, { signal: AbortSignal.timeout(5000) }), catch: toErr });',
    ),
    errors: [report('autoAirlock')],
    output: withHeader(
      'airlock({ classify: toErr, retry: false })(() => fetch(url, { signal: AbortSignal.timeout(5000) }));',
    ),
  },
  {
    name: '[migrate-promise-interop][T-1598] options given as a variable are left alone (exceptional)',
    code: withHeader('Effect.tryPromise({ try: () => fetch(url, opts), catch: toErr });'),
    errors: [report('autoAirlock')],
    output: withHeader('airlock({ classify: toErr, retry: false })(() => fetch(url, opts));'),
  },
  {
    name: '[migrate-promise-interop][T-1598] options with a spread are left alone (exceptional)',
    code: withHeader('Effect.tryPromise({ try: () => fetch(url, { ...opts }), catch: toErr });'),
    errors: [report('autoAirlock')],
    output: withHeader(
      'airlock({ classify: toErr, retry: false })(() => fetch(url, { ...opts }));',
    ),
  },
  {
    name: '[migrate-promise-interop][T-1598] a method named fetch gets no signal (exceptional)',
    code: withHeader('Effect.tryPromise({ try: () => client.fetch(url), catch: toErr });'),
    errors: [report('autoAirlock')],
    output: withHeader('airlock({ classify: toErr, retry: false })(() => client.fetch(url));'),
  },
  {
    name: '[migrate-promise-interop][T-1598] a signal binding in the callback is never hidden (exceptional)',
    code: withHeader(
      "Effect.tryPromise({ try: () => { const signal = other(); return fetch(url, { method: 'GET' }); }, catch: toErr });",
    ),
    errors: [report('autoAirlock')],
    output: withHeader(
      "airlock({ classify: toErr, retry: false })(() => { const signal = other(); return fetch(url, { method: 'GET' }); });",
    ),
  },
];

runRuleCases(
  'migrate-promise-interop',
  migratePromiseInteropRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
