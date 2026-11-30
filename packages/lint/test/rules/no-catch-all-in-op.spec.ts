/*
# Feature: yagni-effect/no-catch-all-in-op (packages/lint, src/rules/no-catch-all-in-op.ts)

Task T-912 (lint backlog batch A, REPLAN 2026-11-30). Catalogue row: #40 `no-catch-all-in-op` (QG-10 G6, voice: error; DV-03), severity error, needs syntax-subset, fix `suggestion` in the catalogue, engine L1, preset R. Rule name in configs: `@better-effect/no-catch-all-in-op` (until PT-01 the prefix is `yagni-effect/`). Unit tests are generated from this BDD description.

Inside an op body a thrown value is either a typed failure the op declared or a defect (DV-03: defects stay defects). A `catch` that turns EVERY caught error into `return fail(...)` makes a bug (a `TypeError`, an abort, an out-of-memory) look like a declared failure, so `recover` and `retryOnError` act on it. The rule finds those catch-alls.

Message id and text (catalogue, "what is wrong. Fix: how"):
- `catchAllToFailure`: "A bare `catch` turns every error, including defects, into a typed failure. Fix: use `recover` and list the tags you handle; let defects pass through." No data. Reported on the `catch` keyword: the `catch` clause of a `try`, or the property name `catch` of a `.catch(...)` call.
- Deviation from the catalogue (recorded in Findings of T-902/T-912, T-991 sets `fix: none`): the rule is REPORT ONLY, no autofix and no suggestion. No syntax-only rewrite into `recover` keeps the behaviour (the tags to handle are the author's decision), and the other candidate, inserting `if (!(<guard>)) throw e;`, only works when the guard is known. The plan row says suggestion; this feature follows the task text, which allows a report-only rule.

Rule contract:
- Context: the catch must belong to an op body, found by the kit (`opBodyAt`): the body function of an `op(...)(...)` call imported from `@better-effect/core` (alias aware). For a `try/catch` the nearest enclosing function of the clause is the op body; for `.catch(cb)` the nearest enclosing function of the call is the op body (the callback `cb` is the nested function that is examined). A catch in a nested function (helper, `forEach` callback) or in an `airlock(...)` callback is not judged: classification of foreign errors belongs to `classify` there. Code outside every op body is not judged.
- `fail` is the property `fail` of the op context (first parameter of the body: destructured `({ fail })` or `ctx.fail(...)`). A function named `fail` from elsewhere is not the op `fail` and is not judged.
- A catch-all is: (1) a `catch` clause (with or without a parameter) whose block ends with `return fail(...)` as its LAST statement and does not narrow the caught value; (2) a `.catch(cb)` call with a function `cb` (arrow or function expression, one argument) whose body is a single `fail(...)` call (expression body) or ends with `return fail(...)` as its last statement and does not narrow the caught value. Statements before the last `return fail(...)` (logging) do not matter.
- Narrowing: the caught value (the parameter) appears in the test of an `if`, a `switch` discriminant or case, a conditional (`? :`), a logical `&&`/`||`/`??`, an `instanceof`, or a property read of a tag (`e._tag`, `e.name`) used in such a test, or the block contains a `throw` statement (a rethrow of the rest). A clause with narrowing is a deliberate partial catch and is not reported.
- A bare `fail(x);` as the last statement is the business of `no-fail-without-return`, not this rule (one owner per construct).
- Syntax only (the op body and `fail` are found by name resolution inside the file); `@typed` does not apply. No options. Identical in oxlint, ESLint 10 and rslint. No fix, so no idempotency scenario.

How to read this file: each scenario is a gherkin block followed by fenced `ts` blocks (the source; the rule has no fix, so there is no output block). Positions are 1-based line:column with the text that starts there (`at L:C covering "text"`).

Background:
```gherkin
Background:
  Given the rule `yagni-effect/no-catch-all-in-op` is enabled at severity error
  And the file under lint is `src/sample.ts`
  And the host is any of oxlint, ESLint 10 or rslint
  And `op` and `Tagged` are imported from `@better-effect/core` in every source below
```

```gherkin
@rule:no-catch-all-in-op @phase3 @catalogue:40 @fix:none @QG-10 @DV-03
Scenario: `try { await use(a) } catch (e) { return fail(...) }` in an op body is reported on the catch clause
  Given the source below
  When the rule runs
  Then it reports `catchAllToFailure` at 7:5 covering "catch"
  And no fix and no suggestion is offered
```
```ts
import { Tagged, op } from '@better-effect/core';
class Upstream extends Tagged('Upstream')<{ reason: string }> {}
const fetchA = op()(async () => 1);
export const load = op<{ errors: Upstream }>()(async ({ use, fail }) => {
  try {
    return await use(fetchA);
  } catch (e) {
    return fail(new Upstream({ reason: String(e) }));
  }
});
```

```gherkin
@rule:no-catch-all-in-op @phase3 @catalogue:40 @fix:none @QG-10 @DV-03
Scenario: a `.catch(...)` callback that returns `fail(...)` is reported on the `catch` name, in both callback forms
  Given the source below
  When the rule runs
  Then it reports `catchAllToFailure` at 5:31 covering "catch"
  And it reports `catchAllToFailure` at 8:6 covering "catch"
```
```ts
import { Tagged, op } from '@better-effect/core';
class Upstream extends Tagged('Upstream')<{ reason: string }> {}
const fetchA = op()(async () => 1);
export const load = op<{ errors: Upstream }>()(async ({ use, fail }) => {
  const a = await use(fetchA).catch(() => fail(new Upstream({ reason: 'a' })));
  const b = await use(fetchA)
    .then((n) => n + 1)
    .catch((e) => {
      console.error(e);
      return fail(new Upstream({ reason: 'b' }));
    });
  return a + b;
});
```

```gherkin
@rule:no-catch-all-in-op @phase3 @catalogue:40 @fix:none @QG-10 @DV-03
Scenario: exceptional, a catch without a parameter and a context identifier `ctx.fail` are reported
  Given the source below
  When the rule runs
  Then it reports `catchAllToFailure` at 7:5 covering "catch"
  And it reports `catchAllToFailure` at 14:5 covering "catch"
```
```ts
import { Tagged, op } from '@better-effect/core';
class Upstream extends Tagged('Upstream')<{}> {}
const fetchA = op()(async () => 1);
export const first = op<{ errors: Upstream }>()(async ({ use, fail }) => {
  try {
    return await use(fetchA);
  } catch {
    return fail(new Upstream());
  }
});
export const second = op<{ errors: Upstream }>()(async (ctx) => {
  try {
    return await ctx.use(fetchA);
  } catch (e) {
    void e;
    return ctx.fail(new Upstream());
  }
});
```

```gherkin
@rule:no-catch-all-in-op @phase3 @catalogue:40 @fix:none @QG-10 @DV-03
Scenario: valid, a catch that narrows the error before `fail` and rethrows the rest
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { Tagged, op } from '@better-effect/core';
class Upstream extends Tagged('Upstream')<{ reason: string }> {}
const fetchA = op()(async () => 1);
export const load = op<{ errors: Upstream }>()(async ({ use, fail }) => {
  try {
    return await use(fetchA);
  } catch (e) {
    if (e instanceof RangeError) {
      return fail(new Upstream({ reason: e.message }));
    }
    throw e;
  }
});
export const loadAgain = op<{ errors: Upstream }>()(async ({ use, fail }) => {
  return use(fetchA).catch((e) => (e instanceof RangeError ? fail(new Upstream({ reason: e.message })) : Promise.reject(e)));
});
```

```gherkin
@rule:no-catch-all-in-op @phase3 @catalogue:40 @fix:none @QG-10
Scenario: valid, a catch that rethrows, a catch that only logs, and a bare `fail(...)` statement are not this rule's business
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { Tagged, op } from '@better-effect/core';
class Upstream extends Tagged('Upstream')<{}> {}
const fetchA = op()(async () => 1);
export const load = op<{ errors: Upstream }>()(async ({ use, fail }) => {
  try {
    await use(fetchA);
  } catch (e) {
    console.error(e);
    throw e;
  }
  try {
    await use(fetchA);
  } catch (e) {
    console.error(e);
  }
  try {
    await use(fetchA);
  } catch {
    fail(new Upstream());
  }
  return 1;
});
```

```gherkin
@rule:no-catch-all-in-op @phase3 @catalogue:40 @fix:none @QG-10
Scenario: valid, a catch outside every op body is not judged
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
declare function fail(error: Error): never;
declare function work(): Promise<number>;
export async function plain(): Promise<number> {
  try {
    return await work();
  } catch (e) {
    return fail(new Error(String(e)));
  }
}
```

```gherkin
@rule:no-catch-all-in-op @phase3 @catalogue:40 @fix:none @QG-10
Scenario: valid, a nested helper function and an airlock callback inside an op body are not judged
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { Tagged, airlock, op } from '@better-effect/core';
class Upstream extends Tagged('Upstream')<{}> {}
declare function risky(): Promise<number>;
const io = airlock({ classify: (e: unknown) => e });
export const load = op<{ errors: Upstream }>()(async ({ use, fail }) => {
  const helper = async (): Promise<number> => {
    try {
      return await risky();
    } catch (e) {
      return fail(new Upstream());
    }
  };
  const wrapped = io(async () => {
    try {
      return await risky();
    } catch (e) {
      return fail(new Upstream());
    }
  });
  return [helper, wrapped];
});
```

```gherkin
@rule:no-catch-all-in-op @phase3 @catalogue:40 @fix:none @QG-10
Scenario: valid, a function named `fail` that is not the op context `fail` is not judged
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { op } from '@better-effect/core';
declare function fail(message: string): never;
declare function work(): Promise<number>;
export const load = op()(async () => {
  try {
    return await work();
  } catch (e) {
    return fail(String(e));
  }
});
```

```gherkin
@rule:no-catch-all-in-op @phase3 @catalogue:40 @fix:none @QG-10
Scenario: the rule takes no options
  Given no options
  Then the schema accepts the empty option list
  And the schema rejects `{}` and `{ unknown: true }` as option objects
```

```gherkin
@rule:no-catch-all-in-op @phase3 @catalogue:40 @fix:none @QG-10
Scenario: same output in all hosts
  Given the source below
  When the rule runs
  Then oxlint, ESLint 10 and rslint report `catchAllToFailure` at 7:5 covering "catch" with the same message text
```
```ts
import { Tagged, op } from '@better-effect/core';
class Offline extends Tagged('Offline')<{}> {}
declare function ping(): Promise<number>;
export const check = op<{ errors: Offline }>()(async ({ fail }) => {
  try {
    return await ping();
  } catch (error) {
    return fail(new Offline());
  }
});
```

Unit tests are generated from this BDD description.
*/

