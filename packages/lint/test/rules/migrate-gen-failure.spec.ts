/*
Feature: migrate-gen finds the statement a failure `yield*` ends (T-1387)
  As the migrate-gen rule, which rewrites a failure `yield*` as `return fail(...)` in an op or `throw ...` in a sync function
  I want one helper that says whether an operand is a failure and which source range the rewrite replaces
  So that the rewrite covers the whole statement when the failure ends it, and falls back when dropping it would change meaning

  Background:
    Given a TypeScript source parsed by typescript-eslint, with parent links, inside `function* g() { ... }`
    And `Effect` is imported from `effect`
    And the scope reads names through the parsed source's declared variables, as the rule does

  @T-1387
  Scenario: failure operands (valid)
    Given `new Boom()`, `Effect.fail(new Boom())` and `fail(new Boom())` with `fail` imported from `effect/Effect`
    When isFailure is asked about each
    Then each is a failure

  @T-1387
  Scenario: operands that are not failures (invalid)
    Given `load()`, `Effect.succeed(1)`, `Effect.failSync(() => new Boom())`, `Effect.fail` called on a local `Effect`, an
      optional call `Effect.fail?.(new Boom())` and a bare name `boom`
    When isFailure is asked about each
    Then none is a failure

  @T-1387
  Scenario: values that are not nodes (exceptional)
    Given undefined, null, a string and a number
    When isFailure is asked about each
    Then none is a failure and nothing throws

  @T-1387
  Scenario: an expression statement, bare or in parentheses (valid)
    Given `yield* new Boom();`, `(yield* new Boom());`, `((yield* Effect.fail(new Boom())));` and `if (a) yield* new Boom();`
    When failureStatementRange is asked about the failure
    Then the range is the whole statement, parentheses included, without its semicolon

  @T-1387
  Scenario: a statement without a semicolon (valid)
    Given `yield* new Boom()` on the last line of the body, with no semicolon
    When failureStatementRange is asked about the failure
    Then the range ends where the statement ends

  @T-1387
  Scenario: the argument of a return (valid)
    Given `return yield* new Boom();` and `return (yield* new Boom());`
    When failureStatementRange is asked about the failure
    Then the range is the `return` statement without its semicolon

  @T-1387
  Scenario: an unread declarator (valid)
    Given `const e = yield* new Boom();` with `e` never read, a destructured `const { a } = yield* new Boom();`, and an
      unread `let e = ...` in a switch case
    When failureStatementRange is asked about the failure
    Then the range is the whole declaration without its semicolon

  @T-1387
  Scenario: a declarator whose name is read (invalid)
    Given `const e = yield* new Boom(); return e;` and `var e = yield* new Boom();` read by a function declaration
    When failureStatementRange is asked about the failure
    Then there is no range

  @T-1387
  Scenario: declarations that cannot be dropped as a whole (invalid)
    Given `const e = yield* new Boom(), f = 2;`, `for (const e = yield* new Boom(); ;) {}` and `if (a) var e = yield* new Boom();`
    When failureStatementRange is asked about the failure
    Then there is no range
    And the scope's references are never asked for, since the shape alone rules the declaration out

  @T-1387
  Scenario: a plain `=` to a name or a destructuring pattern (valid)
    Given `e = yield* new Boom();`, `({ a } = yield* new Boom());` and `[a] = yield* Effect.fail(new Boom());`
    When failureStatementRange is asked about the failure
    Then the range is the whole assignment statement without its semicolon

  @T-1387
  Scenario: assignments that cannot be dropped (invalid)
    Given a member target `obj.e = yield* new Boom();`, a chained `e = f = yield* new Boom();`, a compound
      `e ??= yield* new Boom();`, an assignment inside a call `h(e = yield* new Boom());` and a cast target
      `(e as Boom) = yield* new Boom();`
    When failureStatementRange is asked about the failure
    Then there is no range

  @T-1387
  Scenario: failures in other positions or other yields (invalid)
    Given `h(yield* new Boom());`, `const x = 1 + (yield* new Boom());`, `yield* new Boom(), h();` and
      `(yield* new Boom()) as never;`
    When failureStatementRange is asked about the failure
    Then there is no range
    Given `yield* load();`, whose operand is no failure
    Then there is no range either

  @T-1387
  Scenario: another yield in the statement (exceptional)
    Given `const e = yield* new Boom(yield* a);`, where the other yield sits inside the failure operand
    When failureStatementRange is asked about the outer failure
    Then the range is the whole declaration
    Given `const { a = yield* b } = yield* new Boom();` and `({ a = yield* b } = yield* new Boom());`
    When failureStatementRange is asked about the failure
    Then there is no range, because the other yield sits in the pattern

  @T-1387
  Scenario: hand-made and unusual nodes (exceptional)
    Given a `yield` with no argument, and a failure `yield*` record with no parent
    When failureStatementRange is asked about it
    Then there is no range and nothing throws
    Given a host that gives `start` and `end` instead of `range`
    When failureStatementRange is asked about an expression statement failure
    Then the range is read from `start` and `end`

Unit tests are generated from this BDD description.
*/
import { describe, expect, it, rstest } from '@rstest/core';
import type { SourceCode } from '@oxlint/plugins';
import type { NodeRecord } from '../../src/kit/ast.ts';
import { collectEffectBindings } from '../../src/kit/effect-bindings.ts';
import { failureStatementRange, isFailure } from '../../src/rules/migrate-gen/failure.ts';
import type { FailureScope, ReferencesOf } from '../../src/rules/migrate-gen/failure.ts';
import { nodeOf, parse } from '../support/parse.ts';
import type { Parsed } from '../support/parse.ts';

