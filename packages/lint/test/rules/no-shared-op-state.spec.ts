/*
# Feature: no-shared-op-state (packages/lint, src/rules/no-shared-op-state.ts)

Task T-940 (lint backlog batch C, REPLAN-lint-backlog-2026-11-30). Catalogue row #41 `no-shared-op-state` (QG-10 G7, DV-28), severity warn, needs syntax-subset, fix none, engine L1, preset R. Rule name in configs: `@better-effect/no-shared-op-state`. Unit tests are generated from this BDD description.

An op can run again: a retry runs the body from the top, a memo re-runs it after expiry, two runs can overlap. State that lives outside the body (a module variable, a captured `let`, a shared `Map`) survives those runs, so a second run sees the half-finished state of the first (DV-28: the `Ref` of Effect becomes a plain variable, and state that must live across runs belongs in a handle made in a `wire` factory). The rule finds writes to such state from inside an op body.

Rule contract:
- Message `sharedOpState` (report): "An op writes to state that outlives one run, so a retry or a memo re-run sees half-finished data. Fix: keep the state inside the op body, or put it in a handle created in a `wire` factory."
- Options: `mutatingMethods: string[]` (default `DEFAULT_MUTATING_METHODS = ['set', 'add', 'delete', 'clear', 'push', 'pop', 'shift', 'unshift', 'splice']`; a given list replaces the default). Schema: an object with the optional property `mutatingMethods`, an array of non-empty strings, no other properties.
- Scope: the body function of `op(...)(body)` with `op` imported from `@better-effect/core` (alias aware), including every function nested in it. A variable is outer when it is declared outside the body function (module level or an enclosing function, including parameters of an enclosing function); everything declared inside the body, nested functions included, and the body's own parameters are local. Name resolution follows scopes, so a local that shadows an outer name is local.
- Reported writes, each on the whole expression that writes:
  - assignment (`=`, `+=`, `||=` and the other operators) or update (`++`, `--`) whose target is an outer identifier, or a destructuring target that contains one;
  - assignment or update whose target is a member of an outer binding: `state.count = 1`, `cache[key] = value`, `state.items.length++` (the root object of the member chain is outer);
  - a call `name.method(...)` where `method` is in `mutatingMethods` and `name` is an outer binding initialised with `new Map(...)`, `new Set(...)`, `new WeakMap(...)`, `new WeakSet(...)`, an array literal or an object literal (syntax-subset: a binding whose initialiser is not one of these is not judged, and a method call on a member chain `a.b.set(...)` is not judged).
- Not reported: reads of outer constants, locals of the body, writes through the body's own parameters (`deps.store.set(...)`, `ctx.deps.count = 1`), a body-local variable that shadows an outer name, writes outside any op body.
- Test files: a file that `isTestFile` accepts (`*.test.*`, `*.spec.*`, or under a `test/` or `__tests__/` directory) is not judged at all. A fake built for one test (a recording `push`, a call counter) is meant to keep state, runs once, and is never retried or memoised; the migration of such fakes (`Effect.sync(() => { calls.push(x) })` to `op()(async ...)`) would otherwise be flagged by the check right after `upgrade` (T-1318). A file whose name only contains the letters (`latest.ts`, `src/testing/x.ts`) is judged as before.
- Same diagnostics and positions in oxlint, ESLint 10 and rslint; no type information; no fix.

How to read this file: each scenario is a gherkin block followed by fenced `ts` blocks (source). Positions are 1-based line:column of the reported node; `covering "text"` names the text the node starts with.

Background:
```gherkin
Background:
  Given the rule `@better-effect/no-shared-op-state` is enabled at severity warn
  And the file under lint is `src/sample.ts`
  And the option `mutatingMethods` has its default unless a scenario sets it
  And the host is any of oxlint, ESLint 10 or rslint
```

```gherkin
@rule:no-shared-op-state @phase3 @catalogue:41 @fix:none @QG-10 @DV-28
Scenario: an update of a module-level counter in an op body is reported
  Given the source below
  When the rule runs
  Then it reports `sharedOpState` at 4:3 covering "hits++"
```
```ts
import { op } from '@better-effect/core';
let hits = 0;
export const count = op()(async () => {
  hits++;
  return hits;
});
```

```gherkin
@rule:no-shared-op-state @phase3 @catalogue:41 @fix:none @QG-10 @DV-28
Scenario: assignments to a module-level variable are reported, compound operators included
  Given the source below
  When the rule runs
  Then it reports `sharedOpState` at 4:3 covering "total += 2"
  And it reports `sharedOpState` at 5:3 covering "total = 0"
```
```ts
import { op } from '@better-effect/core';
let total = 0;
export const add = op()(async () => {
  total += 2;
  total = 0;
});
```

```gherkin
@rule:no-shared-op-state @phase3 @catalogue:41 @fix:none @QG-10 @DV-28
Scenario: a mutating method on a module-level `Map` is reported
  Given the source below
  When the rule runs
  Then it reports `sharedOpState` at 5:3 covering "cache.set(key, 1)"
  And it reports `sharedOpState` at 6:3 covering "seen.add(key)"
```
```ts
import { op } from '@better-effect/core';
const cache = new Map<string, number>();
const seen = new Set<string>();
export const remember = op()(async () => {
  cache.set(key, 1);
  seen.add(key);
});
declare const key: string;
```

```gherkin
@rule:no-shared-op-state @phase3 @catalogue:41 @fix:none @QG-10 @DV-28
Scenario: a push on a module-level array literal is reported
  Given the source below
  When the rule runs
  Then it reports `sharedOpState` at 4:3 covering "log.push(1)"
```
```ts
import { op } from '@better-effect/core';
const log: number[] = [];
export const record = op()(async () => {
  log.push(1);
});
```

```gherkin
@rule:no-shared-op-state @phase3 @catalogue:41 @fix:none @QG-10 @DV-28
Scenario: member writes on an outer object are reported
  Given the source below
  When the rule runs
  Then it reports `sharedOpState` at 5:3 covering "state.count = 1"
  And it reports `sharedOpState` at 6:3 covering "table[key] = 2"
  And it reports `sharedOpState` at 7:3 covering "state.items.length++"
```
```ts
import { op } from '@better-effect/core';
const state = { count: 0, items: [1] };
const table: Record<string, number> = {};
export const write = op()(async () => {
  state.count = 1;
  table[key] = 2;
  state.items.length++;
});
declare const key: string;
```

```gherkin
@rule:no-shared-op-state @phase3 @catalogue:41 @fix:none @QG-10 @DV-28
Scenario: a `let` of the enclosing function captured and assigned by the op body is reported
  Given the source below
  When the rule runs
  Then it reports `sharedOpState` at 5:5 covering "last = value"
```
```ts
import { op } from '@better-effect/core';
export function makeOp(value: number) {
  let last = 0;
  return op()(async () => {
    last = value;
    return last;
  });
}
```

```gherkin
@rule:no-shared-op-state @phase3 @catalogue:41 @fix:none @QG-10 @DV-28
Scenario: a write inside a callback nested in the op body is reported
  Given the source below
  When the rule runs
  Then it reports `sharedOpState` at 4:30 covering "sum += n"
```
```ts
import { op } from '@better-effect/core';
let sum = 0;
export const total = op()(async () => {
  [1, 2, 3].forEach((n) => { sum += n; });
  return 0;
});
```

```gherkin
@rule:no-shared-op-state @phase3 @catalogue:41 @fix:none @QG-10 @DV-28
Scenario: valid, locals of the body, writes through the parameters and reads of outer constants are accepted
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { op } from '@better-effect/core';
const LIMIT = 10;
const names = new Map<string, number>();
export const work = op()(async ({ deps }) => {
  let local = 0;
  const seen = new Set<number>();
  local += LIMIT;
  seen.add(local);
  deps.store.set('k', local);
  deps.counter.value++;
  return names.get('a') ?? local;
});
```

```gherkin
@rule:no-shared-op-state @phase3 @catalogue:41 @fix:none @QG-10 @DV-28
Scenario: exceptional, a body-local variable that shadows an outer name is not reported
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { op } from '@better-effect/core';
let hits = 0;
const cache = new Map<string, number>();
export const shadow = op()(async () => {
  let hits = 0;
  hits++;
  const cache = new Map<string, number>();
  cache.set('a', hits);
  return hits;
});
export const keep = hits + cache.size;
```

```gherkin
@rule:no-shared-op-state @phase3 @catalogue:41 @fix:none @QG-10 @DV-28
Scenario: valid, writes outside any op body and in functions that are not op bodies are accepted
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
let counter = 0;
const registry = new Map<string, number>();
export function bump(): number {
  counter++;
  registry.set('a', counter);
  return counter;
}
```

```gherkin
@rule:no-shared-op-state @phase3 @catalogue:41 @fix:none @QG-10 @DV-28
Scenario: valid, a mutating-looking method on a binding whose initialiser is not a collection is not judged
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { op } from '@better-effect/core';
import { store } from './store';
const local = store.open();
export const noJudgement = op()(async () => {
  local.set('a', 1);
  store.set('b', 2);
});
```

```gherkin
@rule:no-shared-op-state @phase3 @catalogue:41 @fix:none @QG-10 @DV-28
Scenario: option `mutatingMethods` replaces the default list
  Given the option `mutatingMethods: ['record']` and the source below
  When the rule runs
  Then it reports `sharedOpState` at 5:3 covering "audit.record('x')"
  And it does not report `seen.add('x')`, because `add` is no longer in the list
```
```ts
import { op } from '@better-effect/core';
const seen = new Set<string>();
const audit = new Set<string>();
export const trail = op()(async () => {
  audit.record('x');
  seen.add('x');
});
```

```gherkin
@rule:no-shared-op-state @phase3 @catalogue:41 @fix:none @QG-10 @DV-28
Scenario: invalid option values are rejected by the schema
  Given the option objects `{ mutatingMethods: 'set' }`, `{ mutatingMethods: [''] }` and `{ other: true }`
  Then each is rejected, and `{ mutatingMethods: ['set'] }` and no option are accepted
```

```gherkin
@rule:no-shared-op-state @phase3 @catalogue:41 @fix:none @QG-10 @DV-28 @T-1318
Scenario: test fakes that record into captured state are not reported
  Given the file under lint is `test/fixtures.ts`, `src/router.test.ts` or `src/__tests__/fake.ts`
  And the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { op } from '@better-effect/core';
const calls: string[] = [];
let count = 0;
export const send = (id: string) =>
  op()(async () => {
    calls.push(id);
    count++;
  });
```

```gherkin
@rule:no-shared-op-state @phase3 @catalogue:41 @fix:none @QG-10 @DV-28 @T-1318
Scenario: a path that only resembles a test path is still judged (exceptional)
  Given the file under lint is `src/latest.ts` or `src/testing/fake.ts`
  And the source of the previous scenario
  When the rule runs
  Then it reports `sharedOpState` at 6:5 covering "calls.push(id)" and at 7:5 covering "count++"
```

```gherkin
@rule:no-shared-op-state @phase3 @catalogue:41 @fix:none @QG-10 @DV-28
Scenario: same output in all hosts
  Given the source below
  When the rule runs in oxlint, ESLint 10 and rslint
  Then every host reports `sharedOpState` at 4:3 covering "calls--" with the same message text
```
```ts
import { op } from '@better-effect/core';
let calls = 5;
export const spend = op()(async () => {
  calls--;
  return calls;
});
```

Unit tests are generated from this BDD description.
*/

