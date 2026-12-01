/*
# Feature: yagni-effect/no-throw-failure (packages/lint, src/rules/no-throw-failure.ts)

Task T-793 (phase 3 re-plan, REPLAN §3.3 row 6; renamed from `no-throw-in-op`, supersedes its feature file, narrowed to NamedError failures). Catalogue row: #6 `no-throw-failure` (QG-10 G1; DV-03), severity error, needs syntax-subset, fix suggestion, letter R. Rule name in configs: `@better-effect/no-throw-failure` (until PT-01 the prefix is `yagni-effect/`). Unit tests are generated from this BDD description.

Inside an op body a typed failure must end the body with `return fail(new X(...))`. A thrown NamedError failure is a defect: the op promise rejects with it, so `recover` and `retryOnError` never see it (core: a thrown value is a defect, `fail` is the typed channel). A thrown plain `Error` stays a legitimate deliberate defect (DV-03), so the rule judges only failures it can recognise as NamedError.

Message id and suggestion (catalogue text, "what is wrong. Fix: how"):
- `throwFailure`: "A tagged failure is thrown, so it becomes a defect and `recover` and `retryOnError` never see it. Fix: return it with `return fail(new X(...))`." Data `{ name }` (the class). Reported on the `throw` statement.
- Suggestion `returnFail` ("Return the failure with `return fail(...)`"): replaces `throw new X(args);` by `return fail(new X(args));` and, when `fail` is not yet in scope, adds it to the destructured context parameter (`({ use })` becomes `({ use, fail })`, `()` becomes `({ fail })`) or writes `return ctx.fail(...)` when the parameter is an identifier. No autofix (`@fix:suggest`): turning a throw into a return can change control flow in loops and `finally`, so the author confirms.

Rule contract:
- Judged: `throw new <Class>(...)` statements that belong to the body function of an `op()(...)` call imported from `@better-effect/core`: direct statements and statements in blocks, `if`, `switch`, loops, `try`, `catch` and `finally` of that body. Not judged: throws inside nested functions (callbacks, methods, inner classes), inside an `airlock(...)` callback (a throw there is classified by `classify`), and outside any op body.
- A class is NamedError when (a) it is declared in the same file with a heritage `NamedError(...)` imported from `@better-effect/core`, or extends a class that is, or (b) it is imported from a module specifier listed in the option `taggedModules`.
- Option `taggedModules` (string array, default exported constant `DEFAULT_TAGGED_MODULES = []`): module specifiers, matched exactly as written in the import, whose exported classes count as NamedError. The default is empty, so an imported class is not judged (nothing is known about it).
- Not judged: `throw new Error(...)` and any non-NamedError class (deliberate defects, DV-03), `throw e` of a caught or other value (rethrow), `throw` of an expression that is not a `new` expression.
- Syntax only (the class origin is found by name resolution inside the file); `@typed` does not apply. Identical in oxlint, ESLint 10 and rslint. Idempotent: the output has no `throw` of a NamedError class left in an op body.

How to read this file: each scenario is a gherkin block followed by fenced `ts` blocks (source, then output when a suggestion applies). Positions are 1-based line:column of the reported `throw` statement.

Background:
```gherkin
Background:
  Given the rule `yagni-effect/no-throw-failure` is enabled at severity error
  And the file under lint is `src/sample.ts`
  And the host is any of oxlint, ESLint 10 or rslint
  And `op` and `NamedError` are imported from `@better-effect/core`
  And `taggedModules` is empty unless a scenario says otherwise
```

```gherkin
@rule:no-throw-failure @phase3 @catalogue:6 @fix:suggest @QG-10 @DV-03
Scenario: throw of a same-file NamedError class inside an op body: report and suggestion
  Given the source below
  When the rule runs
  Then it reports `throwFailure` at 5:5 with data name `NotFound`
  And it offers suggestion `returnFail` and no autofix
  And applying the suggestion gives the second block
  And indentation and surrounding comments are unchanged
```
```ts
import { NamedError, op } from '@better-effect/core';
class NotFound extends NamedError('NotFound')<{ id: string }> {}
export const find = (id: string) => op<{ errors: NotFound }>()(async ({ fail }) => {
  if (id === '') {
    throw new NotFound({ id });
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
@rule:no-throw-failure @DL-123 @fix:suggest
Scenario: a class on the old export name Tagged is still judged for one release
  Given the source below, which imports Tagged from the core package
  When the rule runs
  Then it reports `throwFailure` at 5:5 with data name `NotFound`
  And it offers suggestion `returnFail` and no autofix
  And applying the suggestion gives the second block
```
```ts
import { Tagged, op } from '@better-effect/core';
class NotFound extends Tagged('NotFound')<{ id: string }> {}
export const find = (id: string) => op<{ errors: NotFound }>()(async ({ fail }) => {
  if (id === '') {
    throw new NotFound({ id });
  }
  return id;
});
```
```ts
import { Tagged, op } from '@better-effect/core';
class NotFound extends Tagged('NotFound')<{ id: string }> {}
export const find = (id: string) => op<{ errors: NotFound }>()(async ({ fail }) => {
  if (id === '') {
    return fail(new NotFound({ id }));
  }
  return id;
});
```

```gherkin
@rule:no-throw-failure @phase3 @catalogue:6 @fix:suggest @QG-10
Scenario: a class that extends a NamedError class of the same file is also judged
  Given the source below
  When the rule runs
  Then it reports `throwFailure` at 6:5 with data name `Missing`
  And applying suggestion `returnFail` gives the second block
```
```ts
import { NamedError, op } from '@better-effect/core';
class NotFound extends NamedError('NotFound')<{ id: string }> {}
class Missing extends NotFound {}
export const find = (id: string) => op<{ errors: Missing }>()(async ({ fail }) => {
  if (id === '') {
    throw new Missing({ id });
  }
  return id;
});
```
```ts
import { NamedError, op } from '@better-effect/core';
class NotFound extends NamedError('NotFound')<{ id: string }> {}
class Missing extends NotFound {}
export const find = (id: string) => op<{ errors: Missing }>()(async ({ fail }) => {
  if (id === '') {
    return fail(new Missing({ id }));
  }
  return id;
});
```

```gherkin
@rule:no-throw-failure @phase3 @catalogue:6 @fix:suggest @QG-10
Scenario: throw of a class from a module listed in `taggedModules` is reported
  Given the option `{ taggedModules: ['./errors.ts'] }` and the source below
  When the rule runs
  Then it reports `throwFailure` at 5:5 with data name `Gone`
  And applying suggestion `returnFail` writes `return fail(new Gone({ id }));`
```
```ts
import { op } from '@better-effect/core';
import { Gone } from './errors.ts';
export const find = (id: string) => op<{ errors: Gone }>()(async ({ fail }) => {
  if (id === '') {
    throw new Gone({ id });
  }
  return id;
});
```
```ts
import { op } from '@better-effect/core';
import { Gone } from './errors.ts';
export const find = (id: string) => op<{ errors: Gone }>()(async ({ fail }) => {
  if (id === '') {
    return fail(new Gone({ id }));
  }
  return id;
});
```

```gherkin
@rule:no-throw-failure @phase3 @catalogue:6 @fix:none @QG-10
Scenario: valid, an imported class is not judged when its module is not listed
  Given the default `taggedModules` and the source of the previous scenario
  When the rule runs
  Then it reports nothing
```
```ts
import { op } from '@better-effect/core';
import { Gone } from './errors.ts';
export const find = (id: string) => op<{ errors: Gone }>()(async ({ fail }) => {
  if (id === '') {
    throw new Gone({ id });
  }
  return id;
});
```

```gherkin
@rule:no-throw-failure @phase3 @catalogue:6 @fix:none @QG-10 @DV-03
Scenario: valid, `throw new Error(...)` inside an op body is a deliberate defect
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { op } from '@better-effect/core';
export const check = op()(async () => {
  throw new Error('unreachable');
});
```

```gherkin
@rule:no-throw-failure @phase3 @catalogue:6 @fix:none @QG-10 @DV-03
Scenario: valid, a thrown non-NamedError domain class is not judged
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { op } from '@better-effect/core';
class Programmer extends Error {}
export const check = op()(async () => {
  throw new Programmer('bug');
});
```

```gherkin
@rule:no-throw-failure @phase3 @catalogue:6 @fix:none @QG-10
Scenario: valid, a NamedError class thrown in a plain function is not judged
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { NamedError, op } from '@better-effect/core';
class NotFound extends NamedError('NotFound')<{ id: string }> {}
export function guard(id: string): string {
  if (id === '') {
    throw new NotFound({ id });
  }
  return id;
}
```

```gherkin
@rule:no-throw-failure @phase3 @catalogue:6 @fix:none @QG-10
Scenario: valid, a rethrown caught value is not judged
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { op } from '@better-effect/core';
declare function risky(): Promise<number>;
export const main = op()(async () => {
  try {
    return await risky();
  } catch (e) {
    throw e;
  }
});
```

```gherkin
@rule:no-throw-failure @phase3 @catalogue:6 @fix:none @QG-10
Scenario: valid, a throw inside a nested callback or inside an `airlock` callback is not judged
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { NamedError, airlock, op } from '@better-effect/core';
class NotFound extends NamedError('NotFound')<{ id: string }> {}
const io = airlock({ classify: (e: unknown) => e });
export const main = op()(async ({ use }) => {
  [1].forEach(() => {
    throw new NotFound({ id: 'a' });
  });
  return use(io(() => {
    throw new NotFound({ id: 'b' });
  }));
});
```

```gherkin
@rule:no-throw-failure @phase3 @catalogue:6 @fix:suggest @QG-10
Scenario: a throw inside a `catch` block of the op body is judged
  Given the source below
  When the rule runs
  Then it reports `throwFailure` at 8:5
  And applying suggestion `returnFail` gives the second block
```
```ts
import { NamedError, op } from '@better-effect/core';
class NotFound extends NamedError('NotFound')<{ id: string }> {}
declare function risky(): Promise<number>;
export const main = op<{ errors: NotFound }>()(async ({ fail }) => {
  try {
    return await risky();
  } catch {
    throw new NotFound({ id: 'x' });
  }
});
```
```ts
import { NamedError, op } from '@better-effect/core';
class NotFound extends NamedError('NotFound')<{ id: string }> {}
declare function risky(): Promise<number>;
export const main = op<{ errors: NotFound }>()(async ({ fail }) => {
  try {
    return await risky();
  } catch {
    return fail(new NotFound({ id: 'x' }));
  }
});
```

```gherkin
@rule:no-throw-failure @phase3 @catalogue:6 @fix:suggest @QG-10
Scenario: the suggestion adds `fail` to the context destructuring when it is missing
  Given the source below
  When the rule runs
  Then it reports `throwFailure` at 5:5
  And applying suggestion `returnFail` gives the second block
  And the existing bindings and their order stay, `fail` is appended
```
```ts
import { NamedError, op } from '@better-effect/core';
class NotFound extends NamedError('NotFound')<{ id: string }> {}
export const find = (id: string) => op<{ errors: NotFound }>()(async ({ use }) => {
  if (id === '') {
    throw new NotFound({ id });
  }
  return id;
});
```
```ts
import { NamedError, op } from '@better-effect/core';
class NotFound extends NamedError('NotFound')<{ id: string }> {}
export const find = (id: string) => op<{ errors: NotFound }>()(async ({ use, fail }) => {
  if (id === '') {
    return fail(new NotFound({ id }));
  }
  return id;
});
```

```gherkin
@rule:no-throw-failure @phase3 @catalogue:6 @fix:suggest @QG-10
Scenario: with no context parameter the suggestion introduces a destructured one
  Given the source below
  When the rule runs
  Then it reports `throwFailure` at 4:3
  And applying suggestion `returnFail` gives the second block
```
```ts
import { NamedError, op } from '@better-effect/core';
class NotFound extends NamedError('NotFound')<{ id: string }> {}
export const gone = op<{ errors: NotFound }>()(async () => {
  throw new NotFound({ id: 'a' });
});
```
```ts
import { NamedError, op } from '@better-effect/core';
class NotFound extends NamedError('NotFound')<{ id: string }> {}
export const gone = op<{ errors: NotFound }>()(async ({ fail }) => {
  return fail(new NotFound({ id: 'a' }));
});
```

```gherkin
@rule:no-throw-failure @phase3 @catalogue:6 @fix:suggest @QG-10
Scenario: with a context identifier the suggestion writes `ctx.fail`
  Given the source below
  When the rule runs
  Then it reports `throwFailure` at 4:3
  And applying suggestion `returnFail` gives the second block
```
```ts
import { NamedError, op } from '@better-effect/core';
class NotFound extends NamedError('NotFound')<{ id: string }> {}
export const gone = op<{ errors: NotFound }>()(async (ctx) => {
  throw new NotFound({ id: 'a' });
});
```
```ts
import { NamedError, op } from '@better-effect/core';
class NotFound extends NamedError('NotFound')<{ id: string }> {}
export const gone = op<{ errors: NotFound }>()(async (ctx) => {
  return ctx.fail(new NotFound({ id: 'a' }));
});
```

```gherkin
@rule:no-throw-failure @phase3 @catalogue:6 @fix:suggest @QG-10
Scenario: same output in all hosts
  Given the source of the first scenario
  When the rule runs
  Then the rule runs in oxlint, ESLint 10 and rslint
  And every host reports `throwFailure` at 5:5 with the same message text
  And every host offers `returnFail` with the same output
```

```gherkin
@rule:no-throw-failure @phase3 @catalogue:6 @fix:suggest @QG-10
Scenario: idempotent second pass
  Given the output of the first scenario
  When the rule runs
  Then the rule runs again on the output
  And it reports nothing
```

Unit tests are generated from this BDD description.
*/

