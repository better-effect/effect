import assert from 'node:assert/strict';
import { describe, expect, it, rstest } from '@rstest/core';
import type { SourceCode } from '@oxlint/plugins';
import { asRecord, isNode } from '../../src/kit/ast.ts';
import type { NodeRecord } from '../../src/kit/ast.ts';
import { collectEffectBindings } from '../../src/kit/effect-bindings.ts';
import { failureStatementRange, isFailure } from '../../src/rules/migrate-gen/failure.ts';
import type { FailureScope, ReferencesOf } from '../../src/rules/migrate-gen/failure.ts';
import { nodeOf, parse } from '../support/parse.ts';
import type { Parsed } from '../support/parse.ts';

type DeclaredNode = Parameters<SourceCode['getDeclaredVariables']>[0];

function isDeclaredNode(value: unknown): value is DeclaredNode {
  return isNode(value);
}

const HEAD = "import { Effect } from 'effect';\nfunction* g() {\n";

function parseBody(body: string, head = HEAD): Parsed {
  return parse(`${head}${body}\n}\n`);
}

function recordOf(parsed: Parsed, type: string, text: string): NodeRecord {
  return asRecord(nodeOf(parsed, type, text));
}

function referencesOfParsed(parsed: Parsed): ReferencesOf {
  return (declarator) => {
    assert(isDeclaredNode(declarator), 'the declarator is no node');
    return parsed.sourceCode
      .getDeclaredVariables(declarator)
      .flatMap((variable) =>
        variable.references.map((reference) => asRecord(reference.identifier)),
      );
  };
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
    const statement: Record<string, unknown> = { type: 'ExpressionStatement', start, end };
    const y: NodeRecord = {
      type: 'YieldExpression',
      delegate: true,
      argument: { type: 'NewExpression' },
      parent: statement,
      start,
      end: end - 1,
    };
    statement['expression'] = y;
    expect(failureStatementRange(y, scopeOf(parsed))).toStrictEqual([start, end - 1]);
  });
});
