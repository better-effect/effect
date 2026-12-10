import assert from 'node:assert/strict';
import { describe, expect, it } from '@rstest/core';
import { asRecord, isRecord, boundNameOf } from '../../src/kit/ast.ts';
import type { NodeRecord } from '../../src/kit/ast.ts';
import { nodeOf, parse } from '../support/parse.ts';
import type { Parsed } from '../support/parse.ts';

const node = (parsed: Parsed, type: string, text: string): NodeRecord =>
  asRecord(nodeOf(parsed, type, text));

function methodOf(parsed: Parsed, text: string): NodeRecord {
  const found = node(parsed, 'Property', text)['value'];
  assert(isRecord(found), `no function under ${text}`);
  return found;
}

const FUNCTIONS = [
  'function d() {}',
  'const e = () => 1;',
  'const g = function h() {};',
  'const i = wrap(() => 2);',
  '({ m() {} });',
  'export default function () {}',
].join('\n');

describe('boundNameOf', () => {
  it('[BN-01] a declaration gives its own name, a function that initialises a variable gives the variable name', () => {
    const parsed = parse(FUNCTIONS);
    expect(boundNameOf(node(parsed, 'FunctionDeclaration', 'function d() {}'))).toBe('d');
    expect(boundNameOf(node(parsed, 'ArrowFunctionExpression', '() => 1'))).toBe('e');
    expect(boundNameOf(node(parsed, 'FunctionExpression', 'function h() {}'))).toBe('g');
  });

  it('[BN-02] a function passed to a call, an object method and a nameless default export give undefined (invalid)', () => {
    const parsed = parse(FUNCTIONS);
    expect(boundNameOf(node(parsed, 'ArrowFunctionExpression', '() => 2'))).toBeUndefined();
    expect(boundNameOf(methodOf(parsed, 'm() {}'))).toBeUndefined();
    expect(boundNameOf(node(parsed, 'FunctionDeclaration', 'function () {}'))).toBeUndefined();
  });

  it('[BN-03] a function record without a parent, or whose parent initialises something else, gives undefined (exceptional)', () => {
    const holder = {
      type: 'VariableDeclarator',
      id: { type: 'Identifier', name: 'other' },
      init: { type: 'ArrowFunctionExpression' },
    };
    expect(boundNameOf({ type: 'ArrowFunctionExpression' })).toBeUndefined();
    expect(boundNameOf({ type: 'ArrowFunctionExpression', parent: holder })).toBeUndefined();
  });
});
