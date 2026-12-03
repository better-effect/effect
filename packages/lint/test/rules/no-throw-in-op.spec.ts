/*
# Feature: @better-effect/no-throw-in-op (packages/lint, src/rules/no-throw-in-op.ts)

Task T-1525 (session 4, DL-122). Replaces the spec of `no-throw-failure` (T-793): the rule returns to its first id, folds the old rule, and judges every `throw` of an op body. Core companion: `unreachable()` (packages/core/test/unreachable.spec.ts).

Feature: @better-effect/no-throw-in-op (folds no-throw-failure)
  As an author of ops
  I want every `throw` inside an op body reported, with the right replacement
  So that an expected failure is returned with `fail` and a deliberate defect is written `unreachable()`

  Governing rules: DL-122, DV-03, QG-10 G1; catalogue row 6 (error, syntax-subset, suggestion, preset recommended and up).
  Judged: every `throw` statement that belongs to the body function of an `op()(...)` call imported from `@better-effect/core` (direct, or inside blocks, `if`, `switch`, loops, `try`, `catch`, `finally`). Not judged: a throw in a nested function (callback, method), in an `airlock(...)` callback (its `classify` decides), outside any op body, and the rethrow of the parameter of the `catch` that encloses it.
  Report: message id `throwInOp`, data `{ name }` = the class of `throw new X(...)`, else the text `value`; reported on the `throw` statement.
  Suggestions: `returnFail` for a Tagged class (same-file `Tagged(...)` heritage, or a module listed in option `taggedModules`): `return fail(new X(...))`, adding `fail` to the context parameter as before. `callUnreachable` for `throw new Error()` and `throw new Error(message)` (at most one argument, the class `Error` itself): `return unreachable(message);`, adding `unreachable` to the existing named import of `@better-effect/core`; none when there is no such import. No autofix.
  Declaring (DL-119): for a same-file NamedError class the one suggestion is `returnFailAndDeclare` instead of `returnFail` when the class can be added to the `errors` of the op spec without a doubt. It rewrites the throw as `returnFail` does and declares the class: no type argument on the builder gets `<{ errors: X }>`; a spec type literal without `errors` gets ` errors: X;` after its `{`; an existing `errors` type gets ` | X` right after it, in parentheses only when it is a conditional, function or constructor type. All of this must hold, otherwise `returnFail` is offered and the spec is not touched:
  (1) the class is declared in the same file and has no type parameters;
  (2) the thrown name, looked up from the `throw` and from the builder, is that top-level class declaration and nothing nearer;
  (3) the builder has no type argument, or exactly one that is a type literal;
  (4) every member of that literal is a plain property with an identifier or string key;
  (5) its `errors` member is missing, or is required and does not name the class among the type itself or its union members, through parentheses;
  (6) the builder is the `op` imported from `@better-effect/core`;
  (7) the first parameter of the body, if any, has no type annotation;
  (8) the failure access binds at the throw: its root name is the body's own parameter there, or, when `fail` is added to the parameters, nothing inside the body;
  (9) when `fail` is added to the parameters, the new parameter captures no reference that the body already makes to a `fail` from outside it.
  Old name: `no-throw-failure` is not registered (owner decision Q23: no aliases before v1).

  Background:
    Given the rule `no-throw-in-op` is enabled at severity error
    And the file under lint is `src/sample.ts`
    And `op`, `Tagged`, `fail` and `unreachable` come from `@better-effect/core` unless a scenario says otherwise

  @DL-122 @fix:suggest
  Scenario: a thrown Tagged class is reported with `returnFail`
    Given `throw new NotFound({ id })` inside an op body, NotFound declared with `Tagged('NotFound')`
    Then it reports `throwInOp` with name `NotFound` and offers `returnFail`

  @DL-122 @fix:suggest
  Scenario: a class extending a Tagged class of the file, a class from a listed module, a catch block, and the three context shapes behave as before
    Given the sources of the earlier rule (subclass, `taggedModules`, throw inside `catch`, `({ use })`, no parameter, `ctx`)
    Then each reports `throwInOp` and offers `returnFail` with the earlier output

  @DL-122 @DV-03 @fix:suggest
  Scenario: `throw new Error('text')` is reported and offers `callUnreachable`
    Given an op body `throw new Error('cannot happen');` and `unreachable` already imported
    Then it reports `throwInOp` with name `Error`
    And `callUnreachable` gives `return unreachable('cannot happen');`

  @DL-122 @fix:suggest
  Scenario: the suggestion adds `unreachable` to the core import
    Given the same body and `import { op } from '@better-effect/core'`
    Then `callUnreachable` also rewrites the import to `import { op, unreachable } from '@better-effect/core'`

  @DL-122 @fix:suggest
  Scenario: `throw new Error()` with no text gives `return unreachable();`
    Then `callUnreachable` writes `return unreachable();`

  @DL-122 @fix:none
  Scenario: `new Error` with a second argument offers no `callUnreachable`
    Given `throw new Error('x', { cause })`
    Then it reports `throwInOp` and offers no suggestion (unreachable takes only a message)

  @DL-122 @fix:none
  Scenario: a thrown non-Tagged class is reported without a suggestion
    Given `class Programmer extends Error {}` and `throw new Programmer('bug')`
    Then it reports `throwInOp` with name `Programmer` and no suggestion

  @DL-122 @fix:none
  Scenario: a throw of a value that is not a `new` expression is reported
    Given `throw makeError()` in an op body, outside any catch
    Then it reports `throwInOp` with name `value` and no suggestion

  @DL-122 @fix:none
  Scenario: valid, the rethrow of the enclosing catch parameter
    Given `try { await risky(); } catch (e) { throw e; }` in an op body
    Then nothing is reported

  @DL-122 @fix:none
  Scenario: `throw e` of a name that is not the enclosing catch parameter is reported
    Given a `catch (e)` whose body throws a different identifier `other`
    Then it reports `throwInOp` with name `value`

  @DL-122 @fix:none
  Scenario: valid, throws outside the op body
    Given a plain function that throws, a throw in a nested callback of an op, and a throw in an `airlock` callback
    Then nothing is reported

  @DL-122 @fix:none
  Scenario: valid, the outputs of the suggestions
    Given `return fail(new X())`, `return ctx.fail(new X())` and `return unreachable('x')`
    Then nothing is reported (idempotent second pass)

  @DL-122 @Q23 @fix:none
  Scenario: exceptional: the old name is not registered
    Given `plugin.rules`
    Then it has no `no-throw-failure`
    And a config naming `@better-effect/no-throw-failure` finds no rule

  @DL-119 @fix:suggest
  Scenario: an op without a spec gets one
    Given `op('find')` without a type argument, whose body throws `new NotFound({ id })`
    Then the only suggestion is `returnFailAndDeclare`
    And its output declares `op<{ errors: NotFound }>('find')` and returns `fail(new NotFound({ id }))`

  @DL-119 @fix:suggest
  Scenario: a spec without an errors member gets one
    Given `op<{ deps: { db: Db } }>('find')`
    Then `returnFailAndDeclare` writes `op<{ errors: NotFound; deps: { db: Db } }>('find')`

  @DL-119 @fix:suggest
  Scenario: the class joins an errors union, also behind an inferred context parameter
    Given `op<{ errors: Gone | Lost }>('find')` and a body `(ctx)` of `op<{ errors: Gone }>('l')`
    Then `returnFailAndDeclare` writes `errors: Gone | Lost | NotFound`, without parentheses
    And the second writes `errors: Gone | NotFound` and `return ctx.fail(new NotFound({ id }))`

  @DL-119 @fix:suggest
  Scenario: a mention of the class is not a declaration
    Given `errors: Gone` followed by a block comment that names NotFound, and `errors: Wrapper<NotFound>`
    Then each offers `returnFailAndDeclare`
    And writes `errors: Gone | NotFound` before the kept comment, and `errors: Wrapper<NotFound> | NotFound`

  @DL-119 @fix:suggest
  Scenario: a quoted errors key is extended, not doubled
    Given `op<{ 'errors': Gone }>('find')`
    Then `returnFailAndDeclare` writes `op<{ 'errors': Gone | NotFound }>('find')`

  @DL-119 @fix:none @regression
  Scenario: a declared class is not declared twice
    Given `errors: Gone | NotFound` and `errors: (Gone | NotFound)`
    Then each offers only `returnFail` and the spec text stays

  @DL-119 @fix:none @regression
  Scenario Outline: a spec shape that cannot be edited safely keeps returnFail
    Given <shape>
    Then only `returnFail` is offered and the spec text stays

    Examples:
      | shape |
      | a named spec type, and an intersection |
      | an optional `errors?:` member, and a computed `['errors']` key |
      | an index signature, and a method signature |
      | a body whose context parameter has a type annotation, named or destructured |
      | a failure access that a local of the body shadows at the throw |

  @DL-119 @fix:none @regression
  Scenario Outline: a name that cannot be declared safely keeps returnFail
    Given <name>
    Then only `returnFail` is offered and the spec text stays

    Examples:
      | name |
      | a generic class, and a class of a module listed in `taggedModules` |
      | the class name bound by an enclosing parameter, and a class declared in the body |
      | the class name bound by an enclosing type parameter |
      | an `op` that is a parameter, not the core builder |

  @DL-119 @fix:none @regression
  Scenario: a fail parameter that would capture a reference of the body is not declared
    Given a body that would get a `fail` parameter and already calls a `fail` from outside it, directly, beside other destructured members, from a nested function, or a global one
    Then only `returnFail` is offered and the spec text stays

  @DL-119 @fix:suggest
  Scenario: an outside fail that the body never reads does not block the declaration
    Given an enclosing `fail` used outside the body only, and a body with a property named `fail` and a nested function with its own `fail`
    Then each offers `returnFailAndDeclare`

  @DL-122
  Scenario: the catalogue and registry
    Then the registry has `no-throw-in-op` (row id, `renamedFrom: 'no-throw-failure'`)
    And the row keeps severity error, needs syntax-subset, fix suggestion, letter R, and its messages are `throwInOp`, `returnFail`, `returnFailAndDeclare`, `callUnreachable` in the form "what is wrong. Fix: how"

Unit tests are generated from this BDD description.
*/

