/*
# Feature: yagni-effect/require-abandon-after (packages/lint, src/rules/require-abandon-after.ts)

Task T-926 (lint backlog batch B, plan row §3.2 #34; QG-10 G3; DL-17; CC-02, CC-19; RT-06; QS-16; Q-P3-17 open, ⚑ LB-11). Catalogue row #34 `require-abandon-after`, severity error, needs syntax, fix `suggestion`, engine L1, preset letter R (recommended, strict, migrate-from-effect). Rule name in configs: `@better-effect/require-abandon-after`. Unit tests are generated from this BDD description.

A scope waits for its children without limit by default (DL-17). Cancellation is cooperative, so a child that ignores its signal can hold the scope forever. At a hard-deadline edge (a Lambda handler, a Workers handler, the shutdown of the process-main recipe) that means the host kills the process at its own deadline instead of the program reporting what hung. `scope(fn, { abandonAfter: ms })` bounds the wait and ends the scope with the defect `AbandonedWork` naming the work that did not stop. Only these edges are required to state it; inner scopes are not.

Status of the API: `scope` and `abandonAfter` are core wave B (REPLAN-core T-643..T-645; `ScopeOptions.abandonAfter` in the core API source). The rule is syntax only and recognises `scope` by its import from `@better-effect/core`, so it is dormant until the export exists; spec fixtures are text only.

Message ids and text (catalogue):
- `missingAbandonAfter` (the report): "A hard-deadline edge opens a scope without a bounded wait, so third-party code that ignores the signal can hang it. Fix: Pass `{ abandonAfter: <ms> }` as the last argument, as the recipe does."
- `addAbandonAfter` (suggestion): what "Bound the wait of this scope"; fix "Add `abandonAfter` with the suggested milliseconds to the scope options".

Rule contract:
- Severity `error`; mode `syntax`, no type information; identical in oxlint, ESLint 10 and rslint.
- Options (object, no other keys): `edgeFiles` (array of strings, default `DEFAULT_EDGE_FILES = ['airlocks/lambda', 'airlocks/workers', 'airlocks/main']`; a custom array REPLACES the default); `suggestMs` (positive integer, default `DEFAULT_SUGGEST_MS = 5000`). Invalid shapes (a string `edgeFiles`, a non-integer or non-positive `suggestMs`, unknown keys) are rejected by the schema.
- Edge file (⚑ LB-11, Q-P3-17 default recognition): the file under lint, as a project-relative path with forward slashes and without its extension (any of `.ts`, `.mts`, `.cts`, `.tsx`, `.js`, `.mjs`, `.cjs`, `.jsx`), ends with one `edgeFiles` entry at a path-segment boundary; or the path without extension followed by `/index` ends with the entry. So `airlocks/lambda.ts`, `src/airlocks/workers.mts` and `airlocks/main/index.ts` match the defaults; `airlocks/lambda-helpers.ts`, `src/airlocks/lambdas.ts` and `src/service.ts` do not. Nothing outside an edge file is judged.
- Recognised call: `scope(body, options?)` where `scope` is imported from `@better-effect/core` (alias and namespace member followed, so `core.scope(...)` counts). A `scope` of another library is not judged.
- Reported node: the whole `scope(...)` call, position of the callee start, when: there is no second argument (including `scope()` with no arguments), or the second argument is an object literal with no `abandonAfter` property (identifier or string key) and no spread, or the object literal has a spread element and no explicit `abandonAfter` property. Not reported: an object literal with an `abandonAfter` key whatever its value (a wrong value is a type matter), and a second argument that is not an object literal (identifier, call, conditional: the rule cannot see inside).
- Suggestion `addAbandonAfter`: no second argument: insert `, { abandonAfter: <suggestMs> }` directly after the first argument (before a trailing comma if present). Object literal without spread and without the key: add the property `abandonAfter: <suggestMs>` as the LAST property: single-line literal `{ a: 1 }` becomes `{ a: 1, abandonAfter: <ms> }`; multi-line literal gets a new line with the indentation of the last existing property, and the comma handling follows the existing last property (a trailing comma is kept and the new property gets one; otherwise a comma is added after the old last property and none after the new one); empty `{}` becomes `{ abandonAfter: <ms> }`. No suggestion when the literal has a spread (the rule cannot tell where the key would win) or when there is no first argument.
- Number format: `suggestMs` is written with `_` thousands separators from 1000 up (`5_000`, `30_000`).
- Idempotent: the suggested code reports nothing.

How to read this file: each scenario is a gherkin block followed by fenced `ts` blocks (source, then the suggested output when a suggestion applies). Positions are 1-based line:column of the reported node, verified by script. Every scenario names the file under lint.

Background:
```gherkin
Background:
  Given the rule `yagni-effect/require-abandon-after` is enabled at severity error
  And the host is any of oxlint, ESLint 10 or rslint
  And no type information is used
  And the options are the defaults unless a scenario sets them
```

```gherkin
@rule:require-abandon-after @phase3 @catalogue:34 @fix:suggest @QG-10 @DL-17 @Q-P3-17 @⚑LB-11
Scenario: a `scope` without options in `airlocks/lambda.ts` is reported and offered the bound
  Given the file under lint is `airlocks/lambda.ts`
  And the source below
  When the rule runs
  Then it reports `missingAbandonAfter` at 3:76 covering "scope(body)"
  And it offers suggestion `addAbandonAfter` and no autofix
  And applying the suggestion gives the second block
```
```ts
import { scope } from '@better-effect/core';
import type { Scope } from '@better-effect/core';
export const handler = (body: (s: Scope<never, {}>) => Promise<number>) => scope(body);
```
```ts
import { scope } from '@better-effect/core';
import type { Scope } from '@better-effect/core';
export const handler = (body: (s: Scope<never, {}>) => Promise<number>) => scope(body, { abandonAfter: 5_000 });
```

```gherkin
@rule:require-abandon-after @phase3 @catalogue:34 @fix:suggest @QG-10 @DL-17 @Q-P3-17 @⚑LB-11
Scenario: options that state only `onExit` get `abandonAfter` added last
  Given the file under lint is `airlocks/workers.ts`
  And the source below
  When the rule runs
  Then it reports `missingAbandonAfter` at 3:81 covering "scope(body, { onExit: 'abort' })"
  And applying suggestion `addAbandonAfter` gives the second block
```
```ts
import { scope } from '@better-effect/core';
import type { Scope } from '@better-effect/core';
export const fetchHandler = (body: (s: Scope<never, {}>) => Promise<number>) => scope(body, { onExit: 'abort' });
```
```ts
import { scope } from '@better-effect/core';
import type { Scope } from '@better-effect/core';
export const fetchHandler = (body: (s: Scope<never, {}>) => Promise<number>) => scope(body, { onExit: 'abort', abandonAfter: 5_000 });
```

```gherkin
@rule:require-abandon-after @phase3 @catalogue:34 @fix:suggest @QG-10 @DL-17 @Q-P3-17 @⚑LB-11
Scenario: a multi-line options literal with a trailing comma gets a new last line
  Given the file under lint is `airlocks/lambda.ts`
  And the source below
  When the rule runs
  Then it reports `missingAbandonAfter` at 3:21 covering "scope("
  And applying suggestion `addAbandonAfter` gives the second block
```
```ts
import { scope } from '@better-effect/core';
declare function body(): Promise<number>;
export const main = scope(body, {
  onExit: 'join',
});
```
```ts
import { scope } from '@better-effect/core';
declare function body(): Promise<number>;
export const main = scope(body, {
  onExit: 'join',
  abandonAfter: 5_000,
});
```

```gherkin
@rule:require-abandon-after @phase3 @catalogue:34 @fix:suggest @QG-10 @DL-17 @Q-P3-17 @⚑LB-11
Scenario: a multi-line options literal without a trailing comma gets a comma and a new last line
  Given the file under lint is `airlocks/main.ts`
  And the source below
  When the rule runs
  Then it reports `missingAbandonAfter` at 3:25 covering "scope("
  And applying suggestion `addAbandonAfter` gives the second block
```
```ts
import { scope } from '@better-effect/core';
declare function body(): Promise<number>;
export const shutdown = scope(body, {
  onExit: 'abort'
});
```
```ts
import { scope } from '@better-effect/core';
declare function body(): Promise<number>;
export const shutdown = scope(body, {
  onExit: 'abort',
  abandonAfter: 5_000
});
```

```gherkin
@rule:require-abandon-after @phase3 @catalogue:34 @fix:suggest @QG-10 @DL-17 @Q-P3-17 @⚑LB-11
Scenario: an empty options literal is filled in
  Given the file under lint is `airlocks/lambda.ts`
  And the source below
  When the rule runs
  Then it reports `missingAbandonAfter` at 3:26 covering "scope(body, {})"
  And applying suggestion `addAbandonAfter` gives the second block
```
```ts
import { scope } from '@better-effect/core';
declare function body(): Promise<number>;
export const withEmpty = scope(body, {});
```
```ts
import { scope } from '@better-effect/core';
declare function body(): Promise<number>;
export const withEmpty = scope(body, { abandonAfter: 5_000 });
```

```gherkin
@rule:require-abandon-after @phase3 @catalogue:34 @fix:suggest @QG-10 @DL-17 @Q-P3-17 @⚑LB-11
Scenario: option `suggestMs` sets the suggested bound and its formatting
  Given the file under lint is `airlocks/lambda.ts`
  And the option `suggestMs` is `30000`
  And the source below
  When the rule runs
  Then it reports `missingAbandonAfter` at 3:25 covering "scope(body)"
  And applying suggestion `addAbandonAfter` gives the second block
```
```ts
import { scope } from '@better-effect/core';
declare function body(): Promise<string>;
export const slowEdge = scope(body);
```
```ts
import { scope } from '@better-effect/core';
declare function body(): Promise<string>;
export const slowEdge = scope(body, { abandonAfter: 30_000 });
```

```gherkin
@rule:require-abandon-after @phase3 @catalogue:34 @fix:suggest @QG-10 @DL-17 @Q-P3-17 @⚑LB-11
Scenario: a trailing comma after the first argument is kept
  Given the file under lint is `airlocks/lambda.ts`
  And the source below
  When the rule runs
  Then it reports `missingAbandonAfter` at 3:25 covering "scope("
  And applying suggestion `addAbandonAfter` gives the second block
```
```ts
import { scope } from '@better-effect/core';
declare function body(): Promise<number>;
export const trailing = scope(
  body,
);
```
```ts
import { scope } from '@better-effect/core';
declare function body(): Promise<number>;
export const trailing = scope(
  body, { abandonAfter: 5_000 },
);
```

```gherkin
@rule:require-abandon-after @phase3 @catalogue:34 @fix:suggest @QG-10 @DL-17 @Q-P3-17 @⚑LB-11
Scenario: the edge is recognised with another extension, a deeper path, an index file and a namespace import
  Given the file under lint is `src/airlocks/workers.mts`
  And the source below
  When the rule runs
  Then it reports `missingAbandonAfter` at 3:24 covering "core.scope(body)"
  And applying suggestion `addAbandonAfter` gives the second block
```
```ts
import * as core from '@better-effect/core';
declare function body(): Promise<number>;
export const viaCore = core.scope(body);
```
```ts
import * as core from '@better-effect/core';
declare function body(): Promise<number>;
export const viaCore = core.scope(body, { abandonAfter: 5_000 });
```

```gherkin
@rule:require-abandon-after @phase3 @catalogue:34 @fix:suggest @QG-10 @DL-17 @Q-P3-17 @⚑LB-11
Scenario: an index file of an edge directory is an edge
  Given the file under lint is `airlocks/main/index.ts`
  And the source below
  When the rule runs
  Then it reports `missingAbandonAfter` at 3:25 covering "nursery(body)"
```
```ts
import { scope as nursery } from '@better-effect/core';
declare function body(): Promise<number>;
export const edgeMain = nursery(body);
```

```gherkin
@rule:require-abandon-after @phase3 @catalogue:34 @fix:none @QG-10 @DL-17 @Q-P3-17 @⚑LB-11
Scenario: exceptional: `scope()` with no argument is reported without suggestion
  Given the file under lint is `airlocks/lambda.ts`
  And the source below
  When the rule runs
  Then it reports `missingAbandonAfter` at 3:23 covering "scope()"
  And it offers no suggestion
```
```ts
import { scope } from '@better-effect/core';
declare const none: never;
export const broken = scope();
void none;
```

```gherkin
@rule:require-abandon-after @phase3 @catalogue:34 @fix:none @QG-10 @DL-17 @Q-P3-17 @⚑LB-11
Scenario: exceptional: a spread in the options is reported without suggestion
  Given the file under lint is `airlocks/lambda.ts`
  And the source below
  When the rule runs
  Then it reports `missingAbandonAfter` at 4:27 covering "scope(body, { ...base })"
  And it reports `missingAbandonAfter` at 5:27 covering "scope(body, { ...base, onExit: 'abort' })"
  And it offers no suggestion for either
```
```ts
import { scope } from '@better-effect/core';
declare function body(): Promise<number>;
declare const base: { readonly onExit: 'abort' };
export const spreadOnly = scope(body, { ...base });
export const spreadMore = scope(body, { ...base, onExit: 'abort' });
```

```gherkin
@rule:require-abandon-after @phase3 @catalogue:34 @fix:none @QG-10 @DL-17 @Q-P3-17 @⚑LB-11
Scenario: exceptional: an options identifier cannot be seen into and is not reported
  Given the file under lint is `airlocks/lambda.ts`
  And the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { scope } from '@better-effect/core';
import type { ScopeOptions } from '@better-effect/core';
declare function body(): Promise<number>;
declare const options: ScopeOptions;
export const viaOptions = scope(body, options);
```

```gherkin
@rule:require-abandon-after @phase3 @catalogue:34 @fix:none @QG-10 @DL-17 @Q-P3-17 @⚑LB-11
Scenario: valid: `abandonAfter` stated, with any value
  Given the file under lint is `airlocks/lambda.ts`
  And the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { scope } from '@better-effect/core';
declare function body(): Promise<number>;
declare const budget: number;
export const a = scope(body, { abandonAfter: 2_000 });
export const b = scope(body, { onExit: 'abort', abandonAfter: budget });
export const c = scope(body, { ...{ onExit: 'join' as const }, 'abandonAfter': 1_000 });
```

```gherkin
@rule:require-abandon-after @phase3 @catalogue:34 @fix:none @QG-10 @DL-17 @Q-P3-17 @⚑LB-11
Scenario: valid: any `scope` outside an edge file
  Given the file under lint is `src/service.ts`
  And the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { scope } from '@better-effect/core';
declare function body(): Promise<number>;
export const inner = scope(body);
export const withOptions = scope(body, { onExit: 'join' });
```

```gherkin
@rule:require-abandon-after @phase3 @catalogue:34 @fix:none @QG-10 @DL-17 @Q-P3-17 @⚑LB-11
Scenario: valid: a file whose name only starts like an edge name
  Given the file under lint is `airlocks/lambda-helpers.ts`
  And the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { scope } from '@better-effect/core';
declare function body(): Promise<number>;
export const helper = scope(body, { onExit: 'abort' });
```

```gherkin
@rule:require-abandon-after @phase3 @catalogue:34 @fix:none @QG-10 @DL-17 @Q-P3-17 @⚑LB-11
Scenario: valid: a `scope` of another library in an edge file
  Given the file under lint is `airlocks/lambda.ts`
  And the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { scope } from 'some-structured-lib';
declare function body(): Promise<number>;
export const other = scope(body);
```

```gherkin
@rule:require-abandon-after @phase3 @catalogue:34 @fix:suggest @QG-10 @DL-17 @Q-P3-17 @⚑LB-11
Scenario: option `edgeFiles` moves the edge and replaces the default list
  Given the option `edgeFiles` is `['src/handler']`
  And the file under lint is `src/handler.ts`
  And the source below
  When the rule runs
  Then it reports `missingAbandonAfter` at 3:22 covering "scope(body)"
  And applying suggestion `addAbandonAfter` gives the second block
```
```ts
import { scope } from '@better-effect/core';
declare function body(): Promise<number>;
export const entry = scope(body);
```
```ts
import { scope } from '@better-effect/core';
declare function body(): Promise<number>;
export const entry = scope(body, { abandonAfter: 5_000 });
```

```gherkin
@rule:require-abandon-after @phase3 @catalogue:34 @fix:none @QG-10 @DL-17 @Q-P3-17 @⚑LB-11
Scenario: valid: with a custom `edgeFiles` the default edges no longer apply
  Given the option `edgeFiles` is `['src/handler']`
  And the file under lint is `airlocks/lambda.ts`
  And the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { scope } from '@better-effect/core';
declare function body(): Promise<number>;
export const stillFine = scope(body);
```

```gherkin
@rule:require-abandon-after @phase3 @catalogue:34 @fix:none @QG-10 @DL-17 @Q-P3-17 @⚑LB-11
Scenario: invalid options are rejected by the schema
  Given the option `edgeFiles` is the string `"airlocks/lambda"`
  Or the option `suggestMs` is `0`, `-5`, `2.5` or the string `"5000"`
  Or the options object has an unknown key `strict`
  When the options are validated
  Then validation fails
  And the options `{}`, `{ edgeFiles: [] }` and `{ edgeFiles: ['src/handler'], suggestMs: 10000 }` are accepted
```

```gherkin
@rule:require-abandon-after @phase3 @catalogue:34 @fix:suggest @QG-10 @DL-17 @Q-P3-17 @⚑LB-11
Scenario: idempotent: the code produced by the suggestion is clean
  Given the file under lint is `airlocks/workers.ts`
  And the source below (the output of the suggestion for a `scope` with `onExit` only)
  When the rule runs
  Then it reports nothing
```
```ts
import { scope } from '@better-effect/core';
declare function body(): Promise<void>;
export const done = scope(body, { onExit: 'join', abandonAfter: 5_000 });
```

```gherkin
@rule:require-abandon-after @phase3 @catalogue:34 @fix:suggest @QG-10 @DL-17 @Q-P3-17 @⚑LB-11
Scenario: same output in all hosts
  Given the file under lint is `airlocks/lambda.ts`
  And the source below
  When the rule runs in oxlint, ESLint 10 and rslint
  Then every host reports `missingAbandonAfter` at 3:25 covering "scope(run)" with the same message text
  And every host offers the same suggestion `addAbandonAfter` with the same output
```
```ts
import { scope } from '@better-effect/core';
declare function run(): Promise<boolean>;
export const handler2 = scope(run);
```

Unit tests are generated from this BDD description.
*/

