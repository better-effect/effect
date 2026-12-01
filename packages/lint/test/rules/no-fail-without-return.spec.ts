/*
# Feature: yagni-effect/no-fail-without-return (packages/lint, src/rules/no-fail-without-return.ts)

Task T-795 (phase 3 re-plan, REPLAN §3.3 row 5). Catalogue row: #5 `no-fail-without-return` (QG-10 G1), severity error, needs syntax, fix `fix`, letter R. Rule name in configs: `@better-effect/no-fail-without-return` (until PT-01 the prefix is `yagni-effect/`). Unit tests are generated from this BDD description.

The op context method `fail(error)` ends the op with a typed failure (core: it throws an internal signal that the op boundary turns into the failure result, and its type is `never`). Writing it as a bare statement leaves the body looking as if it continues: the code below reads as reachable, and if user code wraps the call in a `try`, the signal can be swallowed and the op ends ok. `return fail(...)` states the exit and lets the compiler see it.

Message id and text (catalogue, "what is wrong. Fix: how"):
- `failNotReturned`: "`fail(...)` is not returned, so the code below it still runs and the op may end ok. Fix: write `return fail(...)`." Reported on the expression statement. Fix `fix`: insert `return ` before the call (or replace `void ` by `return ` for a `void fail(...)` statement).

Rule contract:
- Recognised `fail`: the property named `fail` of the first parameter of the body function of an `op()(...)` call imported from `@better-effect/core`: a destructured binding (also renamed, `({ fail: stop })`), or `ctx.fail`. A `fail` from any other origin (a local function, an import from another package) is not judged.
- Judged: an expression statement whose expression is a call of the recognised `fail`, directly in the op body (blocks, `if`/`else` branches with or without braces, `switch` cases, loops, `try`/`catch`/`finally`). Also `void fail(...)`.
- A statement inside a nested function (a callback, a method) is reported WITHOUT fix: `return` there would leave only the callback, not the op body.
- Not judged: `return fail(...)`, an arrow expression body `async ({ fail }) => fail(e)`, `fail` assigned or passed on (`const f = fail`, `list.map(fail)`), `const x = fail(...)`, `throw`, and a `fail(...)` statement already preceded by `return`.
- Syntax only; `@typed` does not apply. Fix is automatic and idempotent. Same output in oxlint, ESLint 10 and rslint. The dropped `fail` statement is reported by this rule only (`no-floating-op` leaves `fail` to it).

How to read this file: each scenario is a gherkin block followed by fenced `ts` blocks (source, then expected output when a fix applies). Positions are 1-based line:column of the reported statement.

Background:
```gherkin
Background:
  Given the rule `yagni-effect/no-fail-without-return` is enabled at severity error
  And the file under lint is `src/sample.ts`
  And the host is any of oxlint, ESLint 10 or rslint
  And `op` and `NamedError` are imported from `@better-effect/core`
```

```gherkin
@rule:no-fail-without-return @phase3 @catalogue:5 @fix:auto @QG-10
Scenario: `fail(e);` is fixed to `return fail(e);`
  Given the source below
  When the rule runs
  Then it reports `failNotReturned` at 5:5
  And applying the fix gives the second block
  And indentation and comments are unchanged
```
```ts
import { NamedError, op } from '@better-effect/core';
class NotFound extends NamedError('NotFound')<{ id: string }> {}
export const find = (id: string) => op<{ errors: NotFound }>()(async ({ fail }) => {
  if (id === '') {
    fail(new NotFound({ id }));
  }
  return id;
});
```
```ts
import { NamedError, op } from '@better-effect/core';
class NotFound extends NamedError('NotFound')<{ id: string }> {}
export const find = (id: string) => op<{ errors: NotFound }>()(async ({ fail }) => {
  if (id === '') {
    return fail(new NotFound({ id }));
  }
  return id;
});
```

```gherkin
@rule:no-fail-without-return @phase3 @catalogue:5 @fix:auto @QG-10
Scenario: `ctx.fail(e);` through a context identifier is fixed the same way
  Given the source below
  When the rule runs
  Then it reports `failNotReturned` at 5:5
  And applying the fix gives the second block
```
```ts
import { NamedError, op } from '@better-effect/core';
class NotFound extends NamedError('NotFound')<{ id: string }> {}
export const find = (id: string) => op<{ errors: NotFound }>()(async (ctx) => {
  if (id === '') {
    ctx.fail(new NotFound({ id }));
  }
  return id;
});
```
```ts
import { NamedError, op } from '@better-effect/core';
class NotFound extends NamedError('NotFound')<{ id: string }> {}
export const find = (id: string) => op<{ errors: NotFound }>()(async (ctx) => {
  if (id === '') {
    return ctx.fail(new NotFound({ id }));
  }
  return id;
});
```

```gherkin
@rule:no-fail-without-return @phase3 @catalogue:5 @fix:auto @QG-10
Scenario: a renamed binding `({ fail: stop })` is recognised
  Given the source below
  When the rule runs
  Then it reports `failNotReturned` at 5:5
  And applying the fix gives the second block
```
```ts
import { NamedError, op } from '@better-effect/core';
class NotFound extends NamedError('NotFound')<{ id: string }> {}
export const find = (id: string) => op<{ errors: NotFound }>()(async ({ fail: stop }) => {
  if (id === '') {
    stop(new NotFound({ id }));
  }
  return id;
});
```
```ts
import { NamedError, op } from '@better-effect/core';
class NotFound extends NamedError('NotFound')<{ id: string }> {}
export const find = (id: string) => op<{ errors: NotFound }>()(async ({ fail: stop }) => {
  if (id === '') {
    return stop(new NotFound({ id }));
  }
  return id;
});
```

```gherkin
@rule:no-fail-without-return @phase3 @catalogue:5 @fix:auto @QG-10
Scenario: a braceless `if (bad) fail(e);` is fixed to `if (bad) return fail(e);`
  Given the source below
  When the rule runs
  Then it reports `failNotReturned` at 4:18
  And applying the fix gives the second block
  And no braces are added
```
```ts
import { NamedError, op } from '@better-effect/core';
class NotFound extends NamedError('NotFound')<{ id: string }> {}
export const find = (id: string) => op<{ errors: NotFound }>()(async ({ fail }) => {
  if (id === '') fail(new NotFound({ id }));
  return id;
});
```
```ts
import { NamedError, op } from '@better-effect/core';
class NotFound extends NamedError('NotFound')<{ id: string }> {}
export const find = (id: string) => op<{ errors: NotFound }>()(async ({ fail }) => {
  if (id === '') return fail(new NotFound({ id }));
  return id;
});
```

```gherkin
@rule:no-fail-without-return @phase3 @catalogue:5 @fix:auto @QG-10
Scenario: `else fail(e);` and a `switch` case are fixed
  Given the source below
  When the rule runs
  Then it reports `failNotReturned` at 6:10 and at 8:15
  And applying the fix gives the second block
```
```ts
import { NamedError, op } from '@better-effect/core';
class NotFound extends NamedError('NotFound')<{ id: string }> {}
export const find = (id: string) => op<{ errors: NotFound }>()(async ({ fail }) => {
  if (id !== '') {
    return id;
  } else fail(new NotFound({ id }));
  switch (id) {
    case 'x': fail(new NotFound({ id }));
  }
  return id;
});
```
```ts
import { NamedError, op } from '@better-effect/core';
class NotFound extends NamedError('NotFound')<{ id: string }> {}
export const find = (id: string) => op<{ errors: NotFound }>()(async ({ fail }) => {
  if (id !== '') {
    return id;
  } else return fail(new NotFound({ id }));
  switch (id) {
    case 'x': return fail(new NotFound({ id }));
  }
  return id;
});
```

```gherkin
@rule:no-fail-without-return @phase3 @catalogue:5 @fix:auto @QG-10
Scenario: `void fail(e);` is fixed by replacing `void ` with `return `
  Given the source below
  When the rule runs
  Then it reports `failNotReturned` at 5:5
  And applying the fix gives the second block
```
```ts
import { NamedError, op } from '@better-effect/core';
class NotFound extends NamedError('NotFound')<{ id: string }> {}
export const find = (id: string) => op<{ errors: NotFound }>()(async ({ fail }) => {
  if (id === '') {
    void fail(new NotFound({ id }));
  }
  return id;
});
```
```ts
import { NamedError, op } from '@better-effect/core';
class NotFound extends NamedError('NotFound')<{ id: string }> {}
export const find = (id: string) => op<{ errors: NotFound }>()(async ({ fail }) => {
  if (id === '') {
    return fail(new NotFound({ id }));
  }
  return id;
});
```

```gherkin
@rule:no-fail-without-return @phase3 @catalogue:5 @fix:none @QG-10
Scenario: a `fail(e);` statement inside a nested callback is reported without fix
  Given the source below
  When the rule runs
  Then it reports `failNotReturned` at 5:5
  And no fix is offered, because `return` there would leave only the callback
```
```ts
import { NamedError, op } from '@better-effect/core';
class NotFound extends NamedError('NotFound')<{ id: string }> {}
export const find = (id: string) => op<{ errors: NotFound }>()(async ({ fail }) => {
  [id].forEach(() => {
    fail(new NotFound({ id }));
  });
  return id;
});
```

```gherkin
@rule:no-fail-without-return @phase3 @catalogue:5 @fix:none @QG-10
Scenario: valid, an already returned `fail` and an arrow expression body
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { NamedError, op } from '@better-effect/core';
class NotFound extends NamedError('NotFound')<{ id: string }> {}
export const a = (id: string) => op<{ errors: NotFound }>()(async ({ fail }) => {
  if (id === '') {
    return fail(new NotFound({ id }));
  }
  return id;
});
export const b = (id: string) => op<{ errors: NotFound }>()(async ({ fail }) => fail(new NotFound({ id })));
```

```gherkin
@rule:no-fail-without-return @phase3 @catalogue:5 @fix:none @QG-10
Scenario: valid, `fail` passed on or stored is not a dropped call
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { NamedError, op } from '@better-effect/core';
class NotFound extends NamedError('NotFound')<{ id: string }> {}
export const find = (id: string) => op<{ errors: NotFound }>()(async ({ fail }) => {
  const f = fail;
  const g = [id].map((x) => x).length > 0 ? f : fail;
  void g;
  return id;
});
```

```gherkin
@rule:no-fail-without-return @phase3 @catalogue:5 @fix:none @QG-10
Scenario: valid, a `fail` that is not from the op context is not judged
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { op } from '@better-effect/core';
declare function fail(message: string): void;
export const main = op()(async () => {
  fail('x');
  return 1;
});
export function plain(): void {
  fail('y');
}
```

```gherkin
@rule:no-fail-without-return @phase3 @catalogue:5 @fix:none @QG-10
Scenario: valid, a `fail` property of an unrelated object is not judged
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
const reporter = { fail(message: string): void { void message; } };
export function check(): void {
  reporter.fail('z');
}
```

```gherkin
@rule:no-fail-without-return @phase3 @catalogue:5 @fix:auto @QG-10
Scenario: same output in all hosts
  Given the source of the first scenario
  When the rule runs
  Then the rule runs with --fix in oxlint, ESLint 10 and rslint
  And every host reports `failNotReturned` at 5:5 with the same message text
  And every host produces the same output
```

```gherkin
@rule:no-fail-without-return @phase3 @catalogue:5 @fix:auto @QG-10
Scenario: idempotent second pass
  Given the output of the first scenario
  When the rule runs
  Then the rule runs again on the output
  And it reports nothing and applies nothing
```

Unit tests are generated from this BDD description.
*/

