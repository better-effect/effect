/*
Feature: Syntax scan helpers (kit)
  As a rule author of no-signal-swallow and loop-checks-signal
  I want one scan of a subtree that skips nested functions, plus two small node readers
  So that both rules stop carrying identical copies

  Scenario: scan visits the root and its descendants in source order
    Given a block with two statements
    Then someOutsideFunctions visits the block first and then its statements in order

  Scenario: scan skips nested functions
    Given a loop whose body declares an arrow function containing a marker
    Then a visitor that looks for the marker returns false

  Scenario: scan stops at the first match
    Given a visitor that returns true on the second node
    Then someOutsideFunctions returns true and visits no further node

  Scenario: a function root is still visited itself
    Given the root is a function node
    Then the visitor sees the root, and only the root's own nested functions are skipped

  Scenario: member name
    Given a.b and a['b'] and a[b] and an identifier
    Then memberName is b for the first and undefined for the others

  Scenario: string literal check
    Given 'abort', "abort", 1 and an identifier named abort
    Then isStringLiteral(node, 'abort') is true for the first two only

Unit tests are generated from this BDD description.
*/
import { describe, expect, it } from '@rstest/core';
import type { NodeRecord } from '../../src/kit/ast.ts';
import { isStringLiteral, memberName, someOutsideFunctions } from '../../src/kit/scan.ts';
import { nodeOf, parse } from '../support/parse.ts';

function rootOf(code: string, type: string): NodeRecord {
  return nodeOf(parse(code), type) as unknown as NodeRecord;
}

function expressionOf(code: string): NodeRecord {
  const statement = nodeOf(parse(code), 'ExpressionStatement') as unknown as NodeRecord;
  return statement['expression'] as NodeRecord;
}

describe('someOutsideFunctions', () => {
  it('visits the root first and then its descendants in source order', () => {
    const seen: string[] = [];
    const found = someOutsideFunctions(rootOf('{ a; b; }', 'BlockStatement'), (node) => {
      seen.push(String(node['type']));
      return false;
    });
    expect(found).toBe(false);
    expect(seen[0]).toBe('BlockStatement');
    expect(seen.filter((type) => type === 'ExpressionStatement')).toHaveLength(2);
  });

  it('skips nested functions', () => {
    const root = rootOf('while (true) { const f = () => { marker; }; }', 'WhileStatement');
    const found = someOutsideFunctions(
      root,
      (node) => node['type'] === 'Identifier' && node['name'] === 'marker',
    );
    expect(found).toBe(false);
    const direct = rootOf('while (true) { marker; }', 'WhileStatement');
    expect(
      someOutsideFunctions(
        direct,
        (node) => node['type'] === 'Identifier' && node['name'] === 'marker',
      ),
    ).toBe(true);
  });

  it('stops at the first match', () => {
    let visits = 0;
    const found = someOutsideFunctions(rootOf('{ a; b; c; }', 'BlockStatement'), () => {
      visits += 1;
      return visits === 2;
    });
    expect(found).toBe(true);
    expect(visits).toBe(2);
  });

  it('visits a function root itself but skips functions nested below it (exceptional)', () => {
    const root = rootOf(
      'function outer() { marker; const g = () => { inner; }; }',
      'FunctionDeclaration',
    );
    const names: string[] = [];
    someOutsideFunctions(root, (node) => {
      if (node['type'] === 'Identifier') names.push(String(node['name']));
      return false;
    });
    expect(names).toContain('marker');
    expect(names).not.toContain('inner');
  });
});

describe('memberName', () => {
  it('is the property of a non-computed member', () => {
    expect(memberName(expressionOf('a.b;'))).toBe('b');
  });

  it('is undefined for computed members, identifiers and non-nodes', () => {
    expect(memberName(expressionOf("a['b'];"))).toBeUndefined();
    expect(memberName(expressionOf('a[b];'))).toBeUndefined();
    expect(memberName(expressionOf('a;'))).toBeUndefined();
    expect(memberName(undefined)).toBeUndefined();
    expect(memberName('b')).toBeUndefined();
  });
});

describe('isStringLiteral', () => {
  it('is true for a string literal with that text, in either quote style', () => {
    expect(isStringLiteral(expressionOf("'abort';"), 'abort')).toBe(true);
    expect(isStringLiteral(expressionOf('"abort";'), 'abort')).toBe(true);
  });

  it('is false for other text, numbers, identifiers and non-nodes', () => {
    expect(isStringLiteral(expressionOf("'other';"), 'abort')).toBe(false);
    expect(isStringLiteral(expressionOf('1;'), 'abort')).toBe(false);
    expect(isStringLiteral(expressionOf('abort;'), 'abort')).toBe(false);
    expect(isStringLiteral(null, 'abort')).toBe(false);
  });
});
