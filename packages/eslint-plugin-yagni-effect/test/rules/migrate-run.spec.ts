/*
# Feature: yagni-effect/migrate-run (packages/eslint-plugin-yagni-effect, src/rules/migrate-run.ts)

Task T-340. Rule kind: migration. Mode: syntax. Fix: auto, suggest, manual. Targets (core.d.ts section 4): `runOrThrow(op, deps?, ctx?)` (value, or throws), `settle(op)` (an op that yields an `Outcome` with `kind` `ok | failure | defect | aborted`).

Rewrites:
- `Effect.runPromise(p)` becomes `runOrThrow(p)`; with an options object `{ signal }` the options move to the context argument: `runOrThrow(p, {}, { signal })` (the deps slot is filled with `{}`).
- `Effect.runPromiseExit(p)` becomes `runOrThrow(settle(p))` when every use of the resulting `exit` variable is recognised: `Exit.isFailure(exit)` gives `exit.kind !== 'ok'`, `Exit.isSuccess(exit)` gives `exit.kind === 'ok'`, `Cause.squash(exit.cause)` gives `exit.kind === 'failure' ? exit.error : exit.kind === 'defect' ? exit.defect : exit.reason` (guarded by a failure check). Other uses: suggestion with `settle` and a guide link.
- `runSync`, `runSyncExit`, `runFork` are manual: an op is async and has no synchronous run.
- `runOrThrow` rejects with `OpFailure` (an Error whose `error` field is the original failure) for a typed failure, where `runPromise` rejected with the failure itself. When the rewritten call sits where the rejection is inspected (a `.rejects` matcher, a `catch` block reading `_tag` or `instanceof`), the rule adds the info diagnostic `opFailureWrap` (no fix); message parity is VERIFY V-07 (fixture helper `rejectWithError` is the fallback).
- A pipe argument or a layer provided to the run is not touched here: migrate-pipe, migrate-combinators (`provideService` to `provide`) and migrate-services (layers, manual) handle those first (inner-first).

Message ids: `autoRunOrThrow`, `autoRunExit` (auto), `suggestRunExit` (suggestion id `settleExit`, guide `#running`), `manualRunSync` (no fix, guide `#running`), `infoOpFailureWrap` (no fix). Guide anchor `#running`. Imports are not edited here (D-YE-06). How to read this file: each scenario is a gherkin block followed by fenced `ts` blocks (source, then expected output). Unit tests are generated from this BDD description.

Background:
```gherkin
Background:
  Given the rule `yagni-effect/migrate-run` is enabled at severity error
  And the file under lint is `src/sample.ts` with `Effect`, `Exit`, `Cause` imported from effect
  And the host is any of oxlint, ESLint 10 or rslint
```

## Auto

```gherkin
@rule:migrate-run @fix:auto @map:Effect.runPromise @D-YE-05 @pr55:test/delivery.test.ts:20
Scenario: runPromise
  Given the source below
  When the rule runs with --fix
  Then it reports `autoRunOrThrow` at 1:7 and the output is the second block
```
```ts
await Effect.runPromise(program);
```
```ts
await runOrThrow(program);
```

```gherkin
@rule:migrate-run @fix:auto @map:Effect.runPromise @D-YE-05
Scenario: runPromise with a signal option
  Given an options object with `signal`
  When the rule runs with --fix
  Then an empty deps object fills the second slot and the options move to the third
```
```ts
Effect.runPromise(p, { signal });
```
```ts
runOrThrow(p, {}, { signal });
```

```gherkin
@rule:migrate-run @fix:auto @map:Effect.runPromiseExit @D-YE-05 @pr55:src/cli/ensure-endpoint.ts:121
Scenario: runPromiseExit with recognised exit usage
  Given the source below, modelled on the CLI entry point
  When the rule runs with --fix
  Then the run becomes `runOrThrow(settle(main))`
  And `Exit.isFailure(exit)` becomes `exit.kind !== 'ok'`
  And `Cause.squash(exit.cause)` becomes the three-way expression over `kind`
  And the statements around them keep their formatting
```
```ts
const exit = await Effect.runPromiseExit(main);
if (Exit.isFailure(exit)) {
  const error = Cause.squash(exit.cause);
  report(error);
}
```
```ts
const exit = await runOrThrow(settle(main));
if (exit.kind !== 'ok') {
  const error = exit.kind === 'failure' ? exit.error : exit.kind === 'defect' ? exit.defect : exit.reason;
  report(error);
}
```

```gherkin
@rule:migrate-run @fix:auto @map:Exit.isSuccess @D-YE-05
Scenario: Exit.isSuccess and the value member
  Given `Exit.isSuccess(exit)` guarding `exit.value`
  When the rule runs with --fix
  Then the guard becomes `exit.kind === 'ok'` and `exit.value` is unchanged
```
```ts
const exit = await Effect.runPromiseExit(job);
if (Exit.isSuccess(exit)) use(exit.value);
```
```ts
const exit = await runOrThrow(settle(job));
if (exit.kind === 'ok') use(exit.value);
```

```gherkin
@rule:migrate-run @fix:auto @map:Effect.runPromise @D-YE-05 @pr55:test/endpoint.test.ts:65
Scenario: rejects matcher in a test
  Given `await expect(Effect.runPromise(x)).rejects.toThrow(/msg/)`
  When the rule runs with --fix
  Then the call is rewritten to `runOrThrow(x)`
  And an extra `infoOpFailureWrap` is reported for the matcher, because the rejection is now an `OpFailure` and the message must be checked (V-07)
```
```ts
await expect(Effect.runPromise(x)).rejects.toThrow(/msg/);
```
```ts
await expect(runOrThrow(x)).rejects.toThrow(/msg/);
```

```gherkin
@rule:migrate-run @fix:auto @map:Effect.runPromise @D-YE-05
Scenario: a catch block that inspects the tag
  Given a try/catch reading `error._tag` after `Effect.runPromise`
  When the rule runs with --fix
  Then the call is rewritten and `infoOpFailureWrap` is reported at the `_tag` read, saying the tag now lives on `error.error`
```
```ts
try { await Effect.runPromise(x); } catch (error) { if (error._tag === 'Gone') retire(); }
```
```ts
try { await runOrThrow(x); } catch (error) { if (error._tag === 'Gone') retire(); }
```

```gherkin
@rule:migrate-run @fix:auto @map:Effect.runPromise @D-YE-05 @pr55:test/delivery.test.ts:90
Scenario: a run of an already rewritten provide
  Given the argument is `provide(x, { delivery: { send } })` produced by earlier rules
  When the rule runs with --fix
  Then only the outer call changes
```
```ts
await Effect.runPromise(provide(x, { delivery: { send } }));
```
```ts
await runOrThrow(provide(x, { delivery: { send } }));
```

```gherkin
@rule:migrate-run @fix:auto @map:Effect.runPromise @D-YE-05
Scenario: a namespace import and an alias are both recognised
  Given `import * as Fx from 'effect/Effect'`
  When the rule runs with --fix
  Then `Fx.runPromise(p)` becomes `runOrThrow(p)`
```
```ts
import * as Fx from 'effect/Effect';
await Fx.runPromise(p);
```
```ts
import * as Fx from 'effect/Effect';
await runOrThrow(p);
```

## Suggest

```gherkin
@rule:migrate-run @fix:suggest @map:Effect.runPromiseExit @D-YE-05
Scenario: runPromiseExit with other exit usage
  Given `Exit.match(exit, ...)` or the exit passed to another function
  When the rule runs with suggestions applied
  Then it reports `suggestRunExit` with link `#running`, the autofix output equals the input
  And suggestion `settleExit` rewrites only the run call to `runOrThrow(settle(main))`, leaving the exit usage for the reader
```
```ts
const exit = await Effect.runPromiseExit(main);
Exit.match(exit, { onSuccess: ok, onFailure: bad });
```
```ts
const exit = await runOrThrow(settle(main));
Exit.match(exit, { onSuccess: ok, onFailure: bad });
```

## Manual

```gherkin
@rule:migrate-run @fix:manual @map:Effect.runSync @D-YE-05 @pr55:test/endpoint.test.ts:79
Scenario: runSync, runSyncExit and runFork
  Given one call of each
  When the rule runs
  Then each reports `manualRunSync` with the hint "make it a plain function or await run(...)" and link `#running`, and offers no fix
```
```ts
Effect.runSync(requireKey('x'));
Effect.runSyncExit(requireKey('y'));
Effect.runFork(background);
```

## Valid, idempotency, host parity

```gherkin
@rule:migrate-run @fix:none @D-YE-05
Scenario: already migrated
  Given `await runOrThrow(program)`
  When the rule runs
  Then it reports 0 diagnostics
```
```ts
await runOrThrow(program);
```

```gherkin
@rule:migrate-run @fix:none @D-YE-05
Scenario: a runPromise method of another object
  Given `runtime.runPromise(eff)` where `runtime` is not the effect namespace
  When the rule runs
  Then there is no report from this rule (managed runtimes belong to migrate-services)
```
```ts
runtime.runPromise(eff);
```

```gherkin
@rule:migrate-run @fix:none @D-YE-05
Scenario: Idempotent second pass
  Given the output of every auto scenario above
  When the rule runs with --fix a second time
  Then it reports 0 diagnostics except the intentional `infoOpFailureWrap`, and the text does not change
```

```gherkin
@rule:migrate-run @fix:auto @D-YE-01
Scenario Outline: Same output in oxlint, ESLint and rslint
  Given the source `await Effect.runPromise(program)`
  When the rule runs with --fix in <host>
  Then the output is `await runOrThrow(program)` byte for byte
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
import { migrateRunRule } from '../../src/rules/migrate-run.ts';

// The scenarios omit imports; the Background says `Effect`, `Exit`, `Cause` are imported from effect.
// This header is prepended to code and output of the cases that need it (reports then sit on line 2).
// Imports are not edited by this rule (D-YE-06), so the header is identical in the output.
// Cases whose output still holds an intentional `infoOpFailureWrap` are marked `followUp`.
const HEADER = "import { Cause, Effect, Exit } from 'effect';\n";
const withHeader = (code: string): string => `${HEADER}${code}`;
const lines = (...rows: string[]): string => rows.join('\n');

const valid: ValidCase[] = [
  {
    name: '[migrate-run] already migrated',
    code: withHeader('await runOrThrow(program);'),
  },
  {
    name: '[migrate-run] a runPromise method of another object',
    code: withHeader('runtime.runPromise(eff);'),
  },
];

/** One auto scenario: a single `autoRunOrThrow` or `autoRunExit` report with the fixed output. */
function auto(
  title: string,
  messageId: 'autoRunOrThrow' | 'autoRunExit',
  code: string,
  output: string,
  position?: readonly [number, number],
): InvalidCase {
  return {
    name: `[migrate-run] ${title}`,
    code: withHeader(code),
    errors: [
      position === undefined ? report(messageId) : reportAt(messageId, position[0], position[1]),
    ],
    output: withHeader(output),
  };
}

