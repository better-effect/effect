/*
# Feature: yagni-effect/migrate-promise-interop (packages/lint, src/rules/migrate-promise-interop.ts)

Task T-759 (phase 3 re-plan; supersedes T-316/T-317/T-318). Rule kind: migration. Mode: syntax. Fix: automatic everywhere; shapes that cannot be converted are reported as fallbacks and left unchanged. Rule name in configs: `@better-effect/migrate-promise-interop`.

Target (C-AIR, `ai-plans/bdd/core/airlock.feature.md`): the inline form
`airlock({ classify: (cause) => <mapped>, retryOnError: false })((signal) => <call>)`.
`fromPromise` is retired (DL-29); the airlock is applied once, inline, as a one-off. `classify` is required and called once per failure; the call may return a value or a thenable; a synchronous throw is classified too; a `classify` that throws makes the failure a defect. Effect's lifters never retry, so every inline airlock is written with `retryOnError: false` (D-H7-01, DL-54, DL-169, DV-14, SP-09, SP-12): without it core tries a failure that is flagged transient again. The key is never written as `retryOnError: undefined` (exactOptionalPropertyTypes).

Rewrites:
- `Effect.tryPromise({ try, catch })` becomes `airlock({ classify: <catch>, retryOnError: false })(<try>)`; the `catch` function text is copied as `classify`, the `try` function text is copied as the call. The `signal` parameter exists only when the old `try` declared it (no guessing where to pass it; the lint rule `forward-signal` reports the rest).
- `Effect.tryPromise(f)` (function form, no catch) widens to the typed failure `UnknownFailure`: `classify: (cause) => new UnknownFailure({ cause })`, and the rule adds `import { UnknownFailure } from './airlocks/unknown.ts';` (path relative to the file, generated file `airlocks/unknown.ts`, P-07, F2, Q-MIG-05). `Effect.try(f)` without catch is handled the same.
- `Effect.try({ try, catch })` is the same airlock with a synchronous thunk (the call may return a plain value).
- `Effect.promise(f)`: a rejection is a defect, so `classify: (cause) => { throw cause; }`.
- `Effect.callback((resume, signal) => body)` becomes a Promise executor: `airlock({ classify, retryOnError: false })((signal) => new Promise<A>((resolve, reject) => body))`. `resume(Effect.succeed(v))` becomes `resolve(v)`, `resume(Effect.fail(e))` and `resume(Effect.die(d))` become `reject(e)` / `reject(d)`. `reject` is a parameter only when used. `classify` returns the cause when its `name` (the failure's tag, as core `NamedError` keys it) equals one of the names of the failure classes constructed in the executor (a tag comparison, never `instanceof`), otherwise it rethrows (defect). A returned `Effect.sync(f)` finalizer becomes `signal.addEventListener('abort', f, { once: true })`; the `signal` parameter is added when the old callback did not declare it.
- Generic type arguments of the effect call are dropped (the callback form keeps its type argument on `Promise`).
- Inside a generator the call that is the operand of `yield*` is rewritten as a whole; migrate-gen later turns `yield*` into `await use(...)` (inner-first).
- Imports are not edited here except `UnknownFailure` (D-YE-06 otherwise).

Message ids and texts (what is wrong, then Fix):
- `autoAirlock`: "Effect's promise lifters have no counterpart. Fix: wrap the call once in an inline `airlock({ classify, retryOnError: false })` that names the failure."
- `autoCallback`: "Effect.callback is replaced by a Promise executor inside an airlock. Fix: resolve or reject, and classify tagged failures."
- `fallbackResumeEffect`: "`resume` receives an effect that is not a plain succeed, fail or die. Fix: resolve the value yourself inside the executor."
- `fallbackCatchEffect`: "The catch mapping returns an effect, but `classify` must return an error value. Fix: return the error object itself."
- `fallbackFinalizer`: "The callback returns a finalizer that is not `Effect.sync`. Fix: register an abort listener on the signal by hand."

Guide anchor `#promise-interop`. How to read this file: each scenario is a gherkin block followed by fenced `ts` blocks (source, then expected output). Unit tests are generated from this BDD description.

Background:
```gherkin
Background:
  Given the rule `@better-effect/migrate-promise-interop` is enabled at severity error
  And the file under lint is `src/sample.ts` with `Effect` imported from effect
  And the host is any of oxlint, ESLint 10 or rslint
```

## Auto

```gherkin
@rule:migrate-promise-interop @fix:auto @phase3 @DL-29 @MG-01 @map:Effect.tryPromise @pr55:src/aws.ts:13
Scenario: object form with a signal
  Given the source below
  When the rule runs with --fix
  Then it reports `autoAirlock` at 1:1 and the output is the second block
  And the `catch` function is the `classify` and the `try` function keeps its signal parameter
```
```ts
Effect.tryPromise({ try: (signal) => sdk.send(cmd, { abortSignal: signal }), catch: (cause) => new AwsCallFailed({ cause }) });
```
```ts
airlock({ classify: (cause) => new AwsCallFailed({ cause }), retryOnError: false })((signal) => sdk.send(cmd, { abortSignal: signal }));
```

```gherkin
@rule:migrate-promise-interop @fix:auto @phase3 @DL-29 @MG-01 @map:Effect.tryPromise
Scenario: no signal in the old try means no signal parameter
  Given the old `try` takes no parameter and `catch` is a function reference
  When the rule runs with --fix
  Then the call is `() => get()` without a signal parameter and `classify` is the reference
```
```ts
Effect.tryPromise({ try: () => get(), catch: toErr });
```
```ts
airlock({ classify: toErr, retryOnError: false })(() => get());
```

```gherkin
@rule:migrate-promise-interop @fix:auto @phase3 @DL-29 @map:Effect.tryPromise
Scenario: try and catch given as method shorthand
  Given the properties are written as methods
  When the rule runs with --fix
  Then each becomes a function expression, keeping parameters and body
```
```ts
Effect.tryPromise({ try(signal) { return f(signal); }, catch(e) { return new E({ e }); } });
```
```ts
airlock({ classify: function (e) { return new E({ e }); }, retryOnError: false })(function (signal) { return f(signal); });
```

```gherkin
@rule:migrate-promise-interop @fix:auto @phase3 @DL-29 @map:Effect.tryPromise
Scenario: properties given in the opposite order
  Given `catch` is written before `try`
  When the rule runs with --fix
  Then the output is the same airlock, classify first and the call second
```
```ts
Effect.tryPromise({ catch: (e) => new E({ e }), try: () => f() });
```
```ts
airlock({ classify: (e) => new E({ e }), retryOnError: false })(() => f());
```

```gherkin
@rule:migrate-promise-interop @fix:auto @phase3 @DL-29 @map:Effect.tryPromise
Scenario: generic type arguments are dropped
  Given the call carries explicit type arguments
  When the rule runs with --fix
  Then the output has no type argument list (classify gives the error type, the call gives the value type)
```
```ts
Effect.tryPromise<Res, Failed>({ try: () => get(), catch: () => new Failed() });
```
```ts
airlock({ classify: () => new Failed(), retryOnError: false })(() => get());
```

```gherkin
@rule:migrate-promise-interop @fix:auto @phase3 @F2 @P-07 @Q-MIG-05 @MG-01 @map:Effect.tryPromise @pr55:src/cli/ensure-endpoint.ts
Scenario: function form without catch widens to UnknownFailure
  Given `Effect.tryPromise(() => fetch(url))`
  When the rule runs with --fix
  Then the failure is the typed `UnknownFailure` carrying the cause
  And the import of `UnknownFailure` from the generated `airlocks/unknown.ts` is added
```
```ts
const call = Effect.tryPromise(() => fetch(url));
```
```ts
import { UnknownFailure } from './airlocks/unknown.ts';
const call = airlock({ classify: (cause) => new UnknownFailure({ cause }), retryOnError: false })(() => fetch(url));
```

```gherkin
@rule:migrate-promise-interop @fix:auto @phase3 @F2 @MG-01 @map:Effect.try
Scenario: Effect.try function form widens to UnknownFailure too, and an existing import is reused
  Given the file already imports `UnknownFailure`
  When the rule runs with --fix
  Then no second import is added
```
```ts
import { UnknownFailure } from './airlocks/unknown.ts';
const parsed = Effect.try(() => JSON.parse(text));
```
```ts
import { UnknownFailure } from './airlocks/unknown.ts';
const parsed = airlock({ classify: (cause) => new UnknownFailure({ cause }), retryOnError: false })(() => JSON.parse(text));
```

```gherkin
@rule:migrate-promise-interop @fix:auto @phase3 @DL-29 @MG-01 @map:Effect.promise @pr55:test/fixtures.ts:121
Scenario: Effect.promise keeps a rejection a defect
  Given the source below
  When the rule runs with --fix
  Then the generated `classify` rethrows its argument
```
```ts
Effect.promise(() => send(r));
```
```ts
airlock({ classify: (cause) => { throw cause; }, retryOnError: false })(() => send(r));
```

```gherkin
@rule:migrate-promise-interop @fix:auto @phase3 @DL-29 @map:Effect.try @pr55:src/cli/aws-secrets.ts:16
Scenario: Effect.try with a block body keeps the block verbatim
  Given a `try` arrow function with a block body spanning lines
  When the rule runs with --fix
  Then the body text and its indentation are copied unchanged and the sync thunk is accepted by the airlock
```
```ts
Effect.try({
  try: () => {
    const out = execFileSync('aws', args);
    return String(out);
  },
  catch: (cause) => new OperatorCallFailed({ cause }),
});
```
```ts
airlock({ classify: (cause) => new OperatorCallFailed({ cause }), retryOnError: false })(() => {
    const out = execFileSync('aws', args);
    return String(out);
  });
```

```gherkin
@rule:migrate-promise-interop @fix:auto @phase3 @DL-29 @map:Effect.callback @pr55:src/delivery.ts:61
Scenario: callback with succeed-only resumes forwards the signal to the request
  Given a callback whose listeners only resume with `Effect.succeed` and that passes the signal to `http.request`
  When the rule runs with --fix
  Then it reports `autoCallback`
  And the executor has only `resolve`, the signal stays a parameter of the call, and `classify` rethrows
```
```ts
Effect.callback<Out>((resume, signal) => {
  const req = http.request(url, { signal }, (res) => {
    resume(Effect.succeed(read(res)));
  });
  req.end();
});
```
```ts
airlock({ classify: (cause) => { throw cause; }, retryOnError: false })((signal) => new Promise<Out>((resolve) => {
  const req = http.request(url, { signal }, (res) => {
    resolve(read(res));
  });
  req.end();
}));
```

```gherkin
@rule:migrate-promise-interop @fix:auto @phase3 @DL-29 @map:Effect.callback @pr55:src/delivery.ts:61
Scenario: a transport error that the router models as a success value
  Given a helper that resumes with `Effect.succeed({ status: 0, error })` on a socket error
  When the rule runs with --fix
  Then it resolves with the same object (the router models transport errors as values, not failures)
```
```ts
Effect.callback<SendOutcome>((resume) => {
  const failed = (e: unknown) => resume(Effect.succeed({ status: 0, error: code(e) }));
  out.on('error', failed);
});
```
```ts
airlock({ classify: (cause) => { throw cause; }, retryOnError: false })(() => new Promise<SendOutcome>((resolve) => {
  const failed = (e: unknown) => resolve({ status: 0, error: code(e) });
  out.on('error', failed);
}));
```

```gherkin
@rule:migrate-promise-interop @fix:auto @phase3 @DL-29 @map:Effect.callback
Scenario: callback with fail resumes of tagged classes
  Given resumes of `Effect.fail(new Closed())` and `Effect.fail(new Refused())` next to a succeed
  When the rule runs with --fix
  Then `Effect.fail(x)` becomes `reject(x)` and `classify` returns the cause when its `name` is `Closed` or `Refused` (no `instanceof`), else rethrows
```
```ts
Effect.callback<string, Closed | Refused>((resume) => {
  sock.on('close', () => resume(Effect.fail(new Closed())));
  sock.on('refused', () => resume(Effect.fail(new Refused())));
  sock.on('data', (d) => resume(Effect.succeed(String(d))));
});
```
```ts
airlock({ classify: (cause) => { if (typeof cause === 'object' && cause !== null && 'name' in cause && (cause.name === 'Closed' || cause.name === 'Refused')) return cause as Closed | Refused; throw cause; }, retryOnError: false })(() => new Promise<string>((resolve, reject) => {
  sock.on('close', () => reject(new Closed()));
  sock.on('refused', () => reject(new Refused()));
  sock.on('data', (d) => resolve(String(d)));
}));
```

```gherkin
@rule:migrate-promise-interop @fix:auto @phase3 @DL-29 @map:Effect.callback
Scenario: resume with die rejects with the original value, which classify rethrows
  Given `resume(Effect.die(d))` and no fail resume
  When the rule runs with --fix
  Then the value goes to `reject(d)` and `classify` rethrows (a defect keeps the original object, DV-03)
```
```ts
Effect.callback<number>((resume) => {
  job.on('crash', (d) => resume(Effect.die(d)));
  job.on('done', (n) => resume(Effect.succeed(n)));
});
```
```ts
airlock({ classify: (cause) => { throw cause; }, retryOnError: false })(() => new Promise<number>((resolve, reject) => {
  job.on('crash', (d) => reject(d));
  job.on('done', (n) => resolve(n));
}));
```

```gherkin
@rule:migrate-promise-interop @fix:auto @phase3 @DL-29 @map:Effect.callback
Scenario: callback returning a sync finalizer becomes an abort listener
  Given the callback returns `Effect.sync(() => clearTimeout(t))`
  When the rule runs with --fix
  Then the finalizer is registered once on the signal and the signal is a parameter of the call
```
```ts
Effect.callback<void>((resume, signal) => {
  const t = setTimeout(() => resume(Effect.succeed(undefined)), ms);
  return Effect.sync(() => clearTimeout(t));
});
```
```ts
airlock({ classify: (cause) => { throw cause; }, retryOnError: false })((signal) => new Promise<void>((resolve) => {
  const t = setTimeout(() => resolve(undefined), ms);
  signal.addEventListener('abort', () => clearTimeout(t), { once: true });
}));
```

```gherkin
@rule:migrate-promise-interop @fix:auto @phase3 @DL-29 @map:Effect.tryPromise
Scenario: a call that is the operand of yield star inside a generator
  Given the call sits under `yield*` in an `Effect.gen`
  When the rule runs with --fix in pass 1
  Then only the call is rewritten and the `yield*` is left for migrate-gen
```
```ts
Effect.gen(function* () { return yield* Effect.tryPromise({ try: () => f(), catch: toErr }); });
```
```ts
Effect.gen(function* () { return yield* airlock({ classify: toErr, retryOnError: false })(() => f()); });
```

```gherkin
@rule:migrate-promise-interop @fix:auto @DL-54 @DV-14 @SP-12 @D-H7-01
Scenario: every migrated inline airlock never retries
  Given any `Effect.tryPromise`, `Effect.try`, `Effect.promise` or `Effect.callback` above
  When the rule runs with --fix
  Then the generated `airlock({ ... })` options end with `retryOnError: false`
  And there is no `transient` key and no `retryOnError: undefined`
```

## Fallback reports (no edit)

```gherkin
@rule:migrate-promise-interop @fix:none @phase3 @DL-29 @map:Effect.callback
Scenario: resume with an arbitrary effect
  Given `resume(next)` where `next` is not a literal succeed, fail or die
  When the rule runs
  Then it reports `fallbackResumeEffect` and the text does not change (an `await run(...).then(expectOk)` is not allowed in app code)
```
```ts
Effect.callback((resume) => { cb(() => resume(next)); });
```

```gherkin
@rule:migrate-promise-interop @fix:none @phase3 @DL-29 @map:Effect.callback
Scenario: callback returning a finalizer that is not Effect.sync
  Given a callback body that returns a finalizer built from another effect
  When the rule runs
  Then it reports `fallbackFinalizer` and the text does not change
```
```ts
Effect.callback((resume) => { start(resume); return cleanupEffect; });
```

```gherkin
@rule:migrate-promise-interop @fix:none @phase3 @DL-29 @map:Effect.tryPromise
Scenario: a catch mapping that returns an Effect
  Given `catch` returns `Effect.fail(...)` instead of an error value
  When the rule runs
  Then it reports `fallbackCatchEffect` and the text does not change
```
```ts
Effect.tryPromise({ try: () => f(), catch: (e) => Effect.fail(new E({ e })) });
```

## Valid, idempotency, host parity

```gherkin
@rule:migrate-promise-interop @fix:none @phase3 @DL-29
Scenario: already an airlock call
  Given `airlock({ classify: toErr })((s) => f(s))`
  When the rule runs
  Then it reports 0 diagnostics
```
```ts
airlock({ classify: toErr })((s) => f(s));
```

```gherkin
@rule:migrate-promise-interop @fix:none @phase3 @DL-29
Scenario: an unrelated object with a tryPromise method
  Given `client.tryPromise(...)` where `client` is not the effect namespace
  When the rule runs
  Then there is no report
```
```ts
client.tryPromise({ try: a, catch: b });
```

```gherkin
@rule:migrate-promise-interop @fix:none @phase3 @DL-29
Scenario: Idempotent second pass
  Given the output of every auto scenario above
  When the rule runs with --fix a second time
  Then it reports 0 diagnostics and the text does not change
```

```gherkin
@rule:migrate-promise-interop @fix:auto @phase3 @D-YE-01
Scenario Outline: Same output in oxlint, ESLint and rslint
  Given the source `Effect.try({ try: () => g(), catch: (e) => new E({ e }) })`
  When the rule runs with --fix in <host>
  Then the output is `airlock({ classify: (e) => new E({ e }), retryOnError: false })(() => g())` byte for byte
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
import { migratePromiseInteropRule } from '../../src/rules/migrate-promise-interop.ts';

// The scenarios omit imports; the Background lists what is imported from effect. This header is prepended to
// code and output of the cases that need it (reports then sit one line lower). Imports are not edited by the
// rule (D-YE-06), so the header is identical in the output.
const HEADER = "import { Effect } from 'effect';\n";
const withHeader = (code: string): string => `${HEADER}${code}`;
const lines = (...rows: string[]): string => rows.join('\n');

const valid: ValidCase[] = [
  {
    name: '[migrate-promise-interop] already an airlock call',
    code: withHeader('airlock({ classify: toErr })((s) => f(s));'),
  },
  {
    name: '[migrate-promise-interop] an unrelated object with a tryPromise method',
    code: withHeader('client.tryPromise({ try: a, catch: b });'),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[migrate-promise-interop] object form with a signal',
    code: withHeader(
      'Effect.tryPromise({ try: (signal) => sdk.send(cmd, { abortSignal: signal }), catch: (cause) => new AwsCallFailed({ cause }) });',
    ),
    errors: [reportAt('autoAirlock', 2, 1)],
    output: withHeader(
      'airlock({ classify: (cause) => new AwsCallFailed({ cause }), retryOnError: false })((signal) => sdk.send(cmd, { abortSignal: signal }));',
    ),
  },
  {
    name: '[migrate-promise-interop] no signal in the old try means no signal parameter',
    code: withHeader('Effect.tryPromise({ try: () => get(), catch: toErr });'),
    errors: [report('autoAirlock')],
    output: withHeader('airlock({ classify: toErr, retryOnError: false })(() => get());'),
  },
  {
    name: '[migrate-promise-interop] try and catch given as method shorthand',
    code: withHeader(
      'Effect.tryPromise({ try(signal) { return f(signal); }, catch(e) { return new E({ e }); } });',
    ),
    errors: [report('autoAirlock')],
    output: withHeader(
      'airlock({ classify: function (e) { return new E({ e }); }, retryOnError: false })(function (signal) { return f(signal); });',
    ),
  },
  {
    name: '[migrate-promise-interop] properties given in the opposite order',
    code: withHeader('Effect.tryPromise({ catch: (e) => new E({ e }), try: () => f() });'),
    errors: [report('autoAirlock')],
    output: withHeader(
      'airlock({ classify: (e) => new E({ e }), retryOnError: false })(() => f());',
    ),
  },
  {
    name: '[migrate-promise-interop] generic type arguments are dropped',
    code: withHeader(
      'Effect.tryPromise<Res, Failed>({ try: () => get(), catch: () => new Failed() });',
    ),
    errors: [report('autoAirlock')],
    output: withHeader(
      'airlock({ classify: () => new Failed(), retryOnError: false })(() => get());',
    ),
  },
  {
    name: '[migrate-promise-interop] function form without catch widens to UnknownFailure',
    code: withHeader('const call = Effect.tryPromise(() => fetch(url));'),
    errors: [report('autoAirlock'), report('noteSignal', { name: 'fetch' })],
    output: withHeader(
      lines(
        "import { UnknownFailure } from './airlocks/unknown.ts';",
        'const call = airlock({ classify: (cause) => new UnknownFailure({ cause }), retryOnError: false })(() => fetch(url));',
      ),
    ),
  },
  {
    name: '[migrate-promise-interop] Effect.try function form widens to UnknownFailure too, and an existing import is reused',
    code: withHeader(
      lines(
        "import { UnknownFailure } from './airlocks/unknown.ts';",
        'const parsed = Effect.try(() => JSON.parse(text));',
      ),
    ),
    errors: [report('autoAirlock')],
    output: withHeader(
      lines(
        "import { UnknownFailure } from './airlocks/unknown.ts';",
        'const parsed = airlock({ classify: (cause) => new UnknownFailure({ cause }), retryOnError: false })(() => JSON.parse(text));',
      ),
    ),
  },
  {
    name: '[migrate-promise-interop] Effect.promise keeps a rejection a defect',
    code: withHeader('Effect.promise(() => send(r));'),
    errors: [report('autoAirlock'), report('noteSignal', { name: 'send' })],
    output: withHeader(
      'airlock({ classify: (cause) => { throw cause; }, retryOnError: false })(() => send(r));',
    ),
  },
  {
    name: '[migrate-promise-interop] Effect.try with a block body keeps the block verbatim',
    code: withHeader(
      lines(
        'Effect.try({',
        '  try: () => {',
        "    const out = execFileSync('aws', args);",
        '    return String(out);',
        '  },',
        '  catch: (cause) => new OperatorCallFailed({ cause }),',
        '});',
      ),
    ),
    errors: [report('autoAirlock')],
    output: withHeader(
      lines(
        'airlock({ classify: (cause) => new OperatorCallFailed({ cause }), retryOnError: false })(() => {',
        "    const out = execFileSync('aws', args);",
        '    return String(out);',
        '  });',
      ),
    ),
  },
  {
    name: '[migrate-promise-interop] callback with succeed-only resumes forwards the signal to the request',
    code: withHeader(
      lines(
        'Effect.callback<Out>((resume, signal) => {',
        '  const req = http.request(url, { signal }, (res) => {',
        '    resume(Effect.succeed(read(res)));',
        '  });',
        '  req.end();',
        '});',
      ),
    ),
    errors: [report('autoCallback')],
    output: withHeader(
      lines(
        'airlock({ classify: (cause) => { throw cause; }, retryOnError: false })((signal) => new Promise<Out>((resolve) => {',
        '  const req = http.request(url, { signal }, (res) => {',
        '    resolve(read(res));',
        '  });',
        '  req.end();',
        '}));',
      ),
    ),
  },
  {
    name: '[migrate-promise-interop] a transport error that the router models as a success value',
    code: withHeader(
      lines(
        'Effect.callback<SendOutcome>((resume) => {',
        '  const failed = (e: unknown) => resume(Effect.succeed({ status: 0, error: code(e) }));',
        "  out.on('error', failed);",
        '});',
      ),
    ),
    errors: [report('autoCallback')],
    output: withHeader(
      lines(
        'airlock({ classify: (cause) => { throw cause; }, retryOnError: false })(() => new Promise<SendOutcome>((resolve) => {',
        '  const failed = (e: unknown) => resolve({ status: 0, error: code(e) });',
        "  out.on('error', failed);",
        '}));',
      ),
    ),
  },
  {
    name: '[migrate-promise-interop] callback with fail resumes of tagged classes',
    code: withHeader(
      lines(
        'Effect.callback<string, Closed | Refused>((resume) => {',
        "  sock.on('close', () => resume(Effect.fail(new Closed())));",
        "  sock.on('refused', () => resume(Effect.fail(new Refused())));",
        "  sock.on('data', (d) => resume(Effect.succeed(String(d))));",
        '});',
      ),
    ),
    errors: [report('autoCallback')],
    output: withHeader(
      lines(
        "airlock({ classify: (cause) => { if (typeof cause === 'object' && cause !== null && 'name' in cause && (cause.name === 'Closed' || cause.name === 'Refused')) return cause as Closed | Refused; throw cause; }, retryOnError: false })(() => new Promise<string>((resolve, reject) => {",
        "  sock.on('close', () => reject(new Closed()));",
        "  sock.on('refused', () => reject(new Refused()));",
        "  sock.on('data', (d) => resolve(String(d)));",
        '}));',
      ),
    ),
  },
  {
    name: '[migrate-promise-interop] resume with die rejects with the original value, which classify rethrows',
    code: withHeader(
      lines(
        'Effect.callback<number>((resume) => {',
        "  job.on('crash', (d) => resume(Effect.die(d)));",
        "  job.on('done', (n) => resume(Effect.succeed(n)));",
        '});',
      ),
    ),
    errors: [report('autoCallback')],
    output: withHeader(
      lines(
        'airlock({ classify: (cause) => { throw cause; }, retryOnError: false })(() => new Promise<number>((resolve, reject) => {',
        "  job.on('crash', (d) => reject(d));",
        "  job.on('done', (n) => resolve(n));",
        '}));',
      ),
    ),
  },
  {
    name: '[migrate-promise-interop] callback returning a sync finalizer becomes an abort listener',
    code: withHeader(
      lines(
        'Effect.callback<void>((resume, signal) => {',
        '  const t = setTimeout(() => resume(Effect.succeed(undefined)), ms);',
        '  return Effect.sync(() => clearTimeout(t));',
        '});',
      ),
    ),
    errors: [report('autoCallback')],
    output: withHeader(
      lines(
        'airlock({ classify: (cause) => { throw cause; }, retryOnError: false })((signal) => new Promise<void>((resolve) => {',
        '  const t = setTimeout(() => resolve(undefined), ms);',
        "  signal.addEventListener('abort', () => clearTimeout(t), { once: true });",
        '}));',
      ),
    ),
  },
  {
    name: '[migrate-promise-interop] a call that is the operand of yield star inside a generator',
    code: withHeader(
      'Effect.gen(function* () { return yield* Effect.tryPromise({ try: () => f(), catch: toErr }); });',
    ),
    errors: [report('autoAirlock')],
    output: withHeader(
      'Effect.gen(function* () { return yield* airlock({ classify: toErr, retryOnError: false })(() => f()); });',
    ),
  },
  {
    name: '[migrate-promise-interop] resume with an arbitrary effect',
    code: withHeader('Effect.callback((resume) => { cb(() => resume(next)); });'),
    errors: [report('fallbackResumeEffect')],
    output: null,
  },
  {
    name: '[migrate-promise-interop] callback returning a finalizer that is not Effect.sync',
    code: withHeader('Effect.callback((resume) => { start(resume); return cleanupEffect; });'),
    errors: [report('fallbackFinalizer')],
    output: null,
  },
  {
    name: '[migrate-promise-interop] a catch mapping that returns an Effect',
    code: withHeader(
      'Effect.tryPromise({ try: () => f(), catch: (e) => Effect.fail(new E({ e })) });',
    ),
    errors: [report('fallbackCatchEffect')],
    output: null,
  },
];

runRuleCases(
  'migrate-promise-interop',
  migratePromiseInteropRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
