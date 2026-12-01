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
  Old name: the rule `no-throw-failure` stays as a deprecated alias (`RULE_ALIASES`); it judges the same way and adds one `renamedRule` report at 1:1 of the file ("old name; use `no-throw-in-op`").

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

  @DL-122 @fix:none
  Scenario: the old name is a deprecated alias
    Given the rule registered as `no-throw-failure` and a file with one thrown Tagged class in an op body
    Then it reports `renamedRule` at 1:1 and `throwInOp` for the throw
    And a file with no throw still gets the one `renamedRule` report

  @DL-122
  Scenario: the catalogue and registry
    Then the registry has `no-throw-in-op` (row id, `renamedFrom: 'no-throw-failure'`) and the alias `no-throw-failure` (an entry of `RULE_ALIASES`, built by `aliasRule`; its `renamedRule` message comes from the alias)
    And the row keeps severity error, needs syntax-subset, fix suggestion, letter R, and its messages are `throwInOp`, `returnFail`, `callUnreachable` in the form "what is wrong. Fix: how"

Unit tests are generated from this BDD description.
*/

import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { plugin } from '../../src/presets.ts';
import { rules } from '../../src/rules/index.ts';

// The rule has no autofix (`output: null`): the fixes are the editor suggestions `returnFail` and `callUnreachable`,
// whose outputs are checked per report. Syntax only, so there is no typed table. The spec reads the rule from the
// registry: before the rename `no-throw-in-op` is not registered, and the old rule object stands in, so the missing
// registration and the new behaviour are what fail (not a missing module).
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
const alias = pluginRule('no-throw-failure');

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

const aliasValid: ValidCase[] = [];
const aliasInvalid: InvalidCase[] = [
  {
    name: '[no-throw-failure] the old name reports renamedRule once per file and judges like the new rule',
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
      { messageId: 'renamedRule', line: 1, column: 1 },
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
    name: '[no-throw-failure] the old name still reports renamedRule in a file with no throw',
    code: lines(
      "import { op } from '@better-effect/core';",
      'export const fine = op()(async () => 1);',
    ),
    errors: [{ messageId: 'renamedRule', line: 1, column: 1 }],
    output: null,
  },
];

describe('[no-throw-in-op] registry', () => {
  it('[no-throw-in-op] the rule is registered under its decided name', () => {
    expect(registered).toBeDefined();
  });

  it('[no-throw-in-op] the old name stays registered as a deprecated alias', () => {
    expect(alias).toBeDefined();
  });
});

runRuleCases(
  'no-throw-in-op',
  rule,
  { valid, invalid: [...invalid, ...extraInvalid] },
  { hosts: ['eslint', 'oxlint'] },
);

runRuleCases(
  'no-throw-failure',
  alias,
  { valid: aliasValid, invalid: aliasInvalid },
  { hosts: ['eslint', 'oxlint'] },
);
