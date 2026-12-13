import { describe, expect, it } from '@rstest/core';
import { asRecord, enclosing, firstOf, isRecord, programOf } from '../../src/kit/ast.ts';
import type { NodeRecord } from '../../src/kit/ast.ts';
import { nodeOf, parse } from '../support/parse.ts';

function isFunctionLike(node: NodeRecord): boolean {
  return node['type'] === 'ArrowFunctionExpression' || node['type'] === 'FunctionExpression';
}

describe('enclosing', () => {
  it('[LK-01] gives the nearest ancestor that passes the test', () => {
    const parsed = parse('const f = () => { const g = function () { use(x); }; };');
    const call = asRecord(nodeOf(parsed, 'CallExpression'));
    expect(enclosing(call, isFunctionLike)?.['type']).toBe('FunctionExpression');
    expect(enclosing(call, (node) => node['type'] === 'VariableDeclaration')).toBe(
      asRecord(nodeOf(parsed, 'VariableDeclaration', 'const g = function () { use(x); };')),
    );
  });

  it('[LK-02] never gives the node itself, even when it passes the test', () => {
    const parsed = parse('const f = () => 1;');
    const arrow = asRecord(nodeOf(parsed, 'ArrowFunctionExpression'));
    expect(enclosing(arrow, isFunctionLike)).toBeUndefined();
  });

  it('[LK-03] gives undefined when no ancestor passes, and for a node with no parent', () => {
    const parsed = parse('use(x);');
    expect(enclosing(asRecord(nodeOf(parsed, 'CallExpression')), isFunctionLike)).toBeUndefined();
    const detached: NodeRecord = { type: 'Identifier', name: 'x' };
    expect(enclosing(detached, () => true)).toBeUndefined();
    const brokenParent: NodeRecord = { type: 'Identifier', name: 'x', parent: 'not a node' };
    expect(enclosing(brokenParent, () => true)).toBeUndefined();
  });
});

describe('programOf', () => {
  it('[LK-04] gives the Program that holds a node, and the Program for itself', () => {
    const parsed = parse('function f() { return use(x); }');
    const program = asRecord(parsed.program);
    expect(programOf(asRecord(nodeOf(parsed, 'CallExpression')))).toBe(program);
    expect(programOf(program)).toBe(program);
  });

  it('[LK-05] gives undefined for a node that no Program holds', () => {
    const detached: NodeRecord = { type: 'Identifier', name: 'x' };
    expect(programOf(detached)).toBeUndefined();
    const orphan: NodeRecord = { type: 'Identifier', name: 'x', parent: detached };
    expect(programOf(orphan)).toBeUndefined();
  });
});

describe('firstOf', () => {
  it('[LK-06] gives the first item of a list', () => {
    const parsed = parse('use(a, b);');
    const call = asRecord(nodeOf(parsed, 'CallExpression'));
    const first = firstOf(call['arguments']);
    expect(isRecord(first) ? first['name'] : undefined).toBe('a');
    expect(firstOf(['only'])).toBe('only');
  });

  it('[LK-07] gives undefined for an empty list or a value that is not a list', () => {
    expect(firstOf([])).toBeUndefined();
    for (const [index, value] of [undefined, null, 'ab', { 0: 'a', length: 1 }, 3].entries()) {
      expect(firstOf(value), `case ${String(index)}`).toBeUndefined();
    }
  });
});