import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { noSharedOpStateRule } from '../../src/rules/no-shared-op-state.ts';

const lines = (...rows: string[]): string => rows.join('\n');

const valid: ValidCase[] = [
  // @rule:no-shared-op-state @phase3 @catalogue:41 @fix:none @QG-10 @DV-28
  {
    name: '[no-shared-op-state] valid, locals of the body, writes through the parameters and reads of outer constants are accepted',
    code: lines(
      "import { op } from '@better-effect/core';",
      'const LIMIT = 10;',
      'const names = new Map<string, number>();',
      'export const work = op()(async ({ deps }) => {',
      '  let local = 0;',
      '  const seen = new Set<number>();',
      '  local += LIMIT;',
      '  seen.add(local);',
      "  deps.store.set('k', local);",
      '  deps.counter.value++;',
      "  return names.get('a') ?? local;",
      '});',
    ),
  },
  // @rule:no-shared-op-state @phase3 @catalogue:41 @fix:none @QG-10 @DV-28
  {
    name: '[no-shared-op-state] exceptional, a body-local variable that shadows an outer name is not reported',
    code: lines(
      "import { op } from '@better-effect/core';",
      'let hits = 0;',
      'const cache = new Map<string, number>();',
      'export const shadow = op()(async () => {',
      '  let hits = 0;',
      '  hits++;',
      '  const cache = new Map<string, number>();',
      "  cache.set('a', hits);",
      '  return hits;',
      '});',
      'export const keep = hits + cache.size;',
    ),
  },
  // @rule:no-shared-op-state @phase3 @catalogue:41 @fix:none @QG-10 @DV-28
  {
    name: '[no-shared-op-state] valid, writes outside any op body and in functions that are not op bodies are accepted',
    code: lines(
      'let counter = 0;',
      'const registry = new Map<string, number>();',
      'export function bump(): number {',
      '  counter++;',
      "  registry.set('a', counter);",
      '  return counter;',
      '}',
    ),
  },
  // @rule:no-shared-op-state @phase3 @catalogue:41 @fix:none @QG-10 @DV-28
  {
    name: '[no-shared-op-state] valid, a mutating-looking method on a binding whose initialiser is not a collection is not judged',
    code: lines(
      "import { op } from '@better-effect/core';",
      "import { store } from './store';",
      'const local = store.open();',
      'export const noJudgement = op()(async () => {',
      "  local.set('a', 1);",
      "  store.set('b', 2);",
      '});',
    ),
  },
  // @rule:no-shared-op-state @phase3 @catalogue:41 @fix:none @QG-10 @DV-28 @T-1318
  {
    name: '[no-shared-op-state] valid, a test fake in test/fixtures.ts may record into captured state',
    code: lines(
      "import { op } from '@better-effect/core';",
      'const calls: string[] = [];',
      'let count = 0;',
      'export const send = (id: string) =>',
      '  op()(async () => {',
      '    calls.push(id);',
      '    count++;',
      '  });',
    ),
    filename: 'test/fixtures.ts',
  },
  // @rule:no-shared-op-state @phase3 @catalogue:41 @fix:none @QG-10 @DV-28 @T-1318
  {
    name: '[no-shared-op-state] valid, a test fake in src/router.test.ts may record into captured state',
    code: lines(
      "import { op } from '@better-effect/core';",
      'const calls: string[] = [];',
      'let count = 0;',
      'export const send = (id: string) =>',
      '  op()(async () => {',
      '    calls.push(id);',
      '    count++;',
      '  });',
    ),
    filename: 'src/router.test.ts',
  },
  // @rule:no-shared-op-state @phase3 @catalogue:41 @fix:none @QG-10 @DV-28 @T-1318
  {
    name: '[no-shared-op-state] valid, a test fake in src/__tests__/fake.ts may record into captured state',
    code: lines(
      "import { op } from '@better-effect/core';",
      'const calls: string[] = [];',
      'let count = 0;',
      'export const send = (id: string) =>',
      '  op()(async () => {',
      '    calls.push(id);',
      '    count++;',
      '  });',
    ),
    filename: 'src/__tests__/fake.ts',
  },
];