import { describe, expect, it } from '@rstest/core';
import { Linter } from 'eslint';
import type { ESLint } from 'eslint';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { plugin } from '../../src/presets.ts';
import { rules } from '../../src/rules/index.ts';

// The rule has no autofix (`output: null`): the fixes are the editor suggestions `returnFail`, `returnFailAndDeclare` and `callUnreachable`,
// whose outputs are checked per report. Syntax only, so there is no typed table. The spec reads the rule from the
// registry, so a missing registration fails here.
const lines = (...rows: string[]): string => rows.join('\n');

/** Expected `throwInOp` report of the class `name` at a 1-based position, with the `returnFail` suggestion. */
function thrown(line: number, column: number, name: string, output: string): ExpectedReport {
  return {
    messageId: 'throwInOp',
    data: { name },
    line,
    column,
    suggestions: [{ messageId: 'returnFail', output }],
  };
}

/** The plugin rule of `name`; a missing one fails loudly at load. */
function pluginRule(name: string): NonNullable<(typeof plugin.rules)[string]> {
  const found = plugin.rules[name];
  if (found === undefined) throw new Error(`rule ${name} is not registered`);
  return found;
}

const registered = rules['no-throw-in-op'];
const rule = pluginRule('no-throw-in-op');

/** Expected `throwInOp` report with no suggestion offered. */
function plain(line: number, column: number, name: string): ExpectedReport {
  return {
    messageId: 'throwInOp',
    data: { name },
    line,
    column,
    suggestions: [],
  };
}