import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import type { ExpectedReport, ExpectedSuggestion } from '../support/cases.ts';
import { requireAbandonAfterRule } from '../../src/rules/require-abandon-after.ts';

const lines = (...rows: string[]): string => rows.join('\n');
const suggest = (
  base: ExpectedReport,
  suggestions: readonly ExpectedSuggestion[],
): ExpectedReport => ({ ...base, suggestions });

const valid: ValidCase[] = [
  // @rule:require-abandon-after @phase3 @catalogue:34 @fix:none @QG-10 @DL-17 @Q-P3-17 @⚑LB-11
  {
    name: '[require-abandon-after] exceptional: an options identifier cannot be seen into and is not reported',
    code: lines(
      "import { scope } from '@better-effect/core';",
      "import type { ScopeOptions } from '@better-effect/core';",
      'declare function body(): Promise<number>;',
      'declare const options: ScopeOptions;',
      'export const viaOptions = scope(body, options);',
    ),
    filename: 'airlocks/lambda.ts',
  },
  // @rule:require-abandon-after @phase3 @catalogue:34 @fix:none @QG-10 @DL-17 @Q-P3-17 @⚑LB-11
  {
    name: '[require-abandon-after] valid: `abandonAfter` stated, with any value',
    code: lines(
      "import { scope } from '@better-effect/core';",
      'declare function body(): Promise<number>;',
      'declare const budget: number;',
      'export const a = scope(body, { abandonAfter: 2_000 });',
      "export const b = scope(body, { onExit: 'abort', abandonAfter: budget });",
      "export const c = scope(body, { ...{ onExit: 'join' as const }, 'abandonAfter': 1_000 });",
    ),
    filename: 'airlocks/lambda.ts',
  },
  // @rule:require-abandon-after @phase3 @catalogue:34 @fix:none @QG-10 @DL-17 @Q-P3-17 @⚑LB-11
  {
    name: '[require-abandon-after] valid: any `scope` outside an edge file',
    code: lines(
      "import { scope } from '@better-effect/core';",
      'declare function body(): Promise<number>;',
      'export const inner = scope(body);',
      "export const withOptions = scope(body, { onExit: 'join' });",
    ),
    filename: 'src/service.ts',
  },
  // @rule:require-abandon-after @phase3 @catalogue:34 @fix:none @QG-10 @DL-17 @Q-P3-17 @⚑LB-11
  {
    name: '[require-abandon-after] valid: a file whose name only starts like an edge name',
    code: lines(
      "import { scope } from '@better-effect/core';",
      'declare function body(): Promise<number>;',
      "export const helper = scope(body, { onExit: 'abort' });",
    ),
    filename: 'airlocks/lambda-helpers.ts',
  },
  // @rule:require-abandon-after @phase3 @catalogue:34 @fix:none @QG-10 @DL-17 @Q-P3-17 @⚑LB-11
  {
    name: '[require-abandon-after] valid: a `scope` of another library in an edge file',
    code: lines(
      "import { scope } from 'some-structured-lib';",
      'declare function body(): Promise<number>;',
      'export const other = scope(body);',
    ),
    filename: 'airlocks/lambda.ts',
  },
  // @rule:require-abandon-after @phase3 @catalogue:34 @fix:none @QG-10 @DL-17 @Q-P3-17 @⚑LB-11
  {
    name: '[require-abandon-after] valid: with a custom `edgeFiles` the default edges no longer apply',
    code: lines(
      "import { scope } from '@better-effect/core';",
      'declare function body(): Promise<number>;',
      'export const stillFine = scope(body);',
    ),
    filename: 'airlocks/lambda.ts',
    options: [{ edgeFiles: ['src/handler'] }],
  },
  // @rule:require-abandon-after @phase3 @catalogue:34 @fix:suggest @QG-10 @DL-17 @Q-P3-17 @⚑LB-11
  {
    name: '[require-abandon-after] idempotent: the code produced by the suggestion is clean',
    code: lines(
      "import { scope } from '@better-effect/core';",
      'declare function body(): Promise<void>;',
      "export const done = scope(body, { onExit: 'join', abandonAfter: 5_000 });",
    ),
    filename: 'airlocks/workers.ts',
  },
];