import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { noFailWithoutReturnRule } from '../../src/rules/no-fail-without-return.ts';

// Fix cases carry the fixed text as `output` (the harness adds an idempotency case for each); a report inside a
// nested callback has no fix (`output: null`). Syntax-only rule: no typed table.
const lines = (...rows: string[]): string => rows.join('\n');
const notReturned = (line: number, column: number): ExpectedReport =>
  reportAt('failNotReturned', line, column);

const valid: ValidCase[] = [
  {
    name: '[no-fail-without-return] valid, an already returned `fail` and an arrow expression body',
    code: lines(
      "import { NamedError, op } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      'export const a = (id: string) => op<{ errors: NotFound }>()(async ({ fail }) => {',
      "  if (id === '') {",
      '    return fail(new NotFound({ id }));',
      '  }',
      '  return id;',
      '});',
      'export const b = (id: string) => op<{ errors: NotFound }>()(async ({ fail }) => fail(new NotFound({ id })));',
    ),
  },
  {
    name: '[no-fail-without-return] valid, `fail` passed on or stored is not a dropped call',
    code: lines(
      "import { NamedError, op } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      'export const find = (id: string) => op<{ errors: NotFound }>()(async ({ fail }) => {',
      '  const f = fail;',
      '  const g = [id].map((x) => x).length > 0 ? f : fail;',
      '  void g;',
      '  return id;',
      '});',
    ),
  },
  {
    name: '[no-fail-without-return] valid, a `fail` that is not from the op context is not judged',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function fail(message: string): void;',
      'export const main = op()(async () => {',
      "  fail('x');",
      '  return 1;',
      '});',
      'export function plain(): void {',
      "  fail('y');",
      '}',
    ),
  },
  {
    name: '[no-fail-without-return] valid, a `fail` property of an unrelated object is not judged',
    code: lines(
      'const reporter = { fail(message: string): void { void message; } };',
      'export function check(): void {',
      "  reporter.fail('z');",
      '}',
    ),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[no-fail-without-return] `fail(e);` is fixed to `return fail(e);`',
    code: lines(
      "import { NamedError, op } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      'export const find = (id: string) => op<{ errors: NotFound }>()(async ({ fail }) => {',
      "  if (id === '') {",
      '    fail(new NotFound({ id }));',
      '  }',
      '  return id;',
      '});',
    ),
    errors: [notReturned(5, 5)],
    output: lines(
      "import { NamedError, op } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      'export const find = (id: string) => op<{ errors: NotFound }>()(async ({ fail }) => {',
      "  if (id === '') {",
      '    return fail(new NotFound({ id }));',
      '  }',
      '  return id;',
      '});',
    ),
  },
  {
    name: '[no-fail-without-return] `ctx.fail(e);` through a context identifier is fixed the same way',
    code: lines(
      "import { NamedError, op } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      'export const find = (id: string) => op<{ errors: NotFound }>()(async (ctx) => {',
      "  if (id === '') {",
      '    ctx.fail(new NotFound({ id }));',
      '  }',
      '  return id;',
      '});',
    ),
    errors: [notReturned(5, 5)],
    output: lines(
      "import { NamedError, op } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      'export const find = (id: string) => op<{ errors: NotFound }>()(async (ctx) => {',
      "  if (id === '') {",
      '    return ctx.fail(new NotFound({ id }));',
      '  }',
      '  return id;',
      '});',
    ),
  },
  {
    name: '[no-fail-without-return] a renamed binding `({ fail: stop })` is recognised',
    code: lines(
      "import { NamedError, op } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      'export const find = (id: string) => op<{ errors: NotFound }>()(async ({ fail: stop }) => {',
      "  if (id === '') {",
      '    stop(new NotFound({ id }));',
      '  }',
      '  return id;',
      '});',
    ),
    errors: [notReturned(5, 5)],
    output: lines(
      "import { NamedError, op } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      'export const find = (id: string) => op<{ errors: NotFound }>()(async ({ fail: stop }) => {',
      "  if (id === '') {",
      '    return stop(new NotFound({ id }));',
      '  }',
      '  return id;',
      '});',
    ),
  },
  {
    name: '[no-fail-without-return] a braceless `if (bad) fail(e);` is fixed to `if (bad) return fail(e);`',
    code: lines(
      "import { NamedError, op } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      'export const find = (id: string) => op<{ errors: NotFound }>()(async ({ fail }) => {',
      "  if (id === '') fail(new NotFound({ id }));",
      '  return id;',
      '});',
    ),
    errors: [notReturned(4, 18)],
    output: lines(
      "import { NamedError, op } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      'export const find = (id: string) => op<{ errors: NotFound }>()(async ({ fail }) => {',
      "  if (id === '') return fail(new NotFound({ id }));",
      '  return id;',
      '});',
    ),
  },
  {
    name: '[no-fail-without-return] `else fail(e);` and a `switch` case are fixed',
    code: lines(
      "import { NamedError, op } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      'export const find = (id: string) => op<{ errors: NotFound }>()(async ({ fail }) => {',
      "  if (id !== '') {",
      '    return id;',
      '  } else fail(new NotFound({ id }));',
      '  switch (id) {',
      "    case 'x': fail(new NotFound({ id }));",
      '  }',
      '  return id;',
      '});',
    ),
    errors: [notReturned(6, 10), notReturned(8, 15)],
    output: lines(
      "import { NamedError, op } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      'export const find = (id: string) => op<{ errors: NotFound }>()(async ({ fail }) => {',
      "  if (id !== '') {",
      '    return id;',
      '  } else return fail(new NotFound({ id }));',
      '  switch (id) {',
      "    case 'x': return fail(new NotFound({ id }));",
      '  }',
      '  return id;',
      '});',
    ),
  },
  {
    name: '[no-fail-without-return] `void fail(e);` is fixed by replacing `void ` with `return `',
    code: lines(
      "import { NamedError, op } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      'export const find = (id: string) => op<{ errors: NotFound }>()(async ({ fail }) => {',
      "  if (id === '') {",
      '    void fail(new NotFound({ id }));',
      '  }',
      '  return id;',
      '});',
    ),
    errors: [notReturned(5, 5)],
    output: lines(
      "import { NamedError, op } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      'export const find = (id: string) => op<{ errors: NotFound }>()(async ({ fail }) => {',
      "  if (id === '') {",
      '    return fail(new NotFound({ id }));',
      '  }',
      '  return id;',
      '});',
    ),
  },
  {
    name: '[no-fail-without-return] a `fail(e);` statement inside a nested callback is reported without fix',
    code: lines(
      "import { NamedError, op } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      'export const find = (id: string) => op<{ errors: NotFound }>()(async ({ fail }) => {',
      '  [id].forEach(() => {',
      '    fail(new NotFound({ id }));',
      '  });',
      '  return id;',
      '});',
    ),
    errors: [notReturned(5, 5)],
    output: null,
  },
];

runRuleCases(
  'no-fail-without-return',
  noFailWithoutReturnRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