import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { noThrowFailureRule } from '../../src/rules/no-throw-failure.ts';

// The rule has no autofix (`output: null`): the fix is the editor suggestion `returnFail`, whose output is
// checked per report. It is syntax-only, so there is no typed table. A rename of `no-throw-in-op` has no old
// spec to move: that rule never had one.
const lines = (...rows: string[]): string => rows.join('\n');

/** Expected `throwFailure` report of the class `name` at a 1-based position, with the `returnFail` suggestion. */
function thrown(line: number, column: number, name: string, output: string): ExpectedReport {
  return {
    messageId: 'throwFailure',
    data: { name },
    line,
    column,
    suggestions: [{ messageId: 'returnFail', output }],
  };
}

const valid: ValidCase[] = [
  {
    name: '[no-throw-failure] valid, an imported class is not judged when its module is not listed',
    code: lines(
      "import { op } from '@better-effect/core';",
      "import { Gone } from './errors.ts';",
      'export const find = (id: string) => op<{ errors: Gone }>()(async ({ fail }) => {',
      "  if (id === '') {",
      '    throw new Gone({ id });',
      '  }',
      '  return id;',
      '});',
    ),
  },
  {
    name: '[no-throw-failure] valid, `throw new Error(...)` inside an op body is a deliberate defect',
    code: lines(
      "import { op } from '@better-effect/core';",
      'export const check = op()(async () => {',
      "  throw new Error('unreachable');",
      '});',
    ),
  },
  {
    name: '[no-throw-failure] valid, a thrown non-NamedError domain class is not judged',
    code: lines(
      "import { op } from '@better-effect/core';",
      'class Programmer extends Error {}',
      'export const check = op()(async () => {',
      "  throw new Programmer('bug');",
      '});',
    ),
  },
  {
    name: '[no-throw-failure] valid, a NamedError class thrown in a plain function is not judged',
    code: lines(
      "import { NamedError, op } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      'export function guard(id: string): string {',
      "  if (id === '') {",
      '    throw new NotFound({ id });',
      '  }',
      '  return id;',
      '}',
    ),
  },
  {
    name: '[no-throw-failure] valid, a rethrown caught value is not judged',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function risky(): Promise<number>;',
      'export const main = op()(async () => {',
      '  try {',
      '    return await risky();',
      '  } catch (e) {',
      '    throw e;',
      '  }',
      '});',
    ),
  },
  {
    name: '[no-throw-failure] valid, a throw inside a nested callback or inside an `airlock` callback is not judged',
    code: lines(
      "import { NamedError, airlock, op } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      'const io = airlock({ classify: (e: unknown) => e });',
      'export const main = op()(async ({ use }) => {',
      '  [1].forEach(() => {',
      "    throw new NotFound({ id: 'a' });",
      '  });',
      '  return use(io(() => {',
      "    throw new NotFound({ id: 'b' });",
      '  }));',
      '});',
    ),
  },
  {
    name: '[no-throw-failure] valid, the output of returnFail is accepted (idempotent)',
    code: lines(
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
    name: '[no-throw-failure] valid, the output of returnFail with ctx.fail is accepted (idempotent)',
    code: lines(
      "import { NamedError, op } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      'export const gone = op<{ errors: NotFound }>()(async (ctx) => {',
      "  return ctx.fail(new NotFound({ id: 'a' }));",
      '});',
    ),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[DL-123] a class on the old export name Tagged is still judged for one release',
    code: lines(
      "import { Tagged, op } from '@better-effect/core';",
      "class NotFound extends Tagged('NotFound')<{ id: string }> {}",
      'export const find = (id: string) => op<{ errors: NotFound }>()(async ({ fail }) => {',
      "  if (id === '') {",
      '    throw new NotFound({ id });',
      '  }',
      '  return id;',
      '});',
    ),
    errors: [
      thrown(
        5,
        5,
        'NotFound',
        lines(
          "import { Tagged, op } from '@better-effect/core';",
          "class NotFound extends Tagged('NotFound')<{ id: string }> {}",
          'export const find = (id: string) => op<{ errors: NotFound }>()(async ({ fail }) => {',
          "  if (id === '') {",
          '    return fail(new NotFound({ id }));',
          '  }',
          '  return id;',
          '});',
        ),
      ),
    ],
    output: null,
  },
  {
    name: '[no-throw-failure] throw of a same-file NamedError class inside an op body: report and suggestion',
    code: lines(
      "import { NamedError, op } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      'export const find = (id: string) => op<{ errors: NotFound }>()(async ({ fail }) => {',
      "  if (id === '') {",
      '    throw new NotFound({ id });',
      '  }',
      '  return id;',
      '});',
    ),
    errors: [
      thrown(
        5,
        5,
        'NotFound',
        lines(
          "import { NamedError, op } from '@better-effect/core';",
          "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
          'export const find = (id: string) => op<{ errors: NotFound }>()(async ({ fail }) => {',
          "  if (id === '') {",
          '    return fail(new NotFound({ id }));',
          '  }',
          '  return id;',
          '});',
        ),
      ),
    ],
    output: null,
  },
  {
    name: '[no-throw-failure] a class that extends a NamedError class of the same file is also judged',
    code: lines(
      "import { NamedError, op } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      'class Missing extends NotFound {}',
      'export const find = (id: string) => op<{ errors: Missing }>()(async ({ fail }) => {',
      "  if (id === '') {",
      '    throw new Missing({ id });',
      '  }',
      '  return id;',
      '});',
    ),
    errors: [
      thrown(
        6,
        5,
        'Missing',
        lines(
          "import { NamedError, op } from '@better-effect/core';",
          "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
          'class Missing extends NotFound {}',
          'export const find = (id: string) => op<{ errors: Missing }>()(async ({ fail }) => {',
          "  if (id === '') {",
          '    return fail(new Missing({ id }));',
          '  }',
          '  return id;',
          '});',
        ),
      ),
    ],
    output: null,
  },
  {
    name: '[no-throw-failure] throw of a class from a module listed in `taggedModules` is reported',
    code: lines(
      "import { op } from '@better-effect/core';",
      "import { Gone } from './errors.ts';",
      'export const find = (id: string) => op<{ errors: Gone }>()(async ({ fail }) => {',
      "  if (id === '') {",
      '    throw new Gone({ id });',
      '  }',
      '  return id;',
      '});',
    ),
    options: [{ taggedModules: ['./errors.ts'] }],
    errors: [
      thrown(
        5,
        5,
        'Gone',
        lines(
          "import { op } from '@better-effect/core';",
          "import { Gone } from './errors.ts';",
          'export const find = (id: string) => op<{ errors: Gone }>()(async ({ fail }) => {',
          "  if (id === '') {",
          '    return fail(new Gone({ id }));',
          '  }',
          '  return id;',
          '});',
        ),
      ),
    ],
    output: null,
  },
  {
    name: '[no-throw-failure] a throw inside a `catch` block of the op body is judged',
    code: lines(
      "import { NamedError, op } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      'declare function risky(): Promise<number>;',
      'export const main = op<{ errors: NotFound }>()(async ({ fail }) => {',
      '  try {',
      '    return await risky();',
      '  } catch {',
      "    throw new NotFound({ id: 'x' });",
      '  }',
      '});',
    ),
    errors: [
      thrown(
        8,
        5,
        'NotFound',
        lines(
          "import { NamedError, op } from '@better-effect/core';",
          "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
          'declare function risky(): Promise<number>;',
          'export const main = op<{ errors: NotFound }>()(async ({ fail }) => {',
          '  try {',
          '    return await risky();',
          '  } catch {',
          "    return fail(new NotFound({ id: 'x' }));",
          '  }',
          '});',
        ),
      ),
    ],
    output: null,
  },
  {
    name: '[no-throw-failure] the suggestion adds `fail` to the context destructuring when it is missing',
    code: lines(
      "import { NamedError, op } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      'export const find = (id: string) => op<{ errors: NotFound }>()(async ({ use }) => {',
      "  if (id === '') {",
      '    throw new NotFound({ id });',
      '  }',
      '  return id;',
      '});',
    ),
    errors: [
      thrown(
        5,
        5,
        'NotFound',
        lines(
          "import { NamedError, op } from '@better-effect/core';",
          "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
          'export const find = (id: string) => op<{ errors: NotFound }>()(async ({ use, fail }) => {',
          "  if (id === '') {",
          '    return fail(new NotFound({ id }));',
          '  }',
          '  return id;',
          '});',
        ),
      ),
    ],
    output: null,
  },
  {
    name: '[no-throw-failure] with no context parameter the suggestion introduces a destructured one',
    code: lines(
      "import { NamedError, op } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      'export const gone = op<{ errors: NotFound }>()(async () => {',
      "  throw new NotFound({ id: 'a' });",
      '});',
    ),
    errors: [
      thrown(
        4,
        3,
        'NotFound',
        lines(
          "import { NamedError, op } from '@better-effect/core';",
          "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
          'export const gone = op<{ errors: NotFound }>()(async ({ fail }) => {',
          "  return fail(new NotFound({ id: 'a' }));",
          '});',
        ),
      ),
    ],
    output: null,
  },
  {
    name: '[no-throw-failure] with a context identifier the suggestion writes `ctx.fail`',
    code: lines(
      "import { NamedError, op } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      'export const gone = op<{ errors: NotFound }>()(async (ctx) => {',
      "  throw new NotFound({ id: 'a' });",
      '});',
    ),
    errors: [
      thrown(
        4,
        3,
        'NotFound',
        lines(
          "import { NamedError, op } from '@better-effect/core';",
          "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
          'export const gone = op<{ errors: NotFound }>()(async (ctx) => {',
          "  return ctx.fail(new NotFound({ id: 'a' }));",
          '});',
        ),
      ),
    ],
    output: null,
  },
];

runRuleCases(
  'no-throw-failure',
  noThrowFailureRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
