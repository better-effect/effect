# Feature: yagni-effect/no-platform-duplicate (packages/lint, src/rules/no-platform-duplicate.ts)

Task T-978 (lint backlog batch E, REPLAN-lint-backlog-2026-11-30). Catalogue row: #47 `no-platform-duplicate` (QG-11, QG-14; DL-34, PT-31, DV-27), severity error, needs syntax-subset, fix `fix` (known 1:1 pairs only), engine L1, letter R (recommended, strict, migrate-from-effect). Rule name in configs: `@better-effect/no-platform-duplicate`. Unit tests are generated from this BDD description.

Native first (DL-34): a platform built-in comes before a library, a library before our own code. The rule reports an import of a known library function that the platform (or core) already provides, from a table of known pairs. Hand-written patterns that borrowed unicorn rules already cover (`prefer-structured-clone`, `prefer-abort-signal-timeout`, `prefer-promise-with-resolvers`) are NOT duplicated here.

Message id and text ("what is wrong. Fix: how"; `{{name}}`, `{{module}}` and `{{platform}}` are data):
- `platformDuplicate`: "`{{name}}` from `{{module}}` duplicates a function the platform already has. Fix: use `{{platform}}`." Data `{ name, module, platform }` (`name` is the local binding as written, `module` the import source, `platform` the replacement from the table).

Rule contract:
- Default table of known pairs (rule-local data file `src/rules/no-platform-duplicate/pairs.ts`, exported as `DEFAULT_PAIRS`; entry shape `{ module, name, platform, fixable }`, `name` is `default` for a default import):
  1. `lodash` and `lodash-es`, named import `cloneDeep` -> `structuredClone`, fixable (a call with exactly one argument);
  2. `uuid`, named import `v4` -> `crypto.randomUUID`, fixable (a call with no argument);
  3. `p-defer`, default import -> `Promise.withResolvers()`, not fixable;
  4. `abort-controller`, default import or named `AbortController` -> `AbortController`, not fixable;
  5. `node-fetch` and `cross-fetch`, default import -> `fetch`, not fixable;
  6. `timers/promises` and `node:timers/promises`, named import `setTimeout` -> `sleep`, not fixable, judged ONLY for calls inside the body of an op (`op()(...)` call imported from `@better-effect/core`).
- Where it reports: for a FIXABLE pair, on every call of the imported binding (`cloneDeep(x)`: the call expression, start of the callee); references that are not calls are not reported. For a NOT fixable pair, once on the import specifier that binds the name, and only when the binding is referenced at least once (an unused import belongs to the borrowed unused-import rule). Pair 6 reports on the call inside an op. A renamed import (`import { cloneDeep as copy }`) is followed.
- Fix, for fixable pairs only, safe 1:1 call replacements: the callee is replaced by the `platform` text and the arguments are kept (`cloneDeep(x)` becomes `structuredClone(x)`, `v4()` becomes `crypto.randomUUID()`). A call with another argument count (`v4(options)`, `cloneDeep(a, b)`) is reported WITHOUT fix. When the first identifier of the `platform` text (`crypto`, `structuredClone`) is bound locally at the call (shadowed), the call is reported without fix.
- One fix per binding: every fixable report of one imported binding carries the same fix, which replaces ALL fixable calls of that binding in the file and removes the import specifier (the whole import declaration with its line break when it was the only specifier) when no reference of the binding is left. When a non-call reference remains (`xs.map(cloneDeep)`), the calls are still replaced and the import stays, so the output compiles under `noUnusedLocals`. The first applied fix wins, the identical others are skipped by the host, and the output is the same after one pass.
- Option `pairs` (array of `{ module: string; name: string; platform: string; fixable: boolean }`, default exported constant `DEFAULT_EXTRA_PAIRS = []`): extra known pairs, added to the default table; an extra entry for the same module and name replaces the default one. A fixable extra pair replaces the callee by `platform` whatever the argument count. All four fields are required: a missing field or an extra property is a configuration error.
- Not judged: `import * as _ from 'lodash'` with `_.cloneDeep(x)` (namespace import, outside this table), a `cloneDeep` that is not imported from a listed module, `import type`.
- Syntax only; `@typed` does not apply. Idempotent: the output has no known pair left. Same output in oxlint, ESLint 10 and rslint.

How to read this file: each scenario is a gherkin block followed by fenced `ts` blocks (source, then the fixed output when a fix applies). Positions are 1-based line:column of the reported node.

Background:
```gherkin
Background:
  Given the rule `yagni-effect/no-platform-duplicate` is enabled at severity error
  And the file under lint is `src/sample.ts`
  And the host is any of oxlint, ESLint 10 or rslint
  And options are empty unless a scenario says otherwise
```

```gherkin
@rule:no-platform-duplicate @phase3 @catalogue:47 @fix:auto @QG-11 @DL-34 @DV-27
Scenario: `cloneDeep(x)` becomes `structuredClone(x)` and the import disappears
  Given the source below
  When the rule runs
  Then it reports `platformDuplicate` at 2:43 covering "cloneDeep(x)" with data name `cloneDeep`, module `lodash`, platform `structuredClone`
  And applying the fix gives the second block
  And the whole import line is removed because it was the only specifier
```
```ts
import { cloneDeep } from 'lodash';
export const copy = (x: { a: number }) => cloneDeep(x);
```
```ts
export const copy = (x: { a: number }) => structuredClone(x);
```

```gherkin
@rule:no-platform-duplicate @phase3 @catalogue:47 @fix:auto @QG-11 @DL-34
Scenario: another specifier of the same import stays
  Given the source below
  When the rule runs
  Then it reports `platformDuplicate` at 2:47 covering "cloneDeep(x)"
  And applying the fix gives the second block
  And only the `cloneDeep` specifier is removed
```
```ts
import { cloneDeep, get } from 'lodash';
export const read = (x: { a: number }) => get(cloneDeep(x), 'a');
```
```ts
import { get } from 'lodash';
export const read = (x: { a: number }) => get(structuredClone(x), 'a');
```

```gherkin
@rule:no-platform-duplicate @phase3 @catalogue:47 @fix:auto @QG-11 @DL-34
Scenario: `lodash-es` is a known module too, and a renamed import is followed
  Given the source below
  When the rule runs
  Then it reports `platformDuplicate` at 2:42 covering "copy(x)" with data name `copy`, module `lodash-es`
  And applying the fix gives the second block
```
```ts
import { cloneDeep as copy } from 'lodash-es';
export const dup = (x: { a: number }) => copy(x);
```
```ts
export const dup = (x: { a: number }) => structuredClone(x);
```

```gherkin
@rule:no-platform-duplicate @phase3 @catalogue:47 @fix:auto @QG-11 @DL-34
Scenario: two calls of `v4` are both fixed and the import is removed once
  Given the source below
  When the rule runs
  Then it reports `platformDuplicate` at 2:21 covering "v4()"
  And it reports `platformDuplicate` at 2:27 covering "v4()"
  And applying the fix gives the second block in one pass
```
```ts
import { v4 } from 'uuid';
export const ids = [v4(), v4()];
```
```ts
export const ids = [crypto.randomUUID(), crypto.randomUUID()];
```

```gherkin
@rule:no-platform-duplicate @phase3 @catalogue:47 @fix:auto @QG-11 @DL-34
Scenario: a call and a non-call reference: the call is fixed, the import is kept
  Given the source below
  When the rule runs
  Then it reports `platformDuplicate` at 2:37 covering "cloneDeep(x)"
  And it does not report the reference `xs.map(cloneDeep)`
  And applying the fix gives the second block
```
```ts
import { cloneDeep } from 'lodash';
export const one = (x: number[]) => cloneDeep(x);
export const many = (xs: number[][]) => xs.map(cloneDeep);
```
```ts
import { cloneDeep } from 'lodash';
export const one = (x: number[]) => structuredClone(x);
export const many = (xs: number[][]) => xs.map(cloneDeep);
```

```gherkin
@rule:no-platform-duplicate @phase3 @catalogue:47 @fix:none @QG-11 @DL-34
Scenario: `v4` with arguments has no platform equivalent, so there is no fix
  Given the source below
  When the rule runs
  Then it reports `platformDuplicate` at 3:19 covering "v4(options)"
  And it offers no fix
```
```ts
import { v4 } from 'uuid';
declare const options: { random: number[] };
export const id = v4(options);
```

```gherkin
@rule:no-platform-duplicate @phase3 @catalogue:47 @fix:none @QG-11 @DL-34
Scenario: `cloneDeep` with a second argument is reported without a fix
  Given the source below
  When the rule runs
  Then it reports `platformDuplicate` at 3:43 covering "cloneDeep(x, extra)"
  And it offers no fix
```
```ts
import { cloneDeep } from 'lodash';
declare const extra: unknown;
export const dup2 = (x: { a: number }) => cloneDeep(x, extra);
```

```gherkin
@rule:no-platform-duplicate @phase3 @catalogue:47 @fix:none @QG-11 @DL-34
Scenario: a shadowed `crypto` makes the replacement unsafe, so there is no fix
  Given the source below
  When the rule runs
  Then it reports `platformDuplicate` at 4:10 covering "v4()"
  And it offers no fix
```
```ts
import { v4 } from 'uuid';
export function make(crypto: { randomUUID: () => number }): string {
  void crypto;
  return v4();
}
```

```gherkin
@rule:no-platform-duplicate @phase3 @catalogue:47 @fix:none @QG-11 @DL-34
Scenario: `p-defer` is reported on its import specifier without a fix
  Given the source below
  When the rule runs
  Then it reports `platformDuplicate` at 1:8 covering "defer" with data name `defer`, module `p-defer`, platform `Promise.withResolvers()`
  And it offers no fix
```
```ts
import defer from 'p-defer';
export const gate = defer<number>();
```

```gherkin
@rule:no-platform-duplicate @phase3 @catalogue:47 @fix:none @QG-11 @DL-34
Scenario: polyfill packages for `AbortController` and `fetch` are reported on their imports
  Given the source below
  When the rule runs
  Then it reports `platformDuplicate` at 1:10 covering "AbortController" with platform `AbortController`
  And it reports `platformDuplicate` at 2:8 covering "nodeFetch" with platform `fetch`
  And it reports `platformDuplicate` at 3:8 covering "crossFetch" with platform `fetch`
  And it offers no fix for any of them
```
```ts
import { AbortController } from 'abort-controller';
import nodeFetch from 'node-fetch';
import crossFetch from 'cross-fetch';
export const controller = new AbortController();
export const a = nodeFetch('https://example.test/a');
export const b = crossFetch('https://example.test/b');
```

```gherkin
@rule:no-platform-duplicate @phase3 @catalogue:47 @fix:none @QG-11 @DL-34
Scenario: an unused import of a known pair is not reported
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import defer from 'p-defer';
export const nothing = 1;
```

```gherkin
@rule:no-platform-duplicate @phase3 @catalogue:47 @fix:none @QG-11 @DL-34 @DV-27
Scenario: `setTimeout` of `timers/promises` inside an op points to core `sleep`
  Given the source below
  When the rule runs
  Then it reports `platformDuplicate` at 4:9 covering "wait(100)" with data name `wait`, module `node:timers/promises`, platform `sleep`
  And it offers no fix
```
```ts
import { op } from '@better-effect/core';
import { setTimeout as wait } from 'node:timers/promises';
export const slow = op()(async () => {
  await wait(100);
  return 1;
});
```

```gherkin
@rule:no-platform-duplicate @phase3 @catalogue:47 @fix:none @QG-11 @DL-34
Scenario: valid, `timers/promises` outside an op is not judged
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { setTimeout as pause } from 'timers/promises';
export const nap = (): Promise<void> => pause(10);
```

```gherkin
@rule:no-platform-duplicate @phase3 @catalogue:47 @fix:none @QG-11 @DL-34
Scenario: valid, the platform function itself and unlisted library functions
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { get } from 'lodash';
import { v7 } from 'uuid';
export const a2 = (x: { a: number }) => structuredClone(get(x, 'a'));
export const b2 = (): string => v7();
```

```gherkin
@rule:no-platform-duplicate @phase3 @catalogue:47 @fix:none @QG-11 @DL-34
Scenario: exceptional, a local function with the same name and a namespace import are not judged
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import * as _ from 'lodash';
const cloneDeep = (x: unknown): unknown => x;
export const a3 = cloneDeep(1);
export const b3 = _.cloneDeep({ a: 1 });
```

```gherkin
@rule:no-platform-duplicate @phase3 @catalogue:47 @fix:auto @QG-11 @DL-34
Scenario: the option `pairs` adds a fixable pair
  Given the option `pairs: [{ module: 'lodash', name: 'clone', platform: 'structuredClone', fixable: true }]`
  And the source below
  When the rule runs
  Then it reports `platformDuplicate` at 2:46 covering "clone(x)" with data module `lodash`, platform `structuredClone`
  And applying the fix gives the second block
```
```ts
import { clone } from 'lodash';
export const shallow = (x: { a: number }) => clone(x);
```
```ts
export const shallow = (x: { a: number }) => structuredClone(x);
```

```gherkin
@rule:no-platform-duplicate @phase3 @catalogue:47 @fix:none @QG-11 @DL-34
Scenario: the option `pairs` adds a pair that is not fixable
  Given the option `pairs: [{ module: 'delay', name: 'default', platform: 'sleep', fixable: false }]`
  And the source below
  When the rule runs
  Then it reports `platformDuplicate` at 1:8 covering "delay" with data module `delay`, platform `sleep`
  And it offers no fix
```
```ts
import delay from 'delay';
export const nap2 = (): Promise<void> => delay(5);
```

```gherkin
@rule:no-platform-duplicate @phase3 @catalogue:47 @fix:none @QG-11
Scenario: invalid options are configuration errors
  Given the option objects `{ pairs: [{ module: 'a', name: 'b', platform: 'c' }] }`, `{ pairs: [{ module: 'a', name: 'b', platform: 'c', fixable: 'yes' }] }` and `{ pairs: 'lodash' }`
  When the options are checked against the rule schema
  Then each of them is rejected
  And `{}` and `{ pairs: [{ module: 'a', name: 'b', platform: 'c', fixable: false }] }` are accepted
```
```ts
export const optionExamples = [{}, { pairs: [{ module: 'a', name: 'b', platform: 'c', fixable: false }] }];
```

```gherkin
@rule:no-platform-duplicate @phase3 @catalogue:47 @fix:auto @QG-11 @DL-34
Scenario: same output in all hosts
  Given a source that differs from the earlier scenarios
  When the rule runs with --fix in oxlint, ESLint 10 and rslint
  Then every host reports `platformDuplicate` at 2:72 covering "cloneDeep(snapshot)" with the same message text
  And every host produces the same output, the second block
```
```ts
import { cloneDeep } from 'lodash';
export const frozen = (snapshot: { items: string[] }) => Object.freeze(cloneDeep(snapshot));
```
```ts
export const frozen = (snapshot: { items: string[] }) => Object.freeze(structuredClone(snapshot));
```