type DeclaredNode = Parameters<SourceCode['getDeclaredVariables']>[0];

const HEAD = "import { Effect } from 'effect';\nfunction* g() {\n";

function parseBody(body: string, head = HEAD): Parsed {
  return parse(`${head}${body}\n}\n`);
}

function recordOf(parsed: Parsed, type: string, text: string): NodeRecord {
  return nodeOf(parsed, type, text) as unknown as NodeRecord;
}

/** Reads the identifiers referring to a declarator's names, the way the rule does. */
function referencesOfParsed(parsed: Parsed): ReferencesOf {
  return (declarator) =>
    parsed.sourceCode
      .getDeclaredVariables(declarator as unknown as DeclaredNode)
      .flatMap((variable) =>
        variable.references.map((reference) => reference.identifier as unknown as NodeRecord),
      );
}

function scopeOf(
  parsed: Parsed,
  referencesOf: ReferencesOf = referencesOfParsed(parsed),
): FailureScope {
  return {
    sourceCode: parsed.sourceCode,
    bindings: collectEffectBindings(parsed.program),
    referencesOf,
  };
}

/** The source text `failureStatementRange` replaces for the yield whose text is `yieldText`, or undefined. */
function replaced(body: string, yieldText = 'yield* new Boom()'): string | undefined {
  const parsed = parseBody(body);
  const range = failureStatementRange(
    recordOf(parsed, 'YieldExpression', yieldText),
    scopeOf(parsed),
  );
  return range === undefined ? undefined : parsed.text.slice(range[0], range[1]);
}

function operandOf(parsed: Parsed, yieldText: string): unknown {
  return recordOf(parsed, 'YieldExpression', yieldText)['argument'];
}

