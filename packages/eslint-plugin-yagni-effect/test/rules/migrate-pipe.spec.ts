/*
# Feature: yagni-effect/migrate-pipe (packages/eslint-plugin-yagni-effect, src/rules/migrate-pipe.ts)

Task T-307. Rule kind: migration. Mode: syntax. Fix: auto. Decision D-YE-08: pipelines become nested data-first calls, so every pass still yields valid Effect code and each other rule rewrites one call at a time.

Recognition (syntax only): a call `recv.pipe(a1, ..., an)` is a pipeline when every argument is a call or bare member reference whose callee is `<Namespace>.<member>` with Namespace one of the local bindings of `Effect`, `Layer`, `Schedule`, `Stream` imported from `effect` or `effect/<Module>`. The function form `pipe(recv, a1, ..., an)` is recognised when `pipe` is bound to the `effect` / `effect/Function` export. Receiver and arguments are copied from source text; only the wrapper changes. Import declarations are never touched here (D-YE-06): examples omit them, and `pipe` becomes dead for migrate-imports.

Rewrite: each data-last argument `Ns.m(x1, ..., xk)` becomes `Ns.m(<previous>, x1, ..., xk)`; a bare reference `Ns.m` becomes `Ns.m(<previous>)`. Output is one line per nesting level; the formatter reflows later.

Message ids: `autoPipe` (fix: auto, guide `#pipe`), `manualPipeArg` (no fix, guide `#pipe`), `manualPipeShape` (no fix, guide `#pipe`).

How to read this file: each scenario is a gherkin block followed by fenced `ts` blocks (source, then expected output). Unit tests are generated from this BDD description.

Background:
```gherkin
Background:
  Given the rule `yagni-effect/migrate-pipe` is enabled at severity error
  And the file under lint is `src/sample.ts` with `Effect`, `Layer`, `Schedule` and `pipe` imported from effect
  And the host is any of oxlint, ESLint 10 or rslint
```

## Auto

```gherkin
@rule:migrate-pipe @fix:auto @map:Effect.pipe @D-YE-08
Scenario: a single pipe argument
  Given the source below
  When the rule runs with --fix
  Then it reports `autoPipe` at 1:1 and the output is the second block
```
```ts
x.pipe(Effect.map(f));
```
```ts
Effect.map(x, f);
```

```gherkin
@rule:migrate-pipe @fix:auto @map:Effect.pipe @D-YE-08
Scenario: several arguments nest left to right
  Given the source below
  When the rule runs with --fix
  Then the first argument is applied innermost
```
```ts
x.pipe(Effect.map(f), Effect.mapError(g));
```
```ts
Effect.mapError(Effect.map(x, f), g);
```

```gherkin
@rule:migrate-pipe @fix:auto @map:Function.pipe @D-YE-08
Scenario: the function form pipe from effect
  Given the source below
  When the rule runs with --fix
  Then the output has no call of `pipe`, and the `pipe` import becomes dead for migrate-imports
```
```ts
pipe(x, Effect.map(f));
```
```ts
Effect.map(x, f);
```

```gherkin
@rule:migrate-pipe @fix:auto @map:Layer.pipe @D-YE-08 @pr55:src/handler.ts:139
Scenario: layer pipes
  Given the source below, modelled on the router's layer assembly
  When the rule runs with --fix
  Then the output is the second block
```
```ts
Layer.mergeAll(a, b).pipe(Layer.provideMerge(c));
```
```ts
Layer.provideMerge(Layer.mergeAll(a, b), c);
```

```gherkin
@rule:migrate-pipe @fix:auto @map:Effect.pipe @D-YE-08 @pr55:src/delivery.ts:151
Scenario: a pipeline of retry and catchTag with object arguments
  Given the source below, modelled on the delivery retry chain
  When the rule runs with --fix
  Then arguments keep their original text, including object literals and arrow functions
```
```ts
attempt.pipe(
  Effect.retry({ times: 1, schedule: Schedule.spaced(delay) }),
  Effect.catchTag('Busy', (e) => Effect.succeed(e.outcome)),
);
```
```ts
Effect.catchTag(Effect.retry(attempt, { times: 1, schedule: Schedule.spaced(delay) }), 'Busy', (e) => Effect.succeed(e.outcome));
```

```gherkin
@rule:migrate-pipe @fix:auto @map:Effect.pipe @D-YE-08 @pr55:src/handler.ts:103
Scenario: a pipeline whose receiver is a call
  Given the receiver `fanOut(event, startedAt)` and one `Effect.catchTags` argument with a handler object
  When the rule runs with --fix
  Then the receiver text appears once as the first argument of `Effect.catchTags`
```
```ts
fanOut(event, startedAt).pipe(Effect.catchTags({ Missing: () => reply(400) }));
```
```ts
Effect.catchTags(fanOut(event, startedAt), { Missing: () => reply(400) });
```

```gherkin
@rule:migrate-pipe @fix:auto @map:Effect.pipe @D-YE-08
Scenario: a bare member reference as argument
  Given an argument that is a member without a call
  When the rule runs with --fix
  Then the receiver becomes the sole argument of the call
```
```ts
x.pipe(Effect.asVoid);
```
```ts
Effect.asVoid(x);
```

```gherkin
@rule:migrate-pipe @fix:auto @map:Effect.pipe @D-YE-08
Scenario: the receiver text is moved once and comments inside it are kept
  Given a line comment between the receiver and the dot
  When the rule runs with --fix
  Then the comment stays with the receiver text (the newline after it is kept so the comment cannot swallow code) and nothing else in the file changes
```
```ts
load(id) // c
  .pipe(Effect.tap(log));
```
```ts
Effect.tap(load(id) // c
, log);
```

```gherkin
@rule:migrate-pipe @fix:auto @map:Effect.pipe @D-YE-05
Scenario: the inner pipe is rewritten first
  Given a pipe whose argument contains another pipe
  When the rule runs with --fix in pass 1
  Then only the inner pipeline is rewritten and the outer is not reported as fixable in the same pass
  And pass 2 rewrites the outer pipeline
```
```ts
a.pipe(Effect.map((v) => v.pipe(Effect.as(1))));
```
```ts
a.pipe(Effect.map((v) => Effect.as(v, 1)));
```
```ts
Effect.map(a, (v) => Effect.as(v, 1));
```

```gherkin
@rule:migrate-pipe @fix:auto @map:Effect.pipe @D-YE-08
Scenario: a namespace import of effect/Effect is recognised
  Given `import * as Effect from 'effect/Effect'` binds the namespace
  When the rule runs with --fix
  Then the pipeline is rewritten exactly as with a named import
```
```ts
x.pipe(Effect.map(f));
```
```ts
Effect.map(x, f);
```

```gherkin
@rule:migrate-pipe @fix:auto @map:Effect.pipe @D-YE-08
Scenario: an aliased effect namespace is recognised by its local name
  Given `Effect` is imported as `E`
  When the rule runs with --fix
  Then the output keeps the alias `E`
```
```ts
x.pipe(E.map(f), E.tap(g));
```
```ts
E.tap(E.map(x, f), g);
```

```gherkin
@rule:migrate-pipe @fix:auto @map:Effect.pipe @D-YE-08
Scenario: a pipe on this
  Given a method that pipes a member effect
  When the rule runs with --fix
  Then `this` is copied as the receiver
```
```ts
class S { run() { return this.job.pipe(Effect.map(f)); } }
```
```ts
class S { run() { return Effect.map(this.job, f); } }
```

```gherkin
@rule:migrate-pipe @fix:auto @map:Function.pipe @D-YE-08
Scenario: a sequence-expression receiver keeps its parentheses
  Given a receiver written as `(a, b)`
  When the rule runs with --fix
  Then the receiver stays parenthesised so the call arity is unchanged
```
```ts
(a, b).pipe(Effect.map(f));
```
```ts
Effect.map((a, b), f);
```

```gherkin
@rule:migrate-pipe @fix:auto @map:Effect.pipe @D-YE-08
Scenario: pipe with zero arguments
  Given `x.pipe()` on an effect-typed receiver whose file imports effect
  When the rule runs with --fix
  Then the call is replaced by its receiver
```
```ts
const same = x.pipe();
```
```ts
const same = x;
```

## Valid

```gherkin
@rule:migrate-pipe @fix:none @D-YE-08
Scenario: a Node stream pipe is ignored
  Given `readable.pipe(writable)` where no argument is an effect member call
  When the rule runs
  Then there is no report
```
```ts
readable.pipe(writable);
```

```gherkin
@rule:migrate-pipe @fix:none @D-YE-08
Scenario: a pipe function that is not the effect one is ignored
  Given `pipe` is declared locally or imported from another package
  When the rule runs
  Then there is no report
```
```ts
import { pipe } from 'ramda';
const n = pipe(a, b);
```

## Manual

```gherkin
@rule:migrate-pipe @fix:manual @map:Effect.pipe @D-YE-08
Scenario: an argument that is not a dual effect member in a pipeline that has effect members
  Given a pipeline mixing `Effect.map(f)` and a user operator
  When the rule runs
  Then it reports `manualPipeArg` at the offending argument (1:25) and offers no fix
```
```ts
x.pipe(Effect.map(f), myOperator);
```

```gherkin
@rule:migrate-pipe @fix:manual @map:Effect.pipe @D-YE-08
Scenario: spread arguments
  Given `x.pipe(...ops)` on a receiver that is a call of an effect member
  When the rule runs
  Then it reports `manualPipeShape` and offers no fix
```
```ts
Effect.succeed(1).pipe(...ops);
```

```gherkin
@rule:migrate-pipe @fix:manual @map:Effect.pipe @D-YE-08
Scenario: optional call
  Given `x?.pipe(Effect.map(f))`
  When the rule runs
  Then it reports `manualPipeShape` and offers no fix, because the rewrite would change null handling
```
```ts
x?.pipe(Effect.map(f));
```

## Exceptional, idempotency, host parity

```gherkin
@rule:migrate-pipe @fix:none @D-YE-05
Scenario: Idempotent second pass
  Given the output of every auto scenario above, for example `Effect.mapError(Effect.map(x, f), g)`
  When the rule runs with --fix a second time
  Then it reports 0 diagnostics and the text does not change
```

```gherkin
@rule:migrate-pipe @fix:auto @D-YE-01
Scenario Outline: Same output in oxlint, ESLint and rslint
  Given the source `x.pipe(Effect.map(f), Effect.mapError(g))`
  When the rule runs with --fix in <host>
  Then the output is `Effect.mapError(Effect.map(x, f), g)` byte for byte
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
import { migratePipeRule } from '../../src/rules/migrate-pipe.ts';

// The feature omits imports from its examples and says the file imports Effect, Layer, Schedule and pipe
// from effect (Background); this header is prepended to code and output of those scenarios.
const HEADER = "import { Effect, Layer, Schedule, pipe } from 'effect';\n";
const withHeader = (code: string): string => `${HEADER}${code}`;

const valid: ValidCase[] = [
  {
    name: '[migrate-pipe] a Node stream pipe is ignored',
    code: withHeader('readable.pipe(writable);'),
  },
  {
    name: '[migrate-pipe] a pipe function that is not the effect one is ignored',
    code: ["import { pipe } from 'ramda';", 'const n = pipe(a, b);'].join('\n'),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[migrate-pipe] a single pipe argument',
    code: withHeader('x.pipe(Effect.map(f));'),
    errors: [reportAt('autoPipe', 2, 1)],
    output: withHeader('Effect.map(x, f);'),
  },
  {
    name: '[migrate-pipe] several arguments nest left to right',
    code: withHeader('x.pipe(Effect.map(f), Effect.mapError(g));'),
    errors: [report('autoPipe')],
    output: withHeader('Effect.mapError(Effect.map(x, f), g);'),
  },
  {
    name: '[migrate-pipe] the function form pipe from effect',
    code: withHeader('pipe(x, Effect.map(f));'),
    errors: [report('autoPipe')],
    output: withHeader('Effect.map(x, f);'),
  },
  {
    name: '[migrate-pipe] layer pipes',
    code: withHeader('Layer.mergeAll(a, b).pipe(Layer.provideMerge(c));'),
    errors: [report('autoPipe')],
    output: withHeader('Layer.provideMerge(Layer.mergeAll(a, b), c);'),
  },
  {
    name: '[migrate-pipe] a pipeline of retry and catchTag with object arguments',
    code: withHeader(
      [
        'attempt.pipe(',
        '  Effect.retry({ times: 1, schedule: Schedule.spaced(delay) }),',
        "  Effect.catchTag('Busy', (e) => Effect.succeed(e.outcome)),",
        ');',
      ].join('\n'),
    ),
    errors: [report('autoPipe')],
    output: withHeader(
      "Effect.catchTag(Effect.retry(attempt, { times: 1, schedule: Schedule.spaced(delay) }), 'Busy', (e) => Effect.succeed(e.outcome));",
    ),
  },
  {
    name: '[migrate-pipe] a pipeline whose receiver is a call',
    code: withHeader(
      'fanOut(event, startedAt).pipe(Effect.catchTags({ Missing: () => reply(400) }));',
    ),
    errors: [report('autoPipe')],
    output: withHeader(
      'Effect.catchTags(fanOut(event, startedAt), { Missing: () => reply(400) });',
    ),
  },
  {
    name: '[migrate-pipe] a bare member reference as argument',
    code: withHeader('x.pipe(Effect.asVoid);'),
    errors: [report('autoPipe')],
    output: withHeader('Effect.asVoid(x);'),
  },
  {
    name: '[migrate-pipe] the receiver text is moved once and comments inside it are kept',
    code: withHeader(['load(id) // c', '  .pipe(Effect.tap(log));'].join('\n')),
    errors: [report('autoPipe')],
    output: withHeader(['Effect.tap(load(id) // c', ', log);'].join('\n')),
  },
  {
    name: '[migrate-pipe] the inner pipe is rewritten first (pass 1, outer not fixed in the same pass)',
    code: withHeader('a.pipe(Effect.map((v) => v.pipe(Effect.as(1))));'),
    errors: [report('autoPipe'), report('autoPipe')],
    output: withHeader('a.pipe(Effect.map((v) => Effect.as(v, 1)));'),
    followUp: true,
  },
  {
    name: '[migrate-pipe] the inner pipe is rewritten first (pass 2 rewrites the outer pipeline)',
    code: withHeader('a.pipe(Effect.map((v) => Effect.as(v, 1)));'),
    errors: [report('autoPipe')],
    output: withHeader('Effect.map(a, (v) => Effect.as(v, 1));'),
  },
  {
    name: '[migrate-pipe] a namespace import of effect/Effect is recognised',
    code: ["import * as Effect from 'effect/Effect';", 'x.pipe(Effect.map(f));'].join('\n'),
    errors: [report('autoPipe')],
    output: ["import * as Effect from 'effect/Effect';", 'Effect.map(x, f);'].join('\n'),
  },
  {
    name: '[migrate-pipe] an aliased effect namespace is recognised by its local name',
    code: ["import { Effect as E } from 'effect';", 'x.pipe(E.map(f), E.tap(g));'].join('\n'),
    errors: [report('autoPipe')],
    output: ["import { Effect as E } from 'effect';", 'E.tap(E.map(x, f), g);'].join('\n'),
  },
  {
    name: '[migrate-pipe] a pipe on this',
    code: withHeader('class S { run() { return this.job.pipe(Effect.map(f)); } }'),
    errors: [report('autoPipe')],
    output: withHeader('class S { run() { return Effect.map(this.job, f); } }'),
  },
  {
    name: '[migrate-pipe] a sequence-expression receiver keeps its parentheses',
    code: withHeader('(a, b).pipe(Effect.map(f));'),
    errors: [report('autoPipe')],
    output: withHeader('Effect.map((a, b), f);'),
  },
  {
    name: '[migrate-pipe] pipe with zero arguments',
    code: withHeader('const same = x.pipe();'),
    errors: [report('autoPipe')],
    output: withHeader('const same = x;'),
  },
  {
    name: '[migrate-pipe] an argument that is not a dual effect member in a pipeline that has effect members',
    code: withHeader('x.pipe(Effect.map(f), myOperator);'),
    errors: [report('manualPipeArg')],
    output: null,
  },
  {
    name: '[migrate-pipe] spread arguments',
    code: withHeader('Effect.succeed(1).pipe(...ops);'),
    errors: [report('manualPipeShape')],
    output: null,
  },
  {
    name: '[migrate-pipe] optional call',
    code: withHeader('x?.pipe(Effect.map(f));'),
    errors: [report('manualPipeShape')],
    output: null,
  },
];

runRuleCases('migrate-pipe', migratePipeRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });
