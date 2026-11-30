/*
# Feature: yagni-effect/race-semantics (packages/lint, src/rules/race-semantics.ts)

Task T-932 (lint backlog batch B, plan row §3.2b P2, proposed; QG-15; DV-11; DL-59; Q-P3-23 item 2; ⚑ LB-01). Catalogue row `race-semantics`, severity warn, needs syntax-subset, fix none, engine L1, preset: none for now (⚑ LB-01: built and registered, in no preset; the intended home is `migrate-from-effect`, where DV-11 names it, pending the user's confirmation). Rule name in configs: `@better-effect/race-semantics`. Unit tests are generated from this BDD description.

In Effect, `race` finished with the first contender to succeed. DL-59 (30 Nov) keeps both names with JavaScript meanings: core `race` is the first to settle (a failure that arrives first wins, like `Promise.race`) and core `any` is the first success (like `Promise.any`). Code that came from Effect and still says `race` therefore changed meaning without a type error. The migration codemod maps Effect's `race` to `any`; this rule is the safety net for hand-migrated or agent-written code: it asks the author to confirm every use of `race`.

Message id and text (catalogue):
- `raceSemantics`: "`race` here means the first to settle; in code that came from Effect it meant the first to succeed. Fix: Use `any` for the first success; keep `race` only where the first to settle is meant."

Rule contract:
- Severity `warn`; no options; mode `syntax-subset` (name resolution by imports and local shadowing only, no data flow); identical in oxlint, ESLint 10 and rslint; no type information. Fix kind `none`: only the author knows which meaning is wanted, so there is no autofix and no suggestion (a rename to `any` would change behaviour when the settle meaning was intended).
- Recognised call: `race(...)` where the callee is `race` imported as a value from `@better-effect/core` (alias aware: `import { race as first }` makes `first(...)` count; namespace member `core.race(...)` counts). Every such call is reported, whatever its arguments, once, on the call expression (position of the callee start).
- Not reported: `any(...)` (the other meaning), `Promise.race(...)` (owned by `no-promise-all-in-op` inside ops), a `race` imported from another library, a `race` that is a local binding (parameter, variable, function) shadowing the import, a type-only import of `race`, and a mention of `race` that is not a call (a reference passed as a value, an export specifier).
- The rule is deliberately noisy and unconditional (it cannot know the author's intent); that is why it is in no preset until LB-01 is decided.

How to read this file: each scenario is a gherkin block followed by fenced `ts` blocks (source). Positions are 1-based line:column of the reported node, verified by script. No fix, so no output blocks.

Background:
```gherkin
Background:
  Given the rule `yagni-effect/race-semantics` is enabled at severity warn
  And the file under lint is `src/sample.ts`
  And the host is any of oxlint, ESLint 10 or rslint
  And no type information is used
```

```gherkin
@rule:race-semantics @phase3 @catalogue:P2 @fix:none @QG-15 @DV-11 @DL-59 @⚑LB-01
Scenario: `race([a, b])` with core `race` is reported
  Given the source below
  When the rule runs
  Then it reports `raceSemantics` at 4:22 covering "race([a, b])"
```
```ts
import { op, race } from '@better-effect/core';
const a = op()(async () => 1);
const b = op()(async () => 2);
export const first = race([a, b]);
```

```gherkin
@rule:race-semantics @phase3 @catalogue:P2 @fix:none @QG-15 @DV-11 @DL-59 @⚑LB-01
Scenario: an aliased import is followed
  Given the source below
  When the rule runs
  Then it reports `raceSemantics` at 4:20 covering "first([a, b])"
```
```ts
import { op, race as first } from '@better-effect/core';
const a = op()(async () => 1);
const b = op()(async () => 2);
export const win = first([a, b]);
```

```gherkin
@rule:race-semantics @phase3 @catalogue:P2 @fix:none @QG-15 @DV-11 @DL-59 @⚑LB-01
Scenario: a namespace member and a call with options and a record are reported
  Given the source below
  When the rule runs
  Then it reports `raceSemantics` at 3:20 covering "core.race([a])"
  And it reports `raceSemantics` at 4:20 covering "core.race({ x: a, y: a })"
```
```ts
import * as core from '@better-effect/core';
const a = core.op()(async () => 1);
export const one = core.race([a]);
export const two = core.race({ x: a, y: a });
```

```gherkin
@rule:race-semantics @phase3 @catalogue:P2 @fix:none @QG-15 @DV-11 @DL-59 @⚑LB-01
Scenario: every call is reported, also inside an op body
  Given the source below
  When the rule runs
  Then it reports `raceSemantics` at 5:23 covering "race([a, b])"
  And it reports `raceSemantics` at 6:23 covering "race([b, a])"
```
```ts
import { op, race } from '@better-effect/core';
const a = op()(async () => 1);
const b = op()(async () => 2);
export const main = op()(async ({ use }) => {
  const x = await use(race([a, b]));
  const y = await use(race([b, a]));
  return x + y;
});
```

```gherkin
@rule:race-semantics @phase3 @catalogue:P2 @fix:none @QG-15 @DV-11 @DL-59 @⚑LB-01
Scenario: valid: `any` is the first-success combinator and needs no confirmation
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { any, op } from '@better-effect/core';
const a = op()(async () => 1);
const b = op()(async () => 2);
export const win = any([a, b]);
```

```gherkin
@rule:race-semantics @phase3 @catalogue:P2 @fix:none @QG-15 @DV-11 @DL-59 @⚑LB-01
Scenario: valid: `Promise.race` and a `race` of another library
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { race } from 'some-async-lib';
export async function plain(): Promise<number> {
  const first = await Promise.race([Promise.resolve(1), Promise.resolve(2)]);
  return first + (await race([1, 2]));
}
```

```gherkin
@rule:race-semantics @phase3 @catalogue:P2 @fix:none @QG-15 @DV-11 @DL-59 @⚑LB-01
Scenario: exceptional: a local binding shadows the import
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { race } from '@better-effect/core';
export function shadowed(race: (xs: number[]) => number): number {
  return race([1, 2]);
}
export function local(): number {
  const race = (xs: number[]): number => xs.length;
  return race([1]);
}
export const keep = typeof race;
```

```gherkin
@rule:race-semantics @phase3 @catalogue:P2 @fix:none @QG-15 @DV-11 @DL-59 @⚑LB-01
Scenario: exceptional: a type-only import and a reference that is not a call
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import type { race as raceType } from '@better-effect/core';
import { race } from '@better-effect/core';
export type Shape = typeof raceType;
export const handle = race;
export { race as reexported };
```

```gherkin
@rule:race-semantics @phase3 @catalogue:P2 @fix:none @QG-15 @DV-11 @DL-59 @⚑LB-01
Scenario: same output in all hosts
  Given the source below
  When the rule runs in oxlint, ESLint 10 and rslint
  Then every host reports `raceSemantics` at 4:23 covering "race([left, right])" with the same message text
  And no host offers a fix or a suggestion
```
```ts
import { op, race } from '@better-effect/core';
const left = op()(async () => 'l');
const right = op()(async () => 'r');
export const winner = race([left, right]);
```

Unit tests are generated from this BDD description.
*/