describe('isFailure', () => {
  it('accepts `new X()`, `Effect.fail(...)` and a `fail` imported from effect/Effect', () => {
    const parsed = parseBody(
      'yield* new Boom();\nyield* Effect.fail(new Boom());\nyield* fail(new Boom());',
      "import { Effect } from 'effect';\nimport { fail } from 'effect/Effect';\nfunction* g() {\n",
    );
    const bindings = collectEffectBindings(parsed.program);
    expect(isFailure(operandOf(parsed, 'yield* new Boom()'), bindings)).toBe(true);
    expect(isFailure(operandOf(parsed, 'yield* Effect.fail(new Boom())'), bindings)).toBe(true);
    expect(isFailure(operandOf(parsed, 'yield* fail(new Boom())'), bindings)).toBe(true);
  });

  it('rejects calls that are not Effect.fail and operands that are not calls', () => {
    const parsed = parseBody(
      [
        'yield* load();',
        'yield* Effect.succeed(1);',
        'yield* Effect.failSync(() => new Boom());',
        'yield* Effect.fail?.(new Boom());',
        'yield* boom;',
      ].join('\n'),
    );
    const bindings = collectEffectBindings(parsed.program);
    for (const text of [
      'yield* load()',
      'yield* Effect.succeed(1)',
      'yield* Effect.failSync(() => new Boom())',
      'yield* Effect.fail?.(new Boom())',
      'yield* boom',
    ]) {
      expect(isFailure(operandOf(parsed, text), bindings)).toBe(false);
    }
  });

  it('rejects `Effect.fail` on a local `Effect` that is no effect import', () => {
    const parsed = parseBody(
      'yield* Effect.fail(new Boom());',
      'const Effect = { fail: (e: unknown) => e };\nfunction* g() {\n',
    );
    const bindings = collectEffectBindings(parsed.program);
    expect(isFailure(operandOf(parsed, 'yield* Effect.fail(new Boom())'), bindings)).toBe(false);
  });

  it('gives false for values that are not nodes, without throwing', () => {
    const bindings = new Map();
    for (const value of [undefined, null, 'new Boom()', 7]) {
      expect(isFailure(value, bindings)).toBe(false);
    }
  });
});

describe('failureStatementRange: expression statements and returns', () => {
  it('covers a bare or parenthesised expression statement, without its semicolon', () => {
    expect(replaced('yield* new Boom();')).toBe('yield* new Boom()');
    expect(replaced('(yield* new Boom());')).toBe('(yield* new Boom())');
    expect(replaced('((yield* Effect.fail(new Boom())));', 'yield* Effect.fail(new Boom())')).toBe(
      '((yield* Effect.fail(new Boom())))',
    );
    expect(replaced('if (a) yield* new Boom();')).toBe('yield* new Boom()');
  });

  it('ends where the statement ends when it has no semicolon', () => {
    expect(replaced('h();\nyield* new Boom()')).toBe('yield* new Boom()');
  });

  it('covers a return of the failure, without its semicolon', () => {
    expect(replaced('return yield* new Boom();')).toBe('return yield* new Boom()');
    expect(replaced('return (yield* new Boom());')).toBe('return (yield* new Boom())');
  });
});

describe('failureStatementRange: declarators', () => {
  it('covers an unread declaration in a block or a switch case', () => {
    expect(replaced('if (!ok) {\n  const e = yield* new Boom();\n}')).toBe(
      'const e = yield* new Boom()',
    );
    expect(replaced('const { a } = yield* new Boom();')).toBe('const { a } = yield* new Boom()');
    expect(replaced('switch (k) {\n  case 1:\n    let e = yield* new Boom();\n}')).toBe(
      'let e = yield* new Boom()',
    );
  });

  it('gives no range when a declared name is read', () => {
    expect(replaced('const e = yield* new Boom();\nreturn e;')).toBeUndefined();
    expect(replaced('var e = yield* new Boom();\nfunction h() {\n  return e;\n}')).toBeUndefined();
  });

  it('gives no range for several declarators, a for initializer or a declaration outside a statement list', () => {
    for (const body of [
      'const e = yield* new Boom(), f = 2;',
      'for (const e = yield* new Boom(); ; ) {}',
      'if (a) var e = yield* new Boom();',
    ]) {
      const parsed = parseBody(body);
      const referencesOf = rstest.fn<ReferencesOf>(() => []);
      const y = recordOf(parsed, 'YieldExpression', 'yield* new Boom()');
      expect(failureStatementRange(y, scopeOf(parsed, referencesOf))).toBeUndefined();
      expect(referencesOf).not.toHaveBeenCalled();
    }
  });

  it('asks the scope for the references of the declarator itself', () => {
    const parsed = parseBody('const e = yield* new Boom();');
    const referencesOf = rstest.fn<ReferencesOf>(() => []);
    const y = recordOf(parsed, 'YieldExpression', 'yield* new Boom()');
    expect(failureStatementRange(y, scopeOf(parsed, referencesOf))).toBeDefined();
    expect(referencesOf).toHaveBeenCalledTimes(1);
    expect(referencesOf.mock.calls[0]?.[0]).toBe(
      recordOf(parsed, 'VariableDeclarator', 'e = yield* new Boom()'),
    );
  });
});

