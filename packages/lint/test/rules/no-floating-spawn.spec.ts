/*
# Feature: yagni-effect/no-floating-spawn (packages/lint, src/rules/no-floating-spawn.ts)

Task T-920 (lint backlog batch B, plan row §3.2 #36; QG-10 G5; DL-28; Q-LT-03 open, ⚑ LB-12). Catalogue row #36 `no-floating-spawn`, severity error, needs syntax-subset, fix none, engine L1, preset letter R (recommended, strict, migrate-from-effect). Rule name in configs: `@better-effect/no-floating-spawn`. Unit tests are generated from this BDD description.

A scope owns its children: `s.spawn(op)` registers the child, and when the `scope(...)` body returns the scope aborts and awaits the children (default `onExit: 'abort'`, DL-28) or joins them (`'join'`). That ownership only holds while the handle `s` stays inside the body. A handle that is returned, stored, or used from a timer or promise callback that fires after the body has returned reaches a scope that is closed or closing: the spawned child then has no owner to wait for it (a spawn into a closed scope ends `aborted`, core D-38). Which uses count as "outliving the body" is Q-LT-03 (open); this feature follows the plan reading, as recorded in ⚑ LB-12.

Status of the API: `scope` and the `Scope` handle are core wave B (REPLAN-core T-643..T-645); `@better-effect/core` wave A does not export them yet. The rule is syntax only and recognises `scope` by its import from `@better-effect/core`, so it is dormant (reports nothing) until the export exists; spec fixtures are text only.

Message id and text (catalogue):
- `escapingScope`: "`s.spawn(...)` is used on a scope handle that outlives the scope body (stored, returned, used in a timer or callback), so the child has no owner to wait for it. Fix: Spawn only inside the `scope` callback and keep `s` local."

Rule contract:
- Severity `error`; no options; mode `syntax-subset` (no data flow beyond the checks below, so a handle passed to a helper is not followed). Identical in oxlint, ESLint 10 and rslint; no type information.
- Recognised call: `scope(body, options?)` where `scope` is imported from `@better-effect/core` (alias and namespace member followed). A `scope` of another library is not judged. The handle is the first parameter of `body`: an identifier `s`, or an object pattern whose `spawn` property is the handle member (`({ spawn })`, `({ spawn: start })`; a destructured `spawn` is judged the same way as `s.spawn`). A body without parameters is not judged.
- An escaping use of the handle identifier `s` (a reference that is the value itself, not `s.<member>`) is reported on that identifier when it is: the argument of a `return` statement of the body function (directly, or as a property value or element of an object or array literal that is the returned expression); the expression body of an arrow function body (`async (s) => s`); the right-hand side of an assignment whose target is a member expression, or an identifier declared outside the body function. Reported once per escaping reference.
- A later-running spawn is reported on the call `s.spawn(...)` (or `spawn(...)` for the destructured form), position of the callee start, when the call sits inside a function that is the callback argument of one of: `setTimeout`, `setInterval`, `setImmediate`, `queueMicrotask`, `.then`, `.catch`, `.finally`, `.addEventListener`. The list is closed; callbacks of `forEach`, `map`, `filter` and other synchronous iteration are NOT later (they run before the body returns).
- Not reported: `s.spawn(...)` directly in the body, inside loops, conditionals and `try` blocks of the body, and inside synchronous callbacks; `s` passed as a call argument (`startAll(s)`: the helper may use it synchronously, the rule cannot see); `s` copied to a local binding declared inside the body; member reads (`s.size`, `s.signal`); a `return` inside a nested function (judged only for the body function itself); a `scope` of another library.
- Q-LT-03 default (⚑ LB-12): if the decision changes the meaning, only the list of escaping shapes changes, not the message id.

How to read this file: each scenario is a gherkin block followed by fenced `ts` blocks (source). Positions are 1-based line:column of the reported node, verified by script. No fix, so no output blocks.

Background:
```gherkin
Background:
  Given the rule `yagni-effect/no-floating-spawn` is enabled at severity error
  And the file under lint is `src/sample.ts`
  And the host is any of oxlint, ESLint 10 or rslint
  And no type information is used
  And `scope` and `op` are imported from `@better-effect/core`
```

```gherkin
@rule:no-floating-spawn @phase3 @catalogue:36 @fix:none @QG-10 @DL-28 @Q-LT-03 @⚑LB-12
Scenario: valid: `s.spawn` directly in the body, in a loop, and in a synchronous callback
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { op, scope } from '@better-effect/core';
const task = op()(async () => 1);
const jobs = [task, task];
export const main = op()(async ({ use }) => {
  return use(
    scope(async (s) => {
      s.spawn(task);
      for (const job of jobs) {
        s.spawn(job);
      }
      jobs.forEach((job) => s.spawn(job));
      const t = s.spawn(task);
      return (await t.done).kind;
    }, { onExit: 'abort' }),
  );
});
```

```gherkin
@rule:no-floating-spawn @phase3 @catalogue:36 @fix:none @QG-10 @DL-28 @Q-LT-03 @⚑LB-12
Scenario: `return s` hands the handle to the caller
  Given the source below
  When the rule runs
  Then it reports `escapingScope` at 5:10 covering "s;"
```
```ts
import { op, scope } from '@better-effect/core';
const task = op()(async () => 1);
export const leak = scope(async (s) => {
  s.spawn(task);
  return s;
}, { onExit: 'abort' });
```

```gherkin
@rule:no-floating-spawn @phase3 @catalogue:36 @fix:none @QG-10 @DL-28 @Q-LT-03 @⚑LB-12
Scenario: an arrow body that is the handle itself and a handle inside a returned literal
  Given the source below
  When the rule runs
  Then it reports `escapingScope` at 2:37 covering "s,"
  And it reports `escapingScope` at 3:48 covering "s }"
  And it reports `escapingScope` at 4:38 covering "s]"
```
```ts
import { scope } from '@better-effect/core';
export const a = scope(async (s) => s, { onExit: 'abort' });
export const b = scope(async (s) => ({ handle: s }), { onExit: 'abort' });
export const c = scope(async (s) => [s], { onExit: 'abort' });
```

```gherkin
@rule:no-floating-spawn @phase3 @catalogue:36 @fix:none @QG-10 @DL-28 @Q-LT-03 @⚑LB-12
Scenario: storing the handle in an outer variable or on an object member
  Given the source below
  When the rule runs
  Then it reports `escapingScope` at 6:11 covering "s;"
  And it reports `escapingScope` at 7:18 covering "s;"
```
```ts
import { op, scope } from '@better-effect/core';
const task = op()(async () => 1);
let outer: unknown;
const holder: { scope?: unknown } = {};
export const main = scope(async (s) => {
  outer = s;
  holder.scope = s;
  s.spawn(task);
  return outer === holder.scope;
}, { onExit: 'abort' });
```

```gherkin
@rule:no-floating-spawn @phase3 @catalogue:36 @fix:none @QG-10 @DL-28 @Q-LT-03 @⚑LB-12
Scenario: `s.spawn` inside a timer callback and a promise callback is reported on the spawn call
  Given the source below
  When the rule runs
  Then it reports `escapingScope` at 6:20 covering "s.spawn(task)"
  And it reports `escapingScope` at 7:21 covering "s.spawn(task)"
```
```ts
import { op, scope } from '@better-effect/core';
const task = op()(async () => 1);
declare const p: Promise<void>;
export const main = scope(async (s) => {
  s.spawn(task);
  setTimeout(() => s.spawn(task), 10);
  void p.then(() => s.spawn(task));
}, { onExit: 'abort' });
```

```gherkin
@rule:no-floating-spawn @phase3 @catalogue:36 @fix:none @QG-10 @DL-28 @Q-LT-03 @⚑LB-12
Scenario: every callback kind of the closed list counts
  Given the source below
  When the rule runs
  Then it reports `escapingScope` at 6:23 covering "s.spawn(task)"
  And it reports `escapingScope` at 7:24 covering "s.spawn(task)"
  And it reports `escapingScope` at 8:26 covering "s.spawn(task)"
  And it reports `escapingScope` at 9:24 covering "s.spawn(task)"
  And it reports `escapingScope` at 10:26 covering "s.spawn(task)"
  And it reports `escapingScope` at 11:44 covering "s.spawn(task)"
```
```ts
import { op, scope } from '@better-effect/core';
const task = op()(async () => 1);
declare const p: Promise<void>;
declare const target: EventTarget;
export const main = scope(async (s) => {
  setInterval(() => { s.spawn(task); }, 10);
  setImmediate(() => { s.spawn(task); });
  queueMicrotask(() => { s.spawn(task); });
  void p.catch(() => { s.spawn(task); });
  void p.finally(() => { s.spawn(task); });
  target.addEventListener('abort', () => { s.spawn(task); });
}, { onExit: 'abort' });
```

```gherkin
@rule:no-floating-spawn @phase3 @catalogue:36 @fix:none @QG-10 @DL-28 @Q-LT-03 @⚑LB-12
Scenario: exceptional: a destructured `spawn` is judged the same way
  Given the source below
  When the rule runs
  Then it reports `escapingScope` at 5:20 covering "spawn(task)"
  And the direct `spawn(task)` on line 4 is not reported
```
```ts
import { op, scope } from '@better-effect/core';
const task = op()(async () => 1);
export const main = scope(async ({ spawn }) => {
  spawn(task);
  setTimeout(() => spawn(task), 10);
}, { onExit: 'abort' });
```

```gherkin
@rule:no-floating-spawn @phase3 @catalogue:36 @fix:none @QG-10 @DL-28 @Q-LT-03 @⚑LB-12
Scenario: valid: a helper call that receives the handle, a local alias, and member reads
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { op, scope } from '@better-effect/core';
import type { Scope } from '@better-effect/core';
const task = op()(async () => 1);
declare function startAll(s: Scope<never, {}>): void;
export const main = scope(async (s) => {
  startAll(s);
  const alias = s;
  alias.spawn(task);
  s.signal.addEventListener('abort', () => console.log(s.size));
  return s.size;
}, { onExit: 'abort' });
```

```gherkin
@rule:no-floating-spawn @phase3 @catalogue:36 @fix:none @QG-10 @DL-28 @Q-LT-03 @⚑LB-12
Scenario: valid: a `scope` of another library and a body with no parameter
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { op, scope } from '@better-effect/core';
import { scope as otherScope } from 'some-lib';
const task = op()(async () => 1);
export const a = otherScope(async (s) => {
  setTimeout(() => s.spawn(task), 10);
  return s;
});
export const b = scope(async () => {
  setTimeout(() => task, 10);
  return 1;
}, { onExit: 'abort' });
```

```gherkin
@rule:no-floating-spawn @phase3 @catalogue:36 @fix:none @QG-10 @DL-28 @Q-LT-03 @⚑LB-12
Scenario: exceptional: a return inside a nested function is not the body's return
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { scope } from '@better-effect/core';
export const main = scope(async (s) => {
  const pick = (other: unknown) => {
    return other;
  };
  return pick(s.size);
}, { onExit: 'abort' });
```

```gherkin
@rule:no-floating-spawn @phase3 @catalogue:36 @fix:none @QG-10 @DL-28 @Q-LT-03 @⚑LB-12
Scenario: same output in all hosts
  Given the source below
  When the rule runs in oxlint, ESLint 10 and rslint
  Then every host reports `escapingScope` at 5:20 covering "s.spawn(job)" with the same message text
  And no host offers a fix or a suggestion
```
```ts
import { op, scope } from '@better-effect/core';
const job = op()(async () => 2);
export const main = scope(async (s) => {
  s.spawn(job);
  setTimeout(() => s.spawn(job), 5);
}, { onExit: 'join' });
```

Unit tests are generated from this BDD description.
*/