import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import type { ExpectedReport, ExpectedSuggestion } from '../support/cases.ts';
import { raceSemanticsRule } from '../../src/rules/race-semantics.ts';

const lines = (...rows: string[]): string => rows.join('\n');
const suggest = (
  base: ExpectedReport,
  suggestions: readonly ExpectedSuggestion[],
): ExpectedReport => ({ ...base, suggestions });

const valid: ValidCase[] = [
  // @rule:race-semantics @phase3 @catalogue:P2 @fix:none @QG-15 @DV-11 @DL-59 @⚑LB-01
  {
    name: '[race-semantics] valid: `any` is the first-success combinator and needs no confirmation',
    code: lines(
      "import { any, op } from '@better-effect/core';",
      'const a = op()(async () => 1);',
      'const b = op()(async () => 2);',
      'export const win = any([a, b]);',
    ),
  },
  // @rule:race-semantics @phase3 @catalogue:P2 @fix:none @QG-15 @DV-11 @DL-59 @⚑LB-01
  {
    name: '[race-semantics] valid: `Promise.race` and a `race` of another library',
    code: lines(
      "import { race } from 'some-async-lib';",
      'export async function plain(): Promise<number> {',
      '  const first = await Promise.race([Promise.resolve(1), Promise.resolve(2)]);',
      '  return first + (await race([1, 2]));',
      '}',
    ),
  },
  // @rule:race-semantics @phase3 @catalogue:P2 @fix:none @QG-15 @DV-11 @DL-59 @⚑LB-01
  {
    name: '[race-semantics] exceptional: a local binding shadows the import',
    code: lines(
      "import { race } from '@better-effect/core';",
      'export function shadowed(race: (xs: number[]) => number): number {',
      '  return race([1, 2]);',
      '}',
      'export function local(): number {',
      '  const race = (xs: number[]): number => xs.length;',
      '  return race([1]);',
      '}',
      'export const keep = typeof race;',
    ),
  },
  // @rule:race-semantics @phase3 @catalogue:P2 @fix:none @QG-15 @DV-11 @DL-59 @⚑LB-01
  {
    name: '[race-semantics] exceptional: a type-only import and a reference that is not a call',
    code: lines(
      "import type { race as raceType } from '@better-effect/core';",
      "import { race } from '@better-effect/core';",
      'export type Shape = typeof raceType;',
      'export const handle = race;',
      'export { race as reexported };',
    ),
  },
];

