import assert from 'node:assert/strict';
import { describe, expect, it } from '@rstest/core';
import { asRecord, isRecord } from '../../src/kit/ast.ts';
import type { NodeRecord } from '../../src/kit/ast.ts';
import { isStringLiteral, memberName, someOutsideFunctions } from '../../src/kit/scan.ts';
import { nodeOf, parse } from '../support/parse.ts';

function rootOf(code: string, type: string): NodeRecord {
  return asRecord(nodeOf(parse(code), type));
}

function expressionOf(code: string): NodeRecord {
  const expression = asRecord(nodeOf(parse(code), 'ExpressionStatement'))['expression'];
  assert(isRecord(expression), 'the statement has no expression');
  return expression;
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
