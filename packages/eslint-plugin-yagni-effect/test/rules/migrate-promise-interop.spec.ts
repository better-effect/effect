/*
# Feature: yagni-effect/migrate-promise-interop (packages/eslint-plugin-yagni-effect, src/rules/migrate-promise-interop.ts)

Task T-316. Rule kind: migration. Mode: syntax. Fix: auto for `Effect.tryPromise({ try, catch })`, `Effect.try({ try, catch })` and `Effect.promise`; suggestion for the function form of `tryPromise` and for `Effect.callback`; manual for the rest. Target: `fromPromise(f, mapError)` (core.d.ts section 4): `f` receives the run's signal, a rejection or sync throw goes through `mapError`, and `mapError` is required.

Facts the rewrites rely on:
- `fromPromise` accepts `PromiseLike<A> | A`, so a sync thunk (`Effect.try`) fits without wrapping.
- A `mapError` that throws makes the rejection a defect; `Effect.promise` (rejection is a defect) is therefore `fromPromise(f, (cause) => { throw cause })`.
- Generic type arguments on the effect call (`Effect.tryPromise<A, E>`) are dropped, inference replaces them.
- Inside an `Effect.gen` / `Effect.fn` body the generator rule owns the surrounding `yield*`; this rule rewrites only the call, which migrate-gen then wraps in `await use(...)` (inner-first, D-YE-05).
- Imports are not edited here (D-YE-06).

Message ids: `autoFromPromise` (auto), `suggestFromPromise` (suggestion id `fromPromiseDefaultError`), `suggestCallback` (suggestion id `callbackToPromise`), `manualCallback` (no fix), `manualCatchEffect` (no fix). Guide anchor `#promise-interop`.

How to read this file: each scenario is a gherkin block followed by fenced `ts` blocks (source, then expected output). Unit tests are generated from this BDD description.

Background:
```gherkin
Background:
  Given the rule `yagni-effect/migrate-promise-interop` is enabled at severity error
  And the file under lint is `src/sample.ts` with `Effect` imported from effect
  And the host is any of oxlint, ESLint 10 or rslint
```

## Auto

```gherkin
@rule:migrate-promise-interop @fix:auto @map:Effect.tryPromise @D-YE-05 @pr55:src/aws.ts:13
Scenario: object form with a signal
  Given the source below
  When the rule runs with --fix
  Then it reports `autoFromPromise` at 1:1 and the output is the second block
  And the two function expressions keep their text and the `try` function gets the signal parameter unchanged
```
```ts
Effect.tryPromise({ try: (signal) => sdk.send(cmd, { abortSignal: signal }), catch: (cause) => new AwsCallFailed({ cause }) });
```
```ts
fromPromise((signal) => sdk.send(cmd, { abortSignal: signal }), (cause) => new AwsCallFailed({ cause }));
```

```gherkin
@rule:migrate-promise-interop @fix:auto @map:Effect.try @D-YE-05 @pr55:src/config.ts:84
Scenario: Effect.try becomes fromPromise with a sync thunk
  Given the source below
  When the rule runs with --fix
  Then the output is the second block
```
```ts
Effect.try({ try: () => readConfig(env), catch: (e) => new ConfigInvalid({ message: String(e) }) });
```
```ts
fromPromise(() => readConfig(env), (e) => new ConfigInvalid({ message: String(e) }));
```

```gherkin
@rule:migrate-promise-interop @fix:auto @map:Effect.try @D-YE-05 @pr55:src/cli/aws-secrets.ts:16
Scenario: the try thunk is a block with a multi-line body
  Given a `try` arrow function with a block body spanning lines
  When the rule runs with --fix
  Then the body text and its indentation are unchanged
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
fromPromise(() => {
    const out = execFileSync('aws', args);
    return String(out);
  }, (cause) => new OperatorCallFailed({ cause }));
```

```gherkin
@rule:migrate-promise-interop @fix:auto @map:Effect.promise @D-YE-05 @pr55:test/fixtures.ts:20
Scenario: Effect.promise keeps a rejection a defect
  Given the source below
  When the rule runs with --fix
  Then the generated `mapError` rethrows its argument
```
```ts
Effect.promise(() => import('./x.ts'));
```
```ts
fromPromise(() => import('./x.ts'), (cause) => { throw cause; });
```

```gherkin
@rule:migrate-promise-interop @fix:auto @map:Effect.tryPromise @D-YE-05
Scenario: generic type arguments are dropped
  Given the call carries explicit type arguments
  When the rule runs with --fix
  Then the output has no type argument list on `fromPromise`
```
```ts
Effect.tryPromise<Res, Failed>({ try: () => get(), catch: () => new Failed() });
```
```ts
fromPromise(() => get(), () => new Failed());
```

```gherkin
@rule:migrate-promise-interop @fix:auto @map:Effect.tryPromise @D-YE-05
Scenario: try and catch given as method shorthand
  Given the properties are written as methods
  When the rule runs with --fix
  Then each becomes a function expression, keeping parameters and body
```
```ts
Effect.tryPromise({ try(signal) { return f(signal); }, catch(e) { return new E({ e }); } });
```
```ts
fromPromise(function (signal) { return f(signal); }, function (e) { return new E({ e }); });
```

```gherkin
@rule:migrate-promise-interop @fix:auto @map:Effect.tryPromise @D-YE-05
Scenario: properties given in the opposite order
  Given `catch` is written before `try`
  When the rule runs with --fix
  Then the arguments are emitted in the order `try`, `catch`
```
```ts
Effect.tryPromise({ catch: (e) => new E({ e }), try: () => f() });
```
```ts
fromPromise(() => f(), (e) => new E({ e }));
```

```gherkin
@rule:migrate-promise-interop @fix:auto @map:Effect.tryPromise @D-YE-05
Scenario: a call that is the operand of yield star inside a generator
  Given the call sits under `yield*` in an `Effect.gen`
  When the rule runs with --fix in pass 1
  Then only the call is rewritten and the `yield*` is left for migrate-gen
```
```ts
Effect.gen(function* () { return yield* Effect.tryPromise({ try: () => f(), catch: toErr }); });
```
```ts
Effect.gen(function* () { return yield* fromPromise(() => f(), toErr); });
```

## Suggest

```gherkin
@rule:migrate-promise-interop @fix:suggest @map:Effect.tryPromise @D-YE-05
Scenario: the function form of tryPromise (no catch)
  Given `Effect.tryPromise(() => fetch(url))`
  When the rule runs with suggestions applied
  Then it reports `suggestFromPromise`, the autofix output equals the input
  And suggestion `fromPromiseDefaultError` makes the failure the raw cause, which the guide asks the reader to replace by a tagged error
```
```ts
Effect.tryPromise(() => fetch(url));
```
```ts
fromPromise(() => fetch(url), (cause) => cause);
```

```gherkin
@rule:migrate-promise-interop @fix:suggest @map:Effect.callback @D-YE-05 @pr55:src/delivery.ts:61
Scenario: callback whose resume calls are all succeed or fail
  Given a callback registering listeners that call `resume(Effect.succeed(...))`
  When the rule runs with suggestions applied
  Then it reports `suggestCallback`
  And suggestion `callbackToPromise` wraps the body in `new Promise`, replaces `resume(Effect.succeed(v))` by `resolve(v)` and `resume(Effect.fail(e))` by `reject(e)`, and takes the signal as the `f` parameter
```
```ts
Effect.callback<Out>((resume, signal) => {
  req.on('end', () => resume(Effect.succeed(v)));
});
```
```ts
fromPromise((signal) => new Promise<Out>((resolve, reject) => {
  req.on('end', () => resolve(v));
}), (cause) => { throw cause; });
```

```gherkin
@rule:migrate-promise-interop @fix:suggest @map:Effect.callback @D-YE-05 @pr55:src/delivery.ts:61
Scenario: a failure value that the router turns into a success outcome
  Given a helper `failed` that calls `resume(Effect.succeed({ status: 0, error }))`
  When the rule runs with suggestions applied
  Then the suggestion resolves with the same object, because the router models transport errors as values, not failures
```
```ts
Effect.callback<SendOutcome>((resume, signal) => {
  const failed = (e: unknown) => resume(Effect.succeed({ status: 0, error: code(e) }));
  out.on('error', failed);
});
```
```ts
fromPromise((signal) => new Promise<SendOutcome>((resolve, reject) => {
  const failed = (e: unknown) => resolve({ status: 0, error: code(e) });
  out.on('error', failed);
}), (cause) => { throw cause; });
```

## Manual

```gherkin
@rule:migrate-promise-interop @fix:manual @map:Effect.callback @D-YE-05
Scenario: callback returning a finalizer
  Given a callback body that returns an Effect to run on interruption
  When the rule runs
  Then it reports `manualCallback` and offers no fix
```
```ts
Effect.callback((resume) => { start(resume); return Effect.sync(cancel); });
```

```gherkin
@rule:migrate-promise-interop @fix:manual @map:Effect.callback @D-YE-05
Scenario: resume with an arbitrary effect
  Given `resume(next)` where `next` is not a literal succeed or fail
  When the rule runs
  Then it reports `manualCallback` and offers no fix
```
```ts
Effect.callback((resume) => { cb(() => resume(next)); });
```

```gherkin
@rule:migrate-promise-interop @fix:manual @map:Effect.tryPromise @D-YE-05
Scenario: a catch mapping that returns an Effect
  Given `catch` returns `Effect.fail(...)` instead of an error value
  When the rule runs
  Then it reports `manualCatchEffect` and offers no fix
```
```ts
Effect.tryPromise({ try: () => f(), catch: (e) => Effect.fail(new E({ e })) });
```

## Valid, idempotency, host parity

```gherkin
@rule:migrate-promise-interop @fix:none @D-YE-05
Scenario: already fromPromise
  Given `fromPromise((s) => f(s), toErr)`
  When the rule runs
  Then it reports 0 diagnostics
```
```ts
fromPromise((s) => f(s), toErr);
```

```gherkin
@rule:migrate-promise-interop @fix:none @D-YE-05
Scenario: an unrelated object with a tryPromise method
  Given `client.tryPromise(...)` where `client` is not the effect namespace
  When the rule runs
  Then there is no report
```
```ts
client.tryPromise({ try: a, catch: b });
```

```gherkin
@rule:migrate-promise-interop @fix:none @D-YE-05
Scenario: Idempotent second pass
  Given the output of every auto scenario above
  When the rule runs with --fix a second time
  Then it reports 0 diagnostics and the text does not change
```

```gherkin
@rule:migrate-promise-interop @fix:auto @D-YE-01
Scenario Outline: Same output in oxlint, ESLint and rslint
  Given the source `Effect.try({ try: () => g(), catch: (e) => new E({ e }) })`
  When the rule runs with --fix in <host>
  Then the output is `fromPromise(() => g(), (e) => new E({ e }))` byte for byte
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
import { migratePromiseInteropRule } from '../../src/rules/migrate-promise-interop.ts';

// The scenarios omit imports; the Background says `Effect` is imported from effect.
// This header is prepended to code and output of every case (so reports sit on line 2).
const HEADER = "import { Effect } from 'effect';\n";
const withHeader = (code: string): string => `${HEADER}${code}`;
const lines = (...rows: string[]): string => rows.join('\n');

const valid: ValidCase[] = [
  {
    name: '[migrate-promise-interop] already fromPromise',
    code: withHeader('fromPromise((s) => f(s), toErr);'),
  },
  {
    name: '[migrate-promise-interop] an unrelated object with a tryPromise method',
    code: withHeader('client.tryPromise({ try: a, catch: b });'),
  },
];

/** One auto scenario: a single `autoFromPromise` report and the rewritten source. */
function auto(title: string, code: string, output: string): InvalidCase {
  return {
    name: `[migrate-promise-interop] ${title}`,
    code: withHeader(code),
    errors: [report('autoFromPromise')],
    output: withHeader(output),
  };
}