const invalid: InvalidCase[] = [
  // @rule:race-semantics @phase3 @catalogue:P2 @fix:none @QG-15 @DV-11 @DL-59 @⚑LB-01
  {
    name: '[race-semantics] `race([a, b])` with core `race` is reported',
    code: lines(
      "import { op, race } from '@better-effect/core';",
      'const a = op()(async () => 1);',
      'const b = op()(async () => 2);',
      'export const first = race([a, b]);',
    ),
    errors: [suggest(reportAt('raceSemantics', 4, 22), [])],
    output: null,
  },
  // @rule:race-semantics @phase3 @catalogue:P2 @fix:none @QG-15 @DV-11 @DL-59 @⚑LB-01
  {
    name: '[race-semantics] an aliased import is followed',
    code: lines(
      "import { op, race as first } from '@better-effect/core';",
      'const a = op()(async () => 1);',
      'const b = op()(async () => 2);',
      'export const win = first([a, b]);',
    ),
    errors: [suggest(reportAt('raceSemantics', 4, 20), [])],
    output: null,
  },
  // @rule:race-semantics @phase3 @catalogue:P2 @fix:none @QG-15 @DV-11 @DL-59 @⚑LB-01
  {
    name: '[race-semantics] a namespace member and a call with options and a record are reported',
    code: lines(
      "import * as core from '@better-effect/core';",
      'const a = core.op()(async () => 1);',
      'export const one = core.race([a]);',
      'export const two = core.race({ x: a, y: a });',
    ),
    errors: [
      suggest(reportAt('raceSemantics', 3, 20), []),
      suggest(reportAt('raceSemantics', 4, 20), []),
    ],
    output: null,
  },
  // @rule:race-semantics @phase3 @catalogue:P2 @fix:none @QG-15 @DV-11 @DL-59 @⚑LB-01
  {
    name: '[race-semantics] every call is reported, also inside an op body',
    code: lines(
      "import { op, race } from '@better-effect/core';",
      'const a = op()(async () => 1);',
      'const b = op()(async () => 2);',
      'export const main = op()(async ({ use }) => {',
      '  const x = await use(race([a, b]));',
      '  const y = await use(race([b, a]));',
      '  return x + y;',
      '});',
    ),
    errors: [
      suggest(reportAt('raceSemantics', 5, 23), []),
      suggest(reportAt('raceSemantics', 6, 23), []),
    ],
    output: null,
  },
  // @rule:race-semantics @phase3 @catalogue:P2 @fix:none @QG-15 @DV-11 @DL-59 @⚑LB-01
  {
    name: '[race-semantics] same output in all hosts',
    code: lines(
      "import { op, race } from '@better-effect/core';",
      "const left = op()(async () => 'l');",
      "const right = op()(async () => 'r');",
      'export const winner = race([left, right]);',
    ),
    errors: [suggest(reportAt('raceSemantics', 4, 23), [])],
    output: null,
  },
];

runRuleCases(
  'race-semantics',
  raceSemanticsRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