import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import type { ExpectedReport, ExpectedSuggestion } from '../support/cases.ts';
import { noFloatingSpawnRule } from '../../src/rules/no-floating-spawn.ts';

const lines = (...rows: string[]): string => rows.join('\n');
const suggest = (
  base: ExpectedReport,
  suggestions: readonly ExpectedSuggestion[],
): ExpectedReport => ({ ...base, suggestions });

const valid: ValidCase[] = [
  // @rule:no-floating-spawn @phase3 @catalogue:36 @fix:none @QG-10 @DL-28 @Q-LT-03 @⚑LB-12
  {
    name: '[no-floating-spawn] valid: `s.spawn` directly in the body, in a loop, and in a synchronous callback',
    code: lines(
      "import { op, scope } from '@better-effect/core';",
      'const task = op()(async () => 1);',
      'const jobs = [task, task];',
      'export const main = op()(async ({ use }) => {',
      '  return use(',
      '    scope(async (s) => {',
      '      s.spawn(task);',
      '      for (const job of jobs) {',
      '        s.spawn(job);',
      '      }',
      '      jobs.forEach((job) => s.spawn(job));',
      '      const t = s.spawn(task);',
      '      return (await t.done).kind;',
      "    }, { onExit: 'abort' }),",
      '  );',
      '});',
    ),
  },
  // @rule:no-floating-spawn @phase3 @catalogue:36 @fix:none @QG-10 @DL-28 @Q-LT-03 @⚑LB-12
  {
    name: '[no-floating-spawn] valid: a helper call that receives the handle, a local alias, and member reads',
    code: lines(
      "import { op, scope } from '@better-effect/core';",
      "import type { Scope } from '@better-effect/core';",
      'const task = op()(async () => 1);',
      'declare function startAll(s: Scope<never, {}>): void;',
      'export const main = scope(async (s) => {',
      '  startAll(s);',
      '  const alias = s;',
      '  alias.spawn(task);',
      "  s.signal.addEventListener('abort', () => console.log(s.size));",
      '  return s.size;',
      "}, { onExit: 'abort' });",
    ),
  },
  // @rule:no-floating-spawn @phase3 @catalogue:36 @fix:none @QG-10 @DL-28 @Q-LT-03 @⚑LB-12
  {
    name: '[no-floating-spawn] valid: a `scope` of another library and a body with no parameter',
    code: lines(
      "import { op, scope } from '@better-effect/core';",
      "import { scope as otherScope } from 'some-lib';",
      'const task = op()(async () => 1);',
      'export const a = otherScope(async (s) => {',
      '  setTimeout(() => s.spawn(task), 10);',
      '  return s;',
      '});',
      'export const b = scope(async () => {',
      '  setTimeout(() => task, 10);',
      '  return 1;',
      "}, { onExit: 'abort' });",
    ),
  },
  // @rule:no-floating-spawn @phase3 @catalogue:36 @fix:none @QG-10 @DL-28 @Q-LT-03 @⚑LB-12
  {
    name: "[no-floating-spawn] exceptional: a return inside a nested function is not the body's return",
    code: lines(
      "import { scope } from '@better-effect/core';",
      'export const main = scope(async (s) => {',
      '  const pick = (other: unknown) => {',
      '    return other;',
      '  };',
      '  return pick(s.size);',
      "}, { onExit: 'abort' });",
    ),
  },
];

const invalid: InvalidCase[] = [
  // @rule:no-floating-spawn @phase3 @catalogue:36 @fix:none @QG-10 @DL-28 @Q-LT-03 @⚑LB-12
  {
    name: '[no-floating-spawn] `return s` hands the handle to the caller',
    code: lines(
      "import { op, scope } from '@better-effect/core';",
      'const task = op()(async () => 1);',
      'export const leak = scope(async (s) => {',
      '  s.spawn(task);',
      '  return s;',
      "}, { onExit: 'abort' });",
    ),
    errors: [suggest(reportAt('escapingScope', 5, 10), [])],
    output: null,
  },
  // @rule:no-floating-spawn @phase3 @catalogue:36 @fix:none @QG-10 @DL-28 @Q-LT-03 @⚑LB-12
  {
    name: '[no-floating-spawn] an arrow body that is the handle itself and a handle inside a returned literal',
    code: lines(
      "import { scope } from '@better-effect/core';",
      "export const a = scope(async (s) => s, { onExit: 'abort' });",
      "export const b = scope(async (s) => ({ handle: s }), { onExit: 'abort' });",
      "export const c = scope(async (s) => [s], { onExit: 'abort' });",
    ),
    errors: [
      suggest(reportAt('escapingScope', 2, 37), []),
      suggest(reportAt('escapingScope', 3, 48), []),
      suggest(reportAt('escapingScope', 4, 38), []),
    ],
    output: null,
  },
  // @rule:no-floating-spawn @phase3 @catalogue:36 @fix:none @QG-10 @DL-28 @Q-LT-03 @⚑LB-12
  {
    name: '[no-floating-spawn] storing the handle in an outer variable or on an object member',
    code: lines(
      "import { op, scope } from '@better-effect/core';",
      'const task = op()(async () => 1);',
      'let outer: unknown;',
      'const holder: { scope?: unknown } = {};',
      'export const main = scope(async (s) => {',
      '  outer = s;',
      '  holder.scope = s;',
      '  s.spawn(task);',
      '  return outer === holder.scope;',
      "}, { onExit: 'abort' });",
    ),
    errors: [
      suggest(reportAt('escapingScope', 6, 11), []),
      suggest(reportAt('escapingScope', 7, 18), []),
    ],
    output: null,
  },
  // @rule:no-floating-spawn @phase3 @catalogue:36 @fix:none @QG-10 @DL-28 @Q-LT-03 @⚑LB-12
  {
    name: '[no-floating-spawn] `s.spawn` inside a timer callback and a promise callback is reported on the spawn call',
    code: lines(
      "import { op, scope } from '@better-effect/core';",
      'const task = op()(async () => 1);',
      'declare const p: Promise<void>;',
      'export const main = scope(async (s) => {',
      '  s.spawn(task);',
      '  setTimeout(() => s.spawn(task), 10);',
      '  void p.then(() => s.spawn(task));',
      "}, { onExit: 'abort' });",
    ),
    errors: [
      suggest(reportAt('escapingScope', 6, 20), []),
      suggest(reportAt('escapingScope', 7, 21), []),
    ],
    output: null,
  },
  // @rule:no-floating-spawn @phase3 @catalogue:36 @fix:none @QG-10 @DL-28 @Q-LT-03 @⚑LB-12
  {
    name: '[no-floating-spawn] every callback kind of the closed list counts',
    code: lines(
      "import { op, scope } from '@better-effect/core';",
      'const task = op()(async () => 1);',
      'declare const p: Promise<void>;',
      'declare const target: EventTarget;',
      'export const main = scope(async (s) => {',
      '  setInterval(() => { s.spawn(task); }, 10);',
      '  setImmediate(() => { s.spawn(task); });',
      '  queueMicrotask(() => { s.spawn(task); });',
      '  void p.catch(() => { s.spawn(task); });',
      '  void p.finally(() => { s.spawn(task); });',
      "  target.addEventListener('abort', () => { s.spawn(task); });",
      "}, { onExit: 'abort' });",
    ),
    errors: [
      suggest(reportAt('escapingScope', 6, 23), []),
      suggest(reportAt('escapingScope', 7, 24), []),
      suggest(reportAt('escapingScope', 8, 26), []),
      suggest(reportAt('escapingScope', 9, 24), []),
      suggest(reportAt('escapingScope', 10, 26), []),
      suggest(reportAt('escapingScope', 11, 44), []),
    ],
    output: null,
  },
  // @rule:no-floating-spawn @phase3 @catalogue:36 @fix:none @QG-10 @DL-28 @Q-LT-03 @⚑LB-12
  {
    name: '[no-floating-spawn] exceptional: a destructured `spawn` is judged the same way',
    code: lines(
      "import { op, scope } from '@better-effect/core';",
      'const task = op()(async () => 1);',
      'export const main = scope(async ({ spawn }) => {',
      '  spawn(task);',
      '  setTimeout(() => spawn(task), 10);',
      "}, { onExit: 'abort' });",
    ),
    errors: [suggest(reportAt('escapingScope', 5, 20), [])],
    output: null,
  },
  // @rule:no-floating-spawn @phase3 @catalogue:36 @fix:none @QG-10 @DL-28 @Q-LT-03 @⚑LB-12
  {
    name: '[no-floating-spawn] same output in all hosts',
    code: lines(
      "import { op, scope } from '@better-effect/core';",
      'const job = op()(async () => 2);',
      'export const main = scope(async (s) => {',
      '  s.spawn(job);',
      '  setTimeout(() => s.spawn(job), 5);',
      "}, { onExit: 'join' });",
    ),
    errors: [suggest(reportAt('escapingScope', 5, 20), [])],
    output: null,
  },
];

runRuleCases(
  'no-floating-spawn',
  noFloatingSpawnRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