const invalid: InvalidCase[] = [
  // @rule:require-abandon-after @phase3 @catalogue:34 @fix:suggest @QG-10 @DL-17 @Q-P3-17 @⚑LB-11
  {
    name: '[require-abandon-after] a `scope` without options in `airlocks/lambda.ts` is reported and offered the bound',
    code: lines(
      "import { scope } from '@better-effect/core';",
      "import type { Scope } from '@better-effect/core';",
      'export const handler = (body: (s: Scope<never, {}>) => Promise<number>) => scope(body);',
    ),
    filename: 'airlocks/lambda.ts',
    errors: [
      suggest(reportAt('missingAbandonAfter', 3, 76), [
        {
          messageId: 'addAbandonAfter',
          output: lines(
            "import { scope } from '@better-effect/core';",
            "import type { Scope } from '@better-effect/core';",
            'export const handler = (body: (s: Scope<never, {}>) => Promise<number>) => scope(body, { abandonAfter: 5_000 });',
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:require-abandon-after @phase3 @catalogue:34 @fix:suggest @QG-10 @DL-17 @Q-P3-17 @⚑LB-11
  {
    name: '[require-abandon-after] options that state only `onExit` get `abandonAfter` added last',
    code: lines(
      "import { scope } from '@better-effect/core';",
      "import type { Scope } from '@better-effect/core';",
      "export const fetchHandler = (body: (s: Scope<never, {}>) => Promise<number>) => scope(body, { onExit: 'abort' });",
    ),
    filename: 'airlocks/workers.ts',
    errors: [
      suggest(reportAt('missingAbandonAfter', 3, 81), [
        {
          messageId: 'addAbandonAfter',
          output: lines(
            "import { scope } from '@better-effect/core';",
            "import type { Scope } from '@better-effect/core';",
            "export const fetchHandler = (body: (s: Scope<never, {}>) => Promise<number>) => scope(body, { onExit: 'abort', abandonAfter: 5_000 });",
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:require-abandon-after @phase3 @catalogue:34 @fix:suggest @QG-10 @DL-17 @Q-P3-17 @⚑LB-11
  {
    name: '[require-abandon-after] a multi-line options literal with a trailing comma gets a new last line',
    code: lines(
      "import { scope } from '@better-effect/core';",
      'declare function body(): Promise<number>;',
      'export const main = scope(body, {',
      "  onExit: 'join',",
      '});',
    ),
    filename: 'airlocks/lambda.ts',
    errors: [
      suggest(reportAt('missingAbandonAfter', 3, 21), [
        {
          messageId: 'addAbandonAfter',
          output: lines(
            "import { scope } from '@better-effect/core';",
            'declare function body(): Promise<number>;',
            'export const main = scope(body, {',
            "  onExit: 'join',",
            '  abandonAfter: 5_000,',
            '});',
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:require-abandon-after @phase3 @catalogue:34 @fix:suggest @QG-10 @DL-17 @Q-P3-17 @⚑LB-11
  {
    name: '[require-abandon-after] a multi-line options literal without a trailing comma gets a comma and a new last line',
    code: lines(
      "import { scope } from '@better-effect/core';",
      'declare function body(): Promise<number>;',
      'export const shutdown = scope(body, {',
      "  onExit: 'abort'",
      '});',
    ),
    filename: 'airlocks/main.ts',
    errors: [
      suggest(reportAt('missingAbandonAfter', 3, 25), [
        {
          messageId: 'addAbandonAfter',
          output: lines(
            "import { scope } from '@better-effect/core';",
            'declare function body(): Promise<number>;',
            'export const shutdown = scope(body, {',
            "  onExit: 'abort',",
            '  abandonAfter: 5_000',
            '});',
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:require-abandon-after @phase3 @catalogue:34 @fix:suggest @QG-10 @DL-17 @Q-P3-17 @⚑LB-11
  {
    name: '[require-abandon-after] an empty options literal is filled in',
    code: lines(
      "import { scope } from '@better-effect/core';",
      'declare function body(): Promise<number>;',
      'export const withEmpty = scope(body, {});',
    ),
    filename: 'airlocks/lambda.ts',
    errors: [
      suggest(reportAt('missingAbandonAfter', 3, 26), [
        {
          messageId: 'addAbandonAfter',
          output: lines(
            "import { scope } from '@better-effect/core';",
            'declare function body(): Promise<number>;',
            'export const withEmpty = scope(body, { abandonAfter: 5_000 });',
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:require-abandon-after @phase3 @catalogue:34 @fix:suggest @QG-10 @DL-17 @Q-P3-17 @⚑LB-11
  {
    name: '[require-abandon-after] option `suggestMs` sets the suggested bound and its formatting',
    code: lines(
      "import { scope } from '@better-effect/core';",
      'declare function body(): Promise<string>;',
      'export const slowEdge = scope(body);',
    ),
    filename: 'airlocks/lambda.ts',
    options: [{ suggestMs: 30000 }],
    errors: [
      suggest(reportAt('missingAbandonAfter', 3, 25), [
        {
          messageId: 'addAbandonAfter',
          output: lines(
            "import { scope } from '@better-effect/core';",
            'declare function body(): Promise<string>;',
            'export const slowEdge = scope(body, { abandonAfter: 30_000 });',
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:require-abandon-after @phase3 @catalogue:34 @fix:suggest @QG-10 @DL-17 @Q-P3-17 @⚑LB-11
  {
    name: '[require-abandon-after] a trailing comma after the first argument is kept',
    code: lines(
      "import { scope } from '@better-effect/core';",
      'declare function body(): Promise<number>;',
      'export const trailing = scope(',
      '  body,',
      ');',
    ),
    filename: 'airlocks/lambda.ts',
    errors: [
      suggest(reportAt('missingAbandonAfter', 3, 25), [
        {
          messageId: 'addAbandonAfter',
          output: lines(
            "import { scope } from '@better-effect/core';",
            'declare function body(): Promise<number>;',
            'export const trailing = scope(',
            '  body, { abandonAfter: 5_000 },',
            ');',
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:require-abandon-after @phase3 @catalogue:34 @fix:suggest @QG-10 @DL-17 @Q-P3-17 @⚑LB-11
  {
    name: '[require-abandon-after] the edge is recognised with another extension, a deeper path, an index file and a namespace import',
    code: lines(
      "import * as core from '@better-effect/core';",
      'declare function body(): Promise<number>;',
      'export const viaCore = core.scope(body);',
    ),
    filename: 'src/airlocks/workers.mts',
    errors: [
      suggest(reportAt('missingAbandonAfter', 3, 24), [
        {
          messageId: 'addAbandonAfter',
          output: lines(
            "import * as core from '@better-effect/core';",
            'declare function body(): Promise<number>;',
            'export const viaCore = core.scope(body, { abandonAfter: 5_000 });',
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:require-abandon-after @phase3 @catalogue:34 @fix:suggest @QG-10 @DL-17 @Q-P3-17 @⚑LB-11
  {
    name: '[require-abandon-after] an index file of an edge directory is an edge',
    code: lines(
      "import { scope as nursery } from '@better-effect/core';",
      'declare function body(): Promise<number>;',
      'export const edgeMain = nursery(body);',
    ),
    filename: 'airlocks/main/index.ts',
    errors: [
      suggest(reportAt('missingAbandonAfter', 3, 25), [
        {
          messageId: 'addAbandonAfter',
          output: lines(
            "import { scope as nursery } from '@better-effect/core';",
            'declare function body(): Promise<number>;',
            'export const edgeMain = nursery(body, { abandonAfter: 5_000 });',
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:require-abandon-after @phase3 @catalogue:34 @fix:none @QG-10 @DL-17 @Q-P3-17 @⚑LB-11
  {
    name: '[require-abandon-after] exceptional: `scope()` with no argument is reported without suggestion',
    code: lines(
      "import { scope } from '@better-effect/core';",
      'declare const none: never;',
      'export const broken = scope();',
      'void none;',
    ),
    filename: 'airlocks/lambda.ts',
    errors: [suggest(reportAt('missingAbandonAfter', 3, 23), [])],
    output: null,
  },
  // @rule:require-abandon-after @phase3 @catalogue:34 @fix:none @QG-10 @DL-17 @Q-P3-17 @⚑LB-11
  {
    name: '[require-abandon-after] exceptional: a spread in the options is reported without suggestion',
    code: lines(
      "import { scope } from '@better-effect/core';",
      'declare function body(): Promise<number>;',
      "declare const base: { readonly onExit: 'abort' };",
      'export const spreadOnly = scope(body, { ...base });',
      "export const spreadMore = scope(body, { ...base, onExit: 'abort' });",
    ),
    filename: 'airlocks/lambda.ts',
    errors: [
      suggest(reportAt('missingAbandonAfter', 4, 27), []),
      suggest(reportAt('missingAbandonAfter', 5, 27), []),
    ],
    output: null,
  },
  // @rule:require-abandon-after @phase3 @catalogue:34 @fix:suggest @QG-10 @DL-17 @Q-P3-17 @⚑LB-11
  {
    name: '[require-abandon-after] option `edgeFiles` moves the edge and replaces the default list',
    code: lines(
      "import { scope } from '@better-effect/core';",
      'declare function body(): Promise<number>;',
      'export const entry = scope(body);',
    ),
    filename: 'src/handler.ts',
    options: [{ edgeFiles: ['src/handler'] }],
    errors: [
      suggest(reportAt('missingAbandonAfter', 3, 22), [
        {
          messageId: 'addAbandonAfter',
          output: lines(
            "import { scope } from '@better-effect/core';",
            'declare function body(): Promise<number>;',
            'export const entry = scope(body, { abandonAfter: 5_000 });',
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:require-abandon-after @phase3 @catalogue:34 @fix:suggest @QG-10 @DL-17 @Q-P3-17 @⚑LB-11
  {
    name: '[require-abandon-after] same output in all hosts',
    code: lines(
      "import { scope } from '@better-effect/core';",
      'declare function run(): Promise<boolean>;',
      'export const handler2 = scope(run);',
    ),
    filename: 'airlocks/lambda.ts',
    errors: [
      suggest(reportAt('missingAbandonAfter', 3, 25), [
        {
          messageId: 'addAbandonAfter',
          output: lines(
            "import { scope } from '@better-effect/core';",
            'declare function run(): Promise<boolean>;',
            'export const handler2 = scope(run, { abandonAfter: 5_000 });',
          ),
        },
      ]),
    ],
    output: null,
  },
];

runRuleCases(
  'require-abandon-after',
  requireAbandonAfterRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

describe('require-abandon-after options', () => {
  const accepts = (...options: unknown[]): boolean =>
    acceptsOptions('require-abandon-after', requireAbandonAfterRule, options);
  // @rule:require-abandon-after @phase3 @catalogue:34 @fix:none @QG-10 @DL-17 @Q-P3-17 @⚑LB-11
  it('[require-abandon-after] invalid options are rejected by the schema', () => {
    expect(accepts({ edgeFiles: 'airlocks/lambda' })).toBe(false);
    expect(accepts({ edgeFiles: [1] })).toBe(false);
    expect(accepts({ suggestMs: 0 })).toBe(false);
    expect(accepts({ suggestMs: -5 })).toBe(false);
    expect(accepts({ suggestMs: 2.5 })).toBe(false);
    expect(accepts({ suggestMs: '5000' })).toBe(false);
    expect(accepts({ strict: true })).toBe(false);
  });
  it('[require-abandon-after] accepts no option, an empty object, an empty edge list and both options', () => {
    expect(accepts()).toBe(true);
    expect(accepts({})).toBe(true);
    expect(accepts({ edgeFiles: [] })).toBe(true);
    expect(accepts({ edgeFiles: ['src/handler'], suggestMs: 10000 })).toBe(true);
  });
});