import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { noCatchAllInOpRule } from '../../src/rules/no-catch-all-in-op.ts';

const lines = (...rows: string[]): string => rows.join('\n');

const valid: ValidCase[] = [
  // @rule:no-catch-all-in-op @phase3 @catalogue:40 @fix:none @QG-10 @DV-03
  {
    name: '[no-catch-all-in-op] valid, a catch that narrows the error before `fail` and rethrows the rest',
    code: lines(
      "import { Tagged, op } from '@better-effect/core';",
      "class Upstream extends Tagged('Upstream')<{ reason: string }> {}",
      'const fetchA = op()(async () => 1);',
      'export const load = op<{ errors: Upstream }>()(async ({ use, fail }) => {',
      '  try {',
      '    return await use(fetchA);',
      '  } catch (e) {',
      '    if (e instanceof RangeError) {',
      '      return fail(new Upstream({ reason: e.message }));',
      '    }',
      '    throw e;',
      '  }',
      '});',
      'export const loadAgain = op<{ errors: Upstream }>()(async ({ use, fail }) => {',
      '  return use(fetchA).catch((e) => (e instanceof RangeError ? fail(new Upstream({ reason: e.message })) : Promise.reject(e)));',
      '});',
    ),
  },
  // @rule:no-catch-all-in-op @phase3 @catalogue:40 @fix:none @QG-10
  {
    name: "[no-catch-all-in-op] valid, a catch that rethrows, a catch that only logs, and a bare `fail(...)` statement are not this rule's business",
    code: lines(
      "import { Tagged, op } from '@better-effect/core';",
      "class Upstream extends Tagged('Upstream')<{}> {}",
      'const fetchA = op()(async () => 1);',
      'export const load = op<{ errors: Upstream }>()(async ({ use, fail }) => {',
      '  try {',
      '    await use(fetchA);',
      '  } catch (e) {',
      '    console.error(e);',
      '    throw e;',
      '  }',
      '  try {',
      '    await use(fetchA);',
      '  } catch (e) {',
      '    console.error(e);',
      '  }',
      '  try {',
      '    await use(fetchA);',
      '  } catch {',
      '    fail(new Upstream());',
      '  }',
      '  return 1;',
      '});',
    ),
  },
  // @rule:no-catch-all-in-op @phase3 @catalogue:40 @fix:none @QG-10
  {
    name: '[no-catch-all-in-op] valid, a catch outside every op body is not judged',
    code: lines(
      'declare function fail(error: Error): never;',
      'declare function work(): Promise<number>;',
      'export async function plain(): Promise<number> {',
      '  try {',
      '    return await work();',
      '  } catch (e) {',
      '    return fail(new Error(String(e)));',
      '  }',
      '}',
    ),
  },
  // @rule:no-catch-all-in-op @phase3 @catalogue:40 @fix:none @QG-10
  {
    name: '[no-catch-all-in-op] valid, a nested helper function and an airlock callback inside an op body are not judged',
    code: lines(
      "import { Tagged, airlock, op } from '@better-effect/core';",
      "class Upstream extends Tagged('Upstream')<{}> {}",
      'declare function risky(): Promise<number>;',
      'const io = airlock({ classify: (e: unknown) => e });',
      'export const load = op<{ errors: Upstream }>()(async ({ use, fail }) => {',
      '  const helper = async (): Promise<number> => {',
      '    try {',
      '      return await risky();',
      '    } catch (e) {',
      '      return fail(new Upstream());',
      '    }',
      '  };',
      '  const wrapped = io(async () => {',
      '    try {',
      '      return await risky();',
      '    } catch (e) {',
      '      return fail(new Upstream());',
      '    }',
      '  });',
      '  return [helper, wrapped];',
      '});',
    ),
  },
  // @rule:no-catch-all-in-op @phase3 @catalogue:40 @fix:none @QG-10
  {
    name: '[no-catch-all-in-op] valid, a function named `fail` that is not the op context `fail` is not judged',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function fail(message: string): never;',
      'declare function work(): Promise<number>;',
      'export const load = op()(async () => {',
      '  try {',
      '    return await work();',
      '  } catch (e) {',
      '    return fail(String(e));',
      '  }',
      '});',
    ),
  },
];