const invalid: InvalidCase[] = [
  auto(
    'runPromise',
    'autoRunOrThrow',
    'await Effect.runPromise(program);',
    'await runOrThrow(program);',
    [2, 7],
  ),
  auto(
    'runPromise with a signal option',
    'autoRunOrThrow',
    'Effect.runPromise(p, { signal });',
    'runOrThrow(p, {}, { signal });',
  ),
  auto(
    'runPromiseExit with recognised exit usage',
    'autoRunExit',
    lines(
      'const exit = await Effect.runPromiseExit(main);',
      'if (Exit.isFailure(exit)) {',
      '  const error = Cause.squash(exit.cause);',
      '  report(error);',
      '}',
    ),
    lines(
      'const exit = await runOrThrow(settle(main));',
      "if (exit.kind !== 'ok') {",
      "  const error = exit.kind === 'failure' ? exit.error : exit.kind === 'defect' ? exit.defect : exit.reason;",
      '  report(error);',
      '}',
    ),
  ),
  auto(
    'Exit.isSuccess and the value member',
    'autoRunExit',
    lines(
      'const exit = await Effect.runPromiseExit(job);',
      'if (Exit.isSuccess(exit)) use(exit.value);',
    ),
    lines(
      'const exit = await runOrThrow(settle(job));',
      "if (exit.kind === 'ok') use(exit.value);",
    ),
  ),
  {
    name: '[migrate-run] rejects matcher in a test',
    code: withHeader('await expect(Effect.runPromise(x)).rejects.toThrow(/msg/);'),
    errors: [report('autoRunOrThrow'), report('infoOpFailureWrap')],
    output: withHeader('await expect(runOrThrow(x)).rejects.toThrow(/msg/);'),
    followUp: true,
  },
  {
    name: '[migrate-run] a catch block that inspects the tag',
    code: withHeader(
      "try { await Effect.runPromise(x); } catch (error) { if (error._tag === 'Gone') retire(); }",
    ),
    errors: [report('autoRunOrThrow'), report('infoOpFailureWrap')],
    output: withHeader(
      "try { await runOrThrow(x); } catch (error) { if (error._tag === 'Gone') retire(); }",
    ),
    followUp: true,
  },
  auto(
    'a run of an already rewritten provide',
    'autoRunOrThrow',
    'await Effect.runPromise(provide(x, { delivery: { send } }));',
    'await runOrThrow(provide(x, { delivery: { send } }));',
  ),
  {
    name: '[migrate-run] a namespace import and an alias are both recognised',
    code: lines("import * as Fx from 'effect/Effect';", 'await Fx.runPromise(p);'),
    errors: [report('autoRunOrThrow')],
    output: lines("import * as Fx from 'effect/Effect';", 'await runOrThrow(p);'),
  },
  {
    name: '[migrate-run] runPromiseExit with other exit usage',
    code: withHeader(
      lines(
        'const exit = await Effect.runPromiseExit(main);',
        'Exit.match(exit, { onSuccess: ok, onFailure: bad });',
      ),
    ),
    errors: [
      reportWithSuggestions('suggestRunExit', [
        {
          messageId: 'settleExit',
          output: withHeader(
            lines(
              'const exit = await runOrThrow(settle(main));',
              'Exit.match(exit, { onSuccess: ok, onFailure: bad });',
            ),
          ),
        },
      ]),
    ],
    output: null,
  },
  {
    name: '[migrate-run] runSync, runSyncExit and runFork',
    code: withHeader(
      lines(
        "Effect.runSync(requireKey('x'));",
        "Effect.runSyncExit(requireKey('y'));",
        'Effect.runFork(background);',
      ),
    ),
    errors: [report('manualRunSync'), report('manualRunSync'), report('manualRunSync')],
    output: null,
  },
];

runRuleCases('migrate-run', migrateRunRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });
