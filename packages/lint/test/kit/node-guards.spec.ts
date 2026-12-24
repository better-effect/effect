import { ok } from 'node:assert/strict';
import { describe, expect, it } from '@rstest/core';
import { asRecord } from '../../src/kit/ast.ts';
import type { NodeRecord } from '../../src/kit/ast.ts';
import {
  childOf,
  declaredVariablesAt,
  isCallNode,
  isProgramNode,
  listOf,
  scopeAt,
} from '../../src/kit/node-guards.ts';
import { nodeOf, parse } from '../support/parse.ts';
import type { Parsed } from '../support/parse.ts';

const NOT_LISTS: readonly unknown[] = [undefined, null, 'abc', 7, { length: 1 }];
const SPANNED = { range: [0, 1] };
const UNHOSTED: NodeRecord = { type: 'Identifier', name: 'a' };

function recordOf(parsed: Parsed, type: string): NodeRecord {
  return asRecord(nodeOf(parsed, type));
}

describe('listOf', () => {
  it('[NG-1] listOf returns the list it is given', () => {
    const list = [1, 'two', null];
    expect(listOf(list)).toBe(list);
    expect(listOf([])).toStrictEqual([]);
  });

  it('[NG-2] listOf gives an empty list for undefined, null, a string and an object', () => {
    for (const value of NOT_LISTS) expect(listOf(value)).toStrictEqual([]);
  });

  it('[NG-3] listOf keeps the null holes of an array pattern', () => {
    const parsed = parse('const [, a] = b;');
    const elements = listOf(recordOf(parsed, 'ArrayPattern')['elements']);
    expect(elements).toHaveLength(2);
    expect(elements[0]).toBeNull();
  });
});

describe('childOf', () => {
  it('[NG-4] childOf returns the node under a key', () => {
    const call = recordOf(parse('f(a, b);'), 'CallExpression');
    expect(childOf(call, 'callee')).toBe(call['callee']);
    expect(childOf(call, 'callee')?.['name']).toBe('f');
  });

  it('[NG-5] childOf gives undefined for a missing key, a string, null and an array', () => {
    const call = recordOf(parse('f(a, b);'), 'CallExpression');
    expect(childOf(call, 'absent')).toBeUndefined();
    expect(childOf(UNHOSTED, 'name')).toBeUndefined();
    expect(childOf({ type: 'Holder', child: null }, 'child')).toBeUndefined();
    expect(childOf(call, 'arguments')).toBeUndefined();
  });
});

describe('isProgramNode', () => {
  it('[NG-6] isProgramNode accepts the parsed program', () => {
    expect(isProgramNode(parse('f();').program)).toBe(true);
    expect(isProgramNode(parse('').program)).toBe(true);
  });

  it('[NG-7] isProgramNode rejects another node, a Program record without a body list and a non-record', () => {
    const parsed = parse('f();');
    expect(isProgramNode(nodeOf(parsed, 'ExpressionStatement'))).toBe(false);
    expect(isProgramNode({ type: 'Program', ...SPANNED })).toBe(false);
    expect(isProgramNode({ type: 'Program', body: 'f();', ...SPANNED })).toBe(false);
    expect(isProgramNode('Program')).toBe(false);
    expect(isProgramNode(null)).toBe(false);
  });
});

describe('isCallNode', () => {
  it('[NG-8] isCallNode accepts a call and narrows its callee and arguments', () => {
    const call = recordOf(parse('f(a, b);'), 'CallExpression');
    expect(isCallNode(call)).toBe(true);
    ok(isCallNode(call));
    expect(call.callee['name']).toBe('f');
    expect(call.arguments.map((argument) => argument['name'])).toStrictEqual(['a', 'b']);
  });

  it('[NG-9] isCallNode rejects a member read, a call without a callee node and null', () => {
    const member = recordOf(parse('a.b;'), 'MemberExpression');
    expect(isCallNode(member)).toBe(false);
    expect(isCallNode({ type: 'CallExpression', callee: 'f', arguments: [] })).toBe(false);
    expect(isCallNode({ type: 'CallExpression', callee: UNHOSTED, arguments: 'none' })).toBe(false);
    expect(isCallNode(null)).toBe(false);
  });

  it('[NG-14] isCallNode rejects a call whose argument list holds a record that is no node', () => {
    const callee = { type: 'Identifier', name: 'f' };
    expect(isCallNode({ type: 'CallExpression', callee, arguments: [{}] })).toBe(false);
    expect(
      isCallNode({
        type: 'CallExpression',
        callee,
        arguments: [{ type: 'Identifier', name: 'a' }],
      }),
    ).toBe(true);
  });
});

describe('scopeAt', () => {
  it('[NG-10] scopeAt gives the global scope for a top-level call and the function scope for a function', () => {
    const parsed = parse('f();\nfunction g() { return 1; }');
    expect(scopeAt(parsed.sourceCode, nodeOf(parsed, 'CallExpression'))?.type).toBe('global');
    expect(scopeAt(parsed.sourceCode, nodeOf(parsed, 'FunctionDeclaration'))?.type).toBe(
      'function',
    );
  });

  it('[NG-11] scopeAt gives null for a record that is no host node', () => {
    const { sourceCode } = parse('f();');
    expect(scopeAt(sourceCode, UNHOSTED)).toBeNull();
    expect(scopeAt(sourceCode, { type: 5, ...SPANNED })).toBeNull();
    expect(scopeAt(sourceCode, null)).toBeNull();
  });
});

describe('declaredVariablesAt', () => {
  it('[NG-12] declaredVariablesAt names the variables of a declarator', () => {
    const parsed = parse('const a = 1, b = 2;');
    const names = declaredVariablesAt(parsed.sourceCode, nodeOf(parsed, 'VariableDeclaration')).map(
      (variable) => variable.name,
    );
    expect(names).toStrictEqual(['a', 'b']);
  });

  it('[NG-13] declaredVariablesAt gives no variable for a record that is no host node', () => {
    const { sourceCode } = parse('const a = 1;');
    expect(declaredVariablesAt(sourceCode, UNHOSTED)).toStrictEqual([]);
    expect(declaredVariablesAt(sourceCode, undefined)).toStrictEqual([]);
  });
});