const invalid: InvalidCase[] = [
  // @rule:no-catch-all-in-op @phase3 @catalogue:40 @fix:none @QG-10 @DV-03
  {
    name: '[no-catch-all-in-op] `try { await use(a) } catch (e) { return fail(...) }` in an op body is reported on the catch clause',
    code: lines(
      "import { Tagged, op } from '@better-effect/core';",
      "class Upstream extends Tagged('Upstream')<{ reason: string }> {}",
      'const fetchA = op()(async () => 1);',
      'export const load = op<{ errors: Upstream }>()(async ({ use, fail }) => {',
      '  try {',
      '    return await use(fetchA);',
      '  } catch (e) {',
      '    return fail(new Upstream({ reason: String(e) }));',
      '  }',
      '});',
    ),
    errors: [reportAt('catchAllToFailure', 7, 5)],
    output: null,
  },
  // @rule:no-catch-all-in-op @phase3 @catalogue:40 @fix:none @QG-10 @DV-03
  {
    name: '[no-catch-all-in-op] a `.catch(...)` callback that returns `fail(...)` is reported on the `catch` name, in both callback forms',
    code: lines(
      "import { Tagged, op } from '@better-effect/core';",
      "class Upstream extends Tagged('Upstream')<{ reason: string }> {}",
      'const fetchA = op()(async () => 1);',
      'export const load = op<{ errors: Upstream }>()(async ({ use, fail }) => {',
      "  const a = await use(fetchA).catch(() => fail(new Upstream({ reason: 'a' })));",
      '  const b = await use(fetchA)',
      '    .then((n) => n + 1)',
      '    .catch((e) => {',
      '      console.error(e);',
      "      return fail(new Upstream({ reason: 'b' }));",
      '    });',
      '  return a + b;',
      '});',
    ),
    errors: [reportAt('catchAllToFailure', 5, 31), reportAt('catchAllToFailure', 8, 6)],
    output: null,
  },
  // @rule:no-catch-all-in-op @phase3 @catalogue:40 @fix:none @QG-10 @DV-03
  {
    name: '[no-catch-all-in-op] exceptional, a catch without a parameter and a context identifier `ctx.fail` are reported',
    code: lines(
      "import { Tagged, op } from '@better-effect/core';",
      "class Upstream extends Tagged('Upstream')<{}> {}",
      'const fetchA = op()(async () => 1);',
      'export const first = op<{ errors: Upstream }>()(async ({ use, fail }) => {',
      '  try {',
      '    return await use(fetchA);',
      '  } catch {',
      '    return fail(new Upstream());',
      '  }',
      '});',
      'export const second = op<{ errors: Upstream }>()(async (ctx) => {',
      '  try {',
      '    return await ctx.use(fetchA);',
      '  } catch (e) {',
      '    void e;',
      '    return ctx.fail(new Upstream());',
      '  }',
      '});',
    ),
    errors: [reportAt('catchAllToFailure', 7, 5), reportAt('catchAllToFailure', 14, 5)],
    output: null,
  },
  // @rule:no-catch-all-in-op @phase3 @catalogue:40 @fix:none @QG-10
  {
    name: '[no-catch-all-in-op] same output in all hosts',
    code: lines(
      "import { Tagged, op } from '@better-effect/core';",
      "class Offline extends Tagged('Offline')<{}> {}",
      'declare function ping(): Promise<number>;',
      'export const check = op<{ errors: Offline }>()(async ({ fail }) => {',
      '  try {',
      '    return await ping();',
      '  } catch (error) {',
      '    return fail(new Offline());',
      '  }',
      '});',
    ),
    errors: [reportAt('catchAllToFailure', 7, 5)],
    output: null,
  },
];

runRuleCases(
  'no-catch-all-in-op',
  noCatchAllInOpRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

describe('no-catch-all-in-op options', () => {
  // @rule:no-catch-all-in-op @phase3 @catalogue:40 @fix:none @QG-10
  it('[no-catch-all-in-op] the rule takes no options: the empty list is accepted', () => {
    expect(acceptsOptions('no-catch-all-in-op', noCatchAllInOpRule, [])).toBe(true);
  });
  it('[no-catch-all-in-op] the rule takes no options: any option object is rejected', () => {
    expect(acceptsOptions('no-catch-all-in-op', noCatchAllInOpRule, [{}])).toBe(false);
    expect(acceptsOptions('no-catch-all-in-op', noCatchAllInOpRule, [{ unknown: true }])).toBe(
      false,
    );
  });
});