describe('failureStatementRange: assignments', () => {
  it('covers a plain `=` to a name or a destructuring pattern', () => {
    expect(replaced('let e;\ne = yield* new Boom();')).toBe('e = yield* new Boom()');
    expect(replaced('let a;\n({ a } = yield* new Boom());')).toBe('({ a } = yield* new Boom())');
    expect(
      replaced('let a;\n[a] = yield* Effect.fail(new Boom());', 'yield* Effect.fail(new Boom())'),
    ).toBe('[a] = yield* Effect.fail(new Boom())');
  });

  it('gives no range for a member, chained, compound, nested or cast assignment', () => {
    for (const body of [
      'obj.e = yield* new Boom();',
      'e = f = yield* new Boom();',
      'e ??= yield* new Boom();',
      'h(e = yield* new Boom());',
      '(e as Boom) = yield* new Boom();',
    ]) {
      expect(replaced(body)).toBeUndefined();
    }
  });
});

describe('failureStatementRange: other positions and other yields', () => {
  it('gives no range for a failure inside a larger expression', () => {
    for (const body of [
      'h(yield* new Boom());',
      'const x = 1 + (yield* new Boom());',
      'yield* new Boom(), h();',
      '(yield* new Boom()) as never;',
    ]) {
      expect(replaced(body)).toBeUndefined();
    }
  });

  it('gives no range when the operand is no failure', () => {
    expect(replaced('yield* load();', 'yield* load()')).toBeUndefined();
  });

  it('keeps the range when the other yield sits inside the failure operand', () => {
    expect(replaced('const e = yield* new Boom(yield* a);', 'yield* new Boom(yield* a)')).toBe(
      'const e = yield* new Boom(yield* a)',
    );
  });

  it('gives no range when another yield sits in the pattern', () => {
    expect(replaced('const { a = yield* b } = yield* new Boom();')).toBeUndefined();
    expect(replaced('let a;\n({ a = yield* b } = yield* new Boom());')).toBeUndefined();
  });
});

describe('failureStatementRange: hand-made and unusual nodes', () => {
  it('gives no range for a yield without an argument, without throwing', () => {
    const parsed = parseBody('yield;');
    const y = recordOf(parsed, 'YieldExpression', 'yield');
    expect(failureStatementRange(y, scopeOf(parsed))).toBeUndefined();
  });

  it('gives no range for a failure yield with no parent', () => {
    const parsed = parseBody('');
    const y: NodeRecord = {
      type: 'YieldExpression',
      delegate: true,
      argument: { type: 'NewExpression' },
    };
    expect(failureStatementRange(y, scopeOf(parsed))).toBeUndefined();
  });

  it('reads offsets from `start` and `end` when the host gives no `range`', () => {
    const parsed = parseBody('yield* new Boom();');
    const text = parsed.text;
    const start = text.indexOf('yield*');
    const end = text.indexOf(';', start) + 1;
    const statement: { [key: string]: unknown } = { type: 'ExpressionStatement', start, end };
    const y: NodeRecord = {
      type: 'YieldExpression',
      delegate: true,
      argument: { type: 'NewExpression' },
      parent: statement,
      start,
      end: end - 1,
    };
    statement['expression'] = y;
    expect(failureStatementRange(y, scopeOf(parsed))).toEqual([start, end - 1]);
  });
});