/** Expected `throwInOp` report whose only suggestion is `callUnreachable`. */
function unreachableReport(line: number, column: number, output: string): ExpectedReport {
  return {
    messageId: 'throwInOp',
    data: { name: 'Error' },
    line,
    column,
    suggestions: [{ messageId: 'callUnreachable', output }],
  };
}

const valid: ValidCase[] = [
  {
    name: '[no-throw-in-op] valid, the output of callUnreachable is accepted (idempotent)',
    code: lines(
      "import { op, unreachable } from '@better-effect/core';",
      'export const check = op()(async () => {',
      "  return unreachable('cannot happen');",
      '});',
    ),
  },
  {
    name: '[no-throw-in-op] valid, a throw inside a nested function of an op is not judged',
    code: lines(
      "import { op } from '@better-effect/core';",
      'export const check = op()(async () => {',
      '  const guard = (n: number): number => {',
      "    if (n < 0) throw new Error('negative');",
      '    return n;',
      '  };',
      '  return guard(1);',
      '});',
    ),
  },
  {
    name: '[no-throw-in-op] valid, a Tagged class thrown in a plain function is not judged',
    code: lines(
      "import { Tagged, op } from '@better-effect/core';",
      "class NotFound extends Tagged('NotFound')<{ id: string }> {}",
      'export function guard(id: string): string {',
      "  if (id === '') {",
      '    throw new NotFound({ id });',
      '  }',
      '  return id;',
      '}',
    ),
  },
  {
    name: '[no-throw-in-op] valid, a rethrown caught value is not judged',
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
    name: '[no-throw-in-op] valid, a throw inside a nested callback or inside an `airlock` callback is not judged',
    code: lines(
      "import { Tagged, airlock, op } from '@better-effect/core';",
      "class NotFound extends Tagged('NotFound')<{ id: string }> {}",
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
    name: '[no-throw-in-op] valid, the output of returnFail is accepted (idempotent)',
    code: lines(
      "import { Tagged, op } from '@better-effect/core';",
      "class NotFound extends Tagged('NotFound')<{ id: string }> {}",
      'export const find = (id: string) => op<{ errors: NotFound }>()(async ({ fail }) => {',
      "  if (id === '') {",
      '    return fail(new NotFound({ id }));',
      '  }',
      '  return id;',
      '});',
    ),
  },
  {
    name: '[no-throw-in-op] valid, the output of returnFail with ctx.fail is accepted (idempotent)',
    code: lines(
      "import { Tagged, op } from '@better-effect/core';",
      "class NotFound extends Tagged('NotFound')<{ id: string }> {}",
      'export const gone = op<{ errors: NotFound }>()(async (ctx) => {',
      "  return ctx.fail(new NotFound({ id: 'a' }));",
      '});',
    ),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[no-throw-in-op] throw of a same-file Tagged class inside an op body: report and suggestion',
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
    name: '[no-throw-in-op] a class that extends a Tagged class of the same file is also judged',
    code: lines(
      "import { Tagged, op } from '@better-effect/core';",
      "class NotFound extends Tagged('NotFound')<{ id: string }> {}",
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
          "import { Tagged, op } from '@better-effect/core';",
          "class NotFound extends Tagged('NotFound')<{ id: string }> {}",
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
    name: '[no-throw-in-op] throw of a class from a module listed in `taggedModules` is reported',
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
    name: '[no-throw-in-op] a throw inside a `catch` block of the op body is judged',
    code: lines(
      "import { Tagged, op } from '@better-effect/core';",
      "class NotFound extends Tagged('NotFound')<{ id: string }> {}",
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
          "import { Tagged, op } from '@better-effect/core';",
          "class NotFound extends Tagged('NotFound')<{ id: string }> {}",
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
    name: '[no-throw-in-op] the suggestion adds `fail` to the context destructuring when it is missing',
    code: lines(
      "import { Tagged, op } from '@better-effect/core';",
      "class NotFound extends Tagged('NotFound')<{ id: string }> {}",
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
          "import { Tagged, op } from '@better-effect/core';",
          "class NotFound extends Tagged('NotFound')<{ id: string }> {}",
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
    name: '[no-throw-in-op] with no context parameter the suggestion introduces a destructured one',
    code: lines(
      "import { Tagged, op } from '@better-effect/core';",
      "class NotFound extends Tagged('NotFound')<{ id: string }> {}",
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
          "import { Tagged, op } from '@better-effect/core';",
          "class NotFound extends Tagged('NotFound')<{ id: string }> {}",
          'export const gone = op<{ errors: NotFound }>()(async ({ fail }) => {',
          "  return fail(new NotFound({ id: 'a' }));",
          '});',
        ),
      ),
    ],
    output: null,
  },
  {
    name: '[no-throw-in-op] with a context identifier the suggestion writes `ctx.fail`',
    code: lines(
      "import { Tagged, op } from '@better-effect/core';",
      "class NotFound extends Tagged('NotFound')<{ id: string }> {}",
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
          "import { Tagged, op } from '@better-effect/core';",
          "class NotFound extends Tagged('NotFound')<{ id: string }> {}",
          'export const gone = op<{ errors: NotFound }>()(async (ctx) => {',
          "  return ctx.fail(new NotFound({ id: 'a' }));",
          '});',
        ),
      ),
    ],
    output: null,
  },
];