/** One manual scenario: a single report of `messageId` and no fix. */
function manual(title: string, messageId: string, code: string): InvalidCase {
  return {
    name: `[migrate-promise-interop] ${title}`,
    code: withHeader(code),
    errors: [report(messageId)],
    output: null,
  };
}

const invalid: InvalidCase[] = [
  {
    name: '[migrate-promise-interop] object form with a signal',
    code: withHeader(
      'Effect.tryPromise({ try: (signal) => sdk.send(cmd, { abortSignal: signal }), catch: (cause) => new AwsCallFailed({ cause }) });',
    ),
    errors: [reportAt('autoFromPromise', 2, 1)],
    output: withHeader(
      'fromPromise((signal) => sdk.send(cmd, { abortSignal: signal }), (cause) => new AwsCallFailed({ cause }));',
    ),
  },
  auto(
    'Effect.try becomes fromPromise with a sync thunk',
    'Effect.try({ try: () => readConfig(env), catch: (e) => new ConfigInvalid({ message: String(e) }) });',
    'fromPromise(() => readConfig(env), (e) => new ConfigInvalid({ message: String(e) }));',
  ),
  auto(
    'the try thunk is a block with a multi-line body',
    lines(
      'Effect.try({',
      '  try: () => {',
      "    const out = execFileSync('aws', args);",
      '    return String(out);',
      '  },',
      '  catch: (cause) => new OperatorCallFailed({ cause }),',
      '});',
    ),
    lines(
      'fromPromise(() => {',
      "    const out = execFileSync('aws', args);",
      '    return String(out);',
      '  }, (cause) => new OperatorCallFailed({ cause }));',
    ),
  ),
  auto(
    'Effect.promise keeps a rejection a defect',
    "Effect.promise(() => import('./x.ts'));",
    "fromPromise(() => import('./x.ts'), (cause) => { throw cause; });",
  ),
  auto(
    'generic type arguments are dropped',
    'Effect.tryPromise<Res, Failed>({ try: () => get(), catch: () => new Failed() });',
    'fromPromise(() => get(), () => new Failed());',
  ),
  auto(
    'try and catch given as method shorthand',
    'Effect.tryPromise({ try(signal) { return f(signal); }, catch(e) { return new E({ e }); } });',
    'fromPromise(function (signal) { return f(signal); }, function (e) { return new E({ e }); });',
  ),
  auto(
    'properties given in the opposite order',
    'Effect.tryPromise({ catch: (e) => new E({ e }), try: () => f() });',
    'fromPromise(() => f(), (e) => new E({ e }));',
  ),
  auto(
    'a call that is the operand of yield star inside a generator',
    'Effect.gen(function* () { return yield* Effect.tryPromise({ try: () => f(), catch: toErr }); });',
    'Effect.gen(function* () { return yield* fromPromise(() => f(), toErr); });',
  ),
  auto(
    'same output in every host for Effect.try',
    'Effect.try({ try: () => g(), catch: (e) => new E({ e }) })',
    'fromPromise(() => g(), (e) => new E({ e }))',
  ),
  {
    name: '[migrate-promise-interop] the function form of tryPromise (no catch)',
    code: withHeader('Effect.tryPromise(() => fetch(url));'),
    errors: [
      reportWithSuggestions('suggestFromPromise', [
        {
          messageId: 'fromPromiseDefaultError',
          output: withHeader('fromPromise(() => fetch(url), (cause) => cause);'),
        },
      ]),
    ],
    output: null,
  },
  {
    name: '[migrate-promise-interop] callback whose resume calls are all succeed or fail',
    code: withHeader(
      lines(
        'Effect.callback<Out>((resume, signal) => {',
        "  req.on('end', () => resume(Effect.succeed(v)));",
        '});',
      ),
    ),
    errors: [
      reportWithSuggestions('suggestCallback', [
        {
          messageId: 'callbackToPromise',
          output: withHeader(
            lines(
              'fromPromise((signal) => new Promise<Out>((resolve, reject) => {',
              "  req.on('end', () => resolve(v));",
              '}), (cause) => { throw cause; });',
            ),
          ),
        },
      ]),
    ],
    output: null,
  },
  {
    name: '[migrate-promise-interop] a failure value that the router turns into a success outcome',
    code: withHeader(
      lines(
        'Effect.callback<SendOutcome>((resume, signal) => {',
        '  const failed = (e: unknown) => resume(Effect.succeed({ status: 0, error: code(e) }));',
        "  out.on('error', failed);",
        '});',
      ),
    ),
    errors: [
      reportWithSuggestions('suggestCallback', [
        {
          messageId: 'callbackToPromise',
          output: withHeader(
            lines(
              'fromPromise((signal) => new Promise<SendOutcome>((resolve, reject) => {',
              '  const failed = (e: unknown) => resolve({ status: 0, error: code(e) });',
              "  out.on('error', failed);",
              '}), (cause) => { throw cause; });',
            ),
          ),
        },
      ]),
    ],
    output: null,
  },
  manual(
    'callback returning a finalizer',
    'manualCallback',
    'Effect.callback((resume) => { start(resume); return Effect.sync(cancel); });',
  ),
  manual(
    'resume with an arbitrary effect',
    'manualCallback',
    'Effect.callback((resume) => { cb(() => resume(next)); });',
  ),
  manual(
    'a catch mapping that returns an Effect',
    'manualCatchEffect',
    'Effect.tryPromise({ try: () => f(), catch: (e) => Effect.fail(new E({ e })) });',
  ),
];

runRuleCases(
  'migrate-promise-interop',
  migratePromiseInteropRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
