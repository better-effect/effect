/*
Feature: Statement hoisting and fresh names
  As a migration rule author
  I want to find the statement before which a helper declaration can be inserted
  So that an awaited call inside an expression can be split into a declaration and its use

  Scenario: declaration statements are hoistable
    Given const x = await f(y)
    Then the hoist target is the declaration statement

  Scenario: return statements are hoistable
    Given return await f()
    Then the hoist target is the return statement

  Scenario: expression statements in a braced block are hoistable
    Given await f() as a statement inside braces
    Then the hoist target is that statement

  Scenario: branches without braces cannot be split
    Given if (c) await f() without a block
    Then there is no hoist target and the caller must fall back

  Scenario: expression operands cannot be split
    Given await f() inside a conditional or logical operand
    Then there is no hoist target

  Scenario: arrow expression bodies cannot be split
    Given an arrow function whose body is the expression await f()
    Then there is no hoist target and the caller converts it to a block

  Scenario: class field initialisers cannot be split
    Given a class field initialiser that calls f()
    Then there is no hoist target

  Scenario: fresh names avoid every visible binding
    Given a base name r
    Then the result is r when it is free
    And r1 when r is bound in the scope, r2 when r and r1 are bound anywhere in the scope chain

Unit tests are generated from this BDD description.
*/
import { describe, expect, it } from '@rstest/core';
import { freshName, hoistableStatement } from '../../src/kit/hoist.ts';
import { nodeOf, parse } from '../support/parse.ts';

function hoistedText(source: string, type: string, text?: string): string | undefined {
  const parsed = parse(source);
  const target = hoistableStatement(nodeOf(parsed, type, text));
  return target === undefined ? undefined : parsed.sourceCode.getText(target.statement);
}

describe('hoistableStatement', () => {
  it('[kit-phase3] finds the declaration statement of const x = await f(y)', () => {
    const source = 'async function g() { const x = await f(y); return x; }';
    expect(hoistedText(source, 'AwaitExpression')).toBe('const x = await f(y);');
  });

  it('[kit-phase3] finds the return statement of return await f()', () => {
    const source = 'async function g() { return await f(); }';
    expect(hoistedText(source, 'AwaitExpression')).toBe('return await f();');
  });

  it('[kit-phase3] finds an expression statement inside a braced branch', () => {
    const source = 'async function g(c) { if (c) { await f(); } }';
    expect(hoistedText(source, 'AwaitExpression')).toBe('await f();');
  });

  it('[kit-phase3] finds a declaration at the top level of the program', () => {
    expect(hoistedText('const x = await f(y);', 'AwaitExpression')).toBe('const x = await f(y);');
  });

  it('[kit-phase3] gives nothing for if (c) await f() without a block', () => {
    const source = 'async function g(c) { if (c) await f(); }';
    expect(hoistedText(source, 'AwaitExpression')).toBeUndefined();
  });

  it('[kit-phase3] gives nothing inside a conditional operand', () => {
    const source = 'async function g(a, b) { return a ? await f() : b; }';
    expect(hoistedText(source, 'AwaitExpression')).toBeUndefined();
  });

  it('[kit-phase3] gives nothing inside a logical operand', () => {
    const source = 'async function g(a) { return a && await f(); }';
    expect(hoistedText(source, 'AwaitExpression')).toBeUndefined();
  });

  it('[kit-phase3] gives nothing for an arrow expression body', () => {
    const source = 'const h = async () => await f();';
    expect(hoistedText(source, 'AwaitExpression')).toBeUndefined();
  });

  it('[kit-phase3] gives nothing inside a class field initialiser', () => {
    const source = 'class A { x = f(); }';
    expect(hoistedText(source, 'CallExpression', 'f()')).toBeUndefined();
  });

  it('[kit-phase3] reports the position as before', () => {
    const parsed = parse('async function g() { const x = await f(y); }');
    const target = hoistableStatement(nodeOf(parsed, 'AwaitExpression'));
    expect(target?.position).toBe('before');
  });
});

describe('freshName', () => {
  it('[kit-phase3] returns the base when it is free', () => {
    const parsed = parse('function f() { const other = 1; return other; }');
    expect(freshName(parsed.scopeOf(nodeOf(parsed, 'FunctionDeclaration')), 'r')).toBe('r');
  });

  it('[kit-phase3] appends 1 when the base is bound in the scope', () => {
    const parsed = parse('function f() { const r = 1; return r; }');
    expect(freshName(parsed.scopeOf(nodeOf(parsed, 'FunctionDeclaration')), 'r')).toBe('r1');
  });

  it('[kit-phase3] counts on past names bound in enclosing scopes', () => {
    const source = 'const r = 0; const r1 = 1; function f() { const inner = 2; return inner; }';
    const parsed = parse(source);
    expect(freshName(parsed.scopeOf(nodeOf(parsed, 'FunctionDeclaration')), 'r')).toBe('r2');
  });

  it('[kit-phase3] avoids imported names', () => {
    const parsed = parse("import { r } from 'elsewhere'; function f() { return 1; }");
    expect(freshName(parsed.scopeOf(nodeOf(parsed, 'FunctionDeclaration')), 'r')).toBe('r1');
  });
});