const extraInvalid: InvalidCase[] = [
  {
    name: '[no-throw-in-op] an imported class that is not listed is reported without a suggestion',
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
    errors: [plain(5, 5, 'Gone')],
    output: null,
  },
  {
    name: '[no-throw-in-op] throw new Error with text is reported and callUnreachable returns unreachable',
    code: lines(
      "import { op, unreachable } from '@better-effect/core';",
      'export const check = op()(async () => {',
      "  throw new Error('cannot happen');",
      '});',
    ),
    errors: [
      unreachableReport(
        3,
        3,
        lines(
          "import { op, unreachable } from '@better-effect/core';",
          'export const check = op()(async () => {',
          "  return unreachable('cannot happen');",
          '});',
        ),
      ),
    ],
    output: null,
  },
  {
    name: '[no-throw-in-op] callUnreachable adds unreachable to the core import',
    code: lines(
      "import { op } from '@better-effect/core';",
      'export const check = op()(async () => {',
      "  throw new Error('cannot happen');",
      '});',
    ),
    errors: [
      unreachableReport(
        3,
        3,
        lines(
          "import { op, unreachable } from '@better-effect/core';",
          'export const check = op()(async () => {',
          "  return unreachable('cannot happen');",
          '});',
        ),
      ),
    ],
    output: null,
  },
  {
    name: '[no-throw-in-op] throw new Error with no text gives return unreachable()',
    code: lines(
      "import { op, unreachable } from '@better-effect/core';",
      'export const check = op()(async () => {',
      '  throw new Error();',
      '});',
    ),
    errors: [
      unreachableReport(
        3,
        3,
        lines(
          "import { op, unreachable } from '@better-effect/core';",
          'export const check = op()(async () => {',
          '  return unreachable();',
          '});',
        ),
      ),
    ],
    output: null,
  },
  {
    name: '[no-throw-in-op] new Error with a second argument is reported without callUnreachable',
    code: lines(
      "import { op, unreachable } from '@better-effect/core';",
      'declare const cause: unknown;',
      'export const check = op()(async () => {',
      "  throw new Error('x', { cause });",
      '});',
    ),
    errors: [plain(4, 3, 'Error')],
    output: null,
  },
  {
    name: '[no-throw-in-op] a thrown non-Tagged class is reported without a suggestion',
    code: lines(
      "import { op } from '@better-effect/core';",
      'class Programmer extends Error {}',
      'export const check = op()(async () => {',
      "  throw new Programmer('bug');",
      '});',
    ),
    errors: [plain(4, 3, 'Programmer')],
    output: null,
  },
  {
    name: '[no-throw-in-op] a throw of a value that is not a new expression is reported',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function makeError(): Error;',
      'export const check = op()(async () => {',
      '  throw makeError();',
      '});',
    ),
    errors: [plain(4, 3, 'value')],
    output: null,
  },
  {
    name: '[no-throw-in-op] throwing an identifier that is not the enclosing catch parameter is reported',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function risky(): Promise<number>;',
      'declare const other: Error;',
      'export const main = op()(async () => {',
      '  try {',
      '    return await risky();',
      '  } catch (e) {',
      '    throw other;',
      '  }',
      '});',
    ),
    errors: [plain(8, 5, 'value')],
    output: null,
  },
];

describe('[no-throw-in-op] registry', () => {
  it('[no-throw-in-op] the rule is registered under its decided name', () => {
    expect(registered).toBeDefined();
  });

  it('[no-throw-in-op] the old name is not registered', () => {
    expect(plugin.rules['no-throw-failure']).toBeUndefined();
  });

  it('[no-throw-in-op] a config that names the old id finds no rule (exceptional)', () => {
    const config: Linter.Config[] = [
      {
        plugins: { '@better-effect': plugin as unknown as ESLint.Plugin },
        rules: { '@better-effect/no-throw-failure': 'error' },
      },
    ];
    expect(() => new Linter().verify('export const a = 1;', config)).toThrow(/no-throw-failure/);
  });
});

/** Expected `throwInOp` report whose only suggestion also declares the class in the op spec. */
function declared(line: number, column: number, name: string, output: string): ExpectedReport {
  return {
    messageId: 'throwInOp',
    data: { name },
    line,
    column,
    suggestions: [{ messageId: 'returnFailAndDeclare', output }],
  };
}

/** One op with one throw: its lines as written, and after its suggestion. */
interface Throwing {
  readonly before: readonly string[];
  readonly after: readonly string[];
}

type Swap = readonly [from: string, to: string];

/** What a suggestion makes of an op: the throw returned through `access`, plus the other rewrites. */
function rewrite(before: readonly string[], access: string, ...swaps: readonly Swap[]): Throwing {
  const returned = before.map((row) => row.replace(/throw (new .*);/, `return ${access}($1);`));
  const after = swaps.reduce((rows, [from, to]) => {
    const at = rows.findIndex((row) => row.includes(from));
    if (at < 0) throw new Error(`no line holds ${from}`);
    return rows.map((row, index) => (index === at ? row.replace(from, to) : row));
  }, returned);
  return { before, after };
}

/** `export const <name> = <head>(async <params> => {` around a single throw. */
function throwingOp(head: string, params = '()', failure = 'NotFound({ id })'): readonly string[] {
  const name = head.slice(head.lastIndexOf("('") + 2, -2);
  return [`export const ${name} = ${head}(async ${params} => {`, `  throw new ${failure};`, '});'];
}

/** An op whose body has these lines before it throws. */
function throwingAfter(
  head: string,
  params: string,
  ...body: readonly string[]
): readonly string[] {
  const [open = '', throwRow = '', close = ''] = throwingOp(head, params);
  return [open, ...body, throwRow, close];
}

/** The rewrite of an empty parameter list. */
const ADD_FAIL: Swap = ['async ()', 'async ({ fail })'];

/** The rewrite of the builder that declares `errors` in a spec it did not have. */
const addSpec = (name: string): Swap => [`op('${name}')`, `op<{ errors: NotFound }>('${name}')`];

/** An empty-parameter op as `returnFail` rewrites it: the spec stays as written. */
const kept = (head: string, failure?: string): Throwing =>
  rewrite(throwingOp(head, '()', failure), 'fail', ADD_FAIL);

/** An empty-parameter op whose spec the suggestion also extends. */
const extended = (from: string, to: string): Throwing =>
  rewrite(throwingOp(from), 'fail', [from, to], ADD_FAIL);

/** An op that throws inside a block whose local `name` hides the failure access of the body. */
function shadowed(
  op: string,
  params: string,
  name: string,
  value: string,
  access: string,
): Throwing {
  return rewrite(
    [
      `export const ${op} = op<{ errors: Gone }>('${op}')(async ${params} => {`,
      `  void ${name};`,
      '  {',
      `    const ${name} = ${value};`,
      '    throw new NotFound({ id });',
      '  }',
      '});',
    ],
    access,
  );
}

/** A file of ops: each report suggests the rewrite of its own op and leaves the others as written. */
function throwingOps(
  prelude: readonly string[],
  ops: readonly Throwing[],
  report: typeof thrown,
): Pick<InvalidCase, 'code' | 'errors' | 'output'> {
  const written = (changed?: number): string =>
    lines(...prelude, ...ops.flatMap((one, at) => (at === changed ? one.after : one.before)));
  const code = written();
  const rows = code.split('\n');
  let from = prelude.length;
  const errors = ops.map((one, at) => {
    const row = rows.findIndex((text, index) => index >= from && text.includes('throw new '));
    from += one.before.length;
    const text = rows[row] ?? '';
    const name = /throw new (\w+)/.exec(text)?.[1] ?? '';
    return report(row + 1, text.indexOf('throw new ') + 1, name, written(at));
  });
  return { code, errors, output: null };
}

const CLASSES: readonly string[] = [
  "import { NamedError, op } from '@better-effect/core';",
  "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
  "class Gone extends NamedError('Gone')<{ id: string }> {}",
  'declare const id: string;',
];
const WITH_LOCAL: readonly string[] = [
  ...CLASSES,
  'declare const local: { fail(code: number): never };',
];
const WITH_FAIL: readonly string[] = [...CLASSES, "const fail = (): string => 'missing';"];

/** Cases where the suggestion declares the class; each fails until the rule can. */
const declaring: InvalidCase[] = [
  {
    name: '[no-throw-in-op][DL-119] an op without a spec gets one',
    ...throwingOps(
      CLASSES,
      [rewrite(throwingOp("op('find')"), 'fail', addSpec('find'), ADD_FAIL)],
      declared,
    ),
  },
  {
    name: '[no-throw-in-op][DL-119] a spec without an errors member gets one',
    ...throwingOps(
      [...CLASSES, 'interface Db { get(): string }'],
      [
        extended(
          "op<{ deps: { db: Db } }>('find')",
          "op<{ errors: NotFound; deps: { db: Db } }>('find')",
        ),
      ],
      declared,
    ),
  },
  {
    name: '[no-throw-in-op][DL-119] the class joins a union, also behind an inferred context parameter',
    ...throwingOps(
      [...CLASSES, "class Lost extends NamedError('Lost')<{ id: string }> {}"],
      [
        extended(
          "op<{ errors: Gone | Lost }>('find')",
          "op<{ errors: Gone | Lost | NotFound }>('find')",
        ),
        rewrite(throwingOp("op<{ errors: Gone }>('l')", '(ctx)'), 'ctx.fail', [
          'errors: Gone',
          'errors: Gone | NotFound',
        ]),
      ],
      declared,
    ),
  },
  {
    name: '[no-throw-in-op][DL-119] a comment or a nested type argument is not a declaration',
    ...throwingOps(
      [...CLASSES, 'type Wrapper<T> = { inner: T };'],
      [
        extended(
          "op<{ errors: Gone /* NotFound */ }>('a')",
          "op<{ errors: Gone | NotFound /* NotFound */ }>('a')",
        ),
        extended(
          "op<{ errors: Wrapper<NotFound> }>('b')",
          "op<{ errors: Wrapper<NotFound> | NotFound }>('b')",
        ),
      ],
      declared,
    ),
  },
  {
    name: '[no-throw-in-op][DL-119] a quoted errors key is extended',
    ...throwingOps(
      CLASSES,
      [extended("op<{ 'errors': Gone }>('find')", "op<{ 'errors': Gone | NotFound }>('find')")],
      declared,
    ),
  },
  {
    name: '[no-throw-in-op][DL-119] an outside fail that the body never reads does not block the declaration',
    ...throwingOps(
      [...WITH_FAIL, 'export const missing = fail();'],
      [
        rewrite(throwingOp("op('t')"), 'fail', addSpec('t'), ADD_FAIL),
        rewrite(
          throwingAfter(
            "op('u')",
            '()',
            '  const own = (fail: string): string => fail;',
            '  void own({ fail: id }.fail);',
          ),
          'fail',
          addSpec('u'),
          ADD_FAIL,
        ),
      ],
      declared,
    ),
  },
];

/** Cases the rule must keep as `returnFail`: they guard that nothing unproven is declared. */
const keeping: InvalidCase[] = [
  {
    name: '[no-throw-in-op][DL-119][regression] a declared class is not declared twice',
    ...throwingOps(
      CLASSES,
      [
        kept("op<{ errors: Gone | NotFound }>('a')"),
        kept("op<{ errors: (Gone | NotFound) }>('b')"),
      ],
      thrown,
    ),
  },
  {
    name: '[no-throw-in-op][DL-119][regression] a named spec type and an intersection are not edited',
    ...throwingOps(
      [...CLASSES, 'type FindSpec = { errors: Gone };', 'type Extra = { deps: object };'],
      [kept("op<FindSpec>('a')"), kept("op<{ errors: Gone } & Extra>('b')")],
      thrown,
    ),
  },
  {
    name: '[no-throw-in-op][DL-119][regression] an optional errors member and a computed key are not edited',
    ...throwingOps(
      CLASSES,
      [kept("op<{ errors?: Gone }>('c')"), kept("op<{ ['errors']: Gone }>('d')")],
      thrown,
    ),
  },
  {
    name: '[no-throw-in-op][DL-119][regression] an index signature and a method signature are not edited',
    ...throwingOps(
      CLASSES,
      [kept("op<{ [key: string]: unknown }>('e')"), kept("op<{ errors(): Gone }>('f')")],
      thrown,
    ),
  },
  {
    name: '[no-throw-in-op][DL-119][regression] an annotated context parameter keeps returnFail',
    ...throwingOps(
      [...CLASSES, "import type { OpContext } from '@better-effect/core';"],
      [
        rewrite(throwingOp("op<{ errors: Gone }>('k')", '(ctx: OpContext<Gone, {}>)'), 'ctx.fail'),
        rewrite(throwingOp("op<{ errors: Gone }>('m')", '({ fail }: OpContext<Gone, {}>)'), 'fail'),
      ],
      thrown,
    ),
  },
  {
    name: '[no-throw-in-op][DL-119][regression] a failure access shadowed at the throw keeps returnFail',
    ...throwingOps(
      WITH_LOCAL,
      [
        shadowed('n', '(ctx)', 'ctx', 'local', 'ctx.fail'),
        shadowed('o', '({ fail })', 'fail', 'local.fail', 'fail'),
        rewrite(throwingAfter("op('q')", '()', '  const fail = local.fail;'), 'fail', ADD_FAIL),
      ],
      thrown,
    ),
  },
  {
    name: '[no-throw-in-op][DL-119][regression] a generic class and a listed module class are not declared',
    ...throwingOps(
      [
        ...CLASSES,
        "import { Away } from './errors.ts';",
        "class Wrapped<T> extends NamedError('Wrapped')<{ value: T }> {}",
      ],
      [kept("op('w')", 'Wrapped({ value: id })'), kept("op('g')", 'Away({ id })')],
      thrown,
    ),
    options: [{ taggedModules: ['./errors.ts'] }],
  },
  {
    name: '[no-throw-in-op][DL-119][regression] a class name bound nearer than the top-level class is not declared',
    ...throwingOps(
      CLASSES,
      [
        rewrite(
          [
            'export function make(NotFound: typeof Gone) {',
            "  return op('g')(async () => {",
            '    throw new NotFound({ id });',
            '  });',
            '}',
          ],
          'fail',
          ADD_FAIL,
        ),
        rewrite(
          throwingAfter(
            "op('h')",
            '()',
            "  class NotFound extends NamedError('NotFound')<{ id: string }> {}",
          ),
          'fail',
          ADD_FAIL,
        ),
      ],
      thrown,
    ),
  },
  {
    name: '[no-throw-in-op][DL-119][regression] a class name bound as a type parameter is not declared',
    ...throwingOps(
      CLASSES,
      [
        rewrite(
          [
            'export function typed<NotFound>() {',
            "  return op('i')(async () => {",
            '    throw new NotFound({ id });',
            '  });',
            '}',
          ],
          'fail',
          ADD_FAIL,
        ),
      ],
      thrown,
    ),
  },
  {
    name: '[no-throw-in-op][DL-119][regression] a builder that is a parameter keeps returnFail',
    ...throwingOps(
      [...CLASSES, 'type LocalBuilder = (name: string) => (body: () => Promise<void>) => void;'],
      [
        rewrite(
          [
            'export function build(op: LocalBuilder) {',
            "  return op('j')(async () => {",
            '    throw new NotFound({ id });',
            '  });',
            '}',
          ],
          'fail',
          ADD_FAIL,
        ),
      ],
      thrown,
    ),
  },
  {
    name: '[no-throw-in-op][DL-119][regression] a fail parameter that would capture an outer fail is not declared',
    ...throwingOps(
      WITH_FAIL,
      [
        rewrite(throwingAfter("op('x')", '()', '  void fail();'), 'fail', ADD_FAIL),
        rewrite(throwingAfter("op('y')", '({ deps })', '  void deps;', '  void fail();'), 'fail', [
          '({ deps })',
          '({ deps, fail })',
        ]),
        rewrite(throwingAfter("op('z')", '()', '  void [id].map(() => fail());'), 'fail', ADD_FAIL),
      ],
      thrown,
    ),
  },
  {
    name: '[no-throw-in-op][DL-119][regression] a fail parameter that would capture a global fail is not declared',
    ...throwingOps(
      CLASSES,
      [rewrite(throwingAfter("op('v')", '()', '  void fail();'), 'fail', ADD_FAIL)],
      thrown,
    ),
  },
];

runRuleCases(
  'no-throw-in-op',
  rule,
  { valid, invalid: [...invalid, ...extraInvalid, ...declaring, ...keeping] },
  { hosts: ['eslint', 'oxlint'] },
);