const invalid: InvalidCase[] = [
  // @rule:no-shared-op-state @phase3 @catalogue:41 @fix:none @QG-10 @DV-28 @T-1318
  {
    name: '[no-shared-op-state] exceptional, src/latest.ts only resembles a test path and is still judged',
    code: lines(
      "import { op } from '@better-effect/core';",
      'const calls: string[] = [];',
      'let count = 0;',
      'export const send = (id: string) =>',
      '  op()(async () => {',
      '    calls.push(id);',
      '    count++;',
      '  });',
    ),
    filename: 'src/latest.ts',
    errors: [reportAt('sharedOpState', 6, 5), reportAt('sharedOpState', 7, 5)],
    output: null,
  },
  // @rule:no-shared-op-state @phase3 @catalogue:41 @fix:none @QG-10 @DV-28 @T-1318
  {
    name: '[no-shared-op-state] exceptional, src/testing/fake.ts only resembles a test path and is still judged',
    code: lines(
      "import { op } from '@better-effect/core';",
      'const calls: string[] = [];',
      'let count = 0;',
      'export const send = (id: string) =>',
      '  op()(async () => {',
      '    calls.push(id);',
      '    count++;',
      '  });',
    ),
    filename: 'src/testing/fake.ts',
    errors: [reportAt('sharedOpState', 6, 5), reportAt('sharedOpState', 7, 5)],
    output: null,
  },
  // @rule:no-shared-op-state @phase3 @catalogue:41 @fix:none @QG-10 @DV-28
  {
    name: '[no-shared-op-state] an update of a module-level counter in an op body is reported',
    code: lines(
      "import { op } from '@better-effect/core';",
      'let hits = 0;',
      'export const count = op()(async () => {',
      '  hits++;',
      '  return hits;',
      '});',
    ),
    errors: [reportAt('sharedOpState', 4, 3)],
    output: null,
  },
  // @rule:no-shared-op-state @phase3 @catalogue:41 @fix:none @QG-10 @DV-28
  {
    name: '[no-shared-op-state] assignments to a module-level variable are reported, compound operators included',
    code: lines(
      "import { op } from '@better-effect/core';",
      'let total = 0;',
      'export const add = op()(async () => {',
      '  total += 2;',
      '  total = 0;',
      '});',
    ),
    errors: [reportAt('sharedOpState', 4, 3), reportAt('sharedOpState', 5, 3)],
    output: null,
  },
  // @rule:no-shared-op-state @phase3 @catalogue:41 @fix:none @QG-10 @DV-28
  {
    name: '[no-shared-op-state] a mutating method on a module-level Map is reported',
    code: lines(
      "import { op } from '@better-effect/core';",
      'const cache = new Map<string, number>();',
      'const seen = new Set<string>();',
      'export const remember = op()(async () => {',
      '  cache.set(key, 1);',
      '  seen.add(key);',
      '});',
      'declare const key: string;',
    ),
    errors: [reportAt('sharedOpState', 5, 3), reportAt('sharedOpState', 6, 3)],
    output: null,
  },
  // @rule:no-shared-op-state @phase3 @catalogue:41 @fix:none @QG-10 @DV-28
  {
    name: '[no-shared-op-state] a push on a module-level array literal is reported',
    code: lines(
      "import { op } from '@better-effect/core';",
      'const log: number[] = [];',
      'export const record = op()(async () => {',
      '  log.push(1);',
      '});',
    ),
    errors: [reportAt('sharedOpState', 4, 3)],
    output: null,
  },
  // @rule:no-shared-op-state @phase3 @catalogue:41 @fix:none @QG-10 @DV-28
  {
    name: '[no-shared-op-state] member writes on an outer object are reported',
    code: lines(
      "import { op } from '@better-effect/core';",
      'const state = { count: 0, items: [1] };',
      'const table: Record<string, number> = {};',
      'export const write = op()(async () => {',
      '  state.count = 1;',
      '  table[key] = 2;',
      '  state.items.length++;',
      '});',
      'declare const key: string;',
    ),
    errors: [
      reportAt('sharedOpState', 5, 3),
      reportAt('sharedOpState', 6, 3),
      reportAt('sharedOpState', 7, 3),
    ],
    output: null,
  },
  // @rule:no-shared-op-state @phase3 @catalogue:41 @fix:none @QG-10 @DV-28
  {
    name: '[no-shared-op-state] a let of the enclosing function captured and assigned by the op body is reported',
    code: lines(
      "import { op } from '@better-effect/core';",
      'export function makeOp(value: number) {',
      '  let last = 0;',
      '  return op()(async () => {',
      '    last = value;',
      '    return last;',
      '  });',
      '}',
    ),
    errors: [reportAt('sharedOpState', 5, 5)],
    output: null,
  },
  // @rule:no-shared-op-state @phase3 @catalogue:41 @fix:none @QG-10 @DV-28
  {
    name: '[no-shared-op-state] a write inside a callback nested in the op body is reported',
    code: lines(
      "import { op } from '@better-effect/core';",
      'let sum = 0;',
      'export const total = op()(async () => {',
      '  [1, 2, 3].forEach((n) => { sum += n; });',
      '  return 0;',
      '});',
    ),
    errors: [reportAt('sharedOpState', 4, 30)],
    output: null,
  },
  // @rule:no-shared-op-state @phase3 @catalogue:41 @fix:none @QG-10 @DV-28
  {
    name: '[no-shared-op-state] option mutatingMethods replaces the default list',
    code: lines(
      "import { op } from '@better-effect/core';",
      'const seen = new Set<string>();',
      'const audit = new Set<string>();',
      'export const trail = op()(async () => {',
      "  audit.record('x');",
      "  seen.add('x');",
      '});',
    ),
    options: [{ mutatingMethods: ['record'] }],
    errors: [reportAt('sharedOpState', 5, 3)],
    output: null,
  },
  // @rule:no-shared-op-state @phase3 @catalogue:41 @fix:none @QG-10 @DV-28
  {
    name: '[no-shared-op-state] same output in all hosts',
    code: lines(
      "import { op } from '@better-effect/core';",
      'let calls = 5;',
      'export const spend = op()(async () => {',
      '  calls--;',
      '  return calls;',
      '});',
    ),
    errors: [reportAt('sharedOpState', 4, 3)],
    output: null,
  },
];

runRuleCases(
  'no-shared-op-state',
  noSharedOpStateRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

describe('no-shared-op-state options', () => {
  it('[no-shared-op-state] accepts no option and a list of method names', () => {
    expect(acceptsOptions('no-shared-op-state', noSharedOpStateRule, [])).toBe(true);
    expect(
      acceptsOptions('no-shared-op-state', noSharedOpStateRule, [{ mutatingMethods: ['set'] }]),
    ).toBe(true);
  });
  it('[no-shared-op-state] rejects a string, an empty entry and an unknown property', () => {
    expect(
      acceptsOptions('no-shared-op-state', noSharedOpStateRule, [{ mutatingMethods: 'set' }]),
    ).toBe(false);
    expect(
      acceptsOptions('no-shared-op-state', noSharedOpStateRule, [{ mutatingMethods: [''] }]),
    ).toBe(false);
    expect(acceptsOptions('no-shared-op-state', noSharedOpStateRule, [{ other: true }])).toBe(
      false,
    );
  });
});
