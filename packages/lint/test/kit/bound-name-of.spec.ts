/*
@lint @EA-03
Feature: boundNameOf gives the name a function is bound under
  As a rule author
  I want the name a function is declared or bound under
  So that a report can say which factory it means
  No `@B-` tag applies, because no ledger row covers a refactor of the repository.

  Scenario: [BN-01] a declaration gives its own name, a function that initialises a variable gives the variable name
    Given "function d() {}", "const e = () => 1" and "const g = function h() {}"
    When boundNameOf reads each function
    Then they give "d", "e" and "g"

  Scenario: [BN-02] a function passed to a call, an object method and a nameless default export give undefined (invalid)
    Given "const i = wrap(() => 2)", "({ m() {} })" and "export default function () {}"
    When boundNameOf reads each function
    Then each gives undefined

  Scenario: [BN-03] a function record without a parent, or whose parent initialises something else, gives undefined (exceptional)
    Given an arrow record without a parent and one whose parent is a variable declarator with another initialiser
    When boundNameOf reads each
    Then each gives undefined

Unit tests are generated from this BDD description.
*/

import { describe, expect, it } from '@rstest/core';
import { asRecord, isRecord } from '../../src/kit/ast.ts';
import type { NodeRecord } from '../../src/kit/ast.ts';
import { nodeOf, parse } from '../support/parse.ts';
import type { Parsed } from '../support/parse.ts';

type Reader = (fn: NodeRecord) => string | undefined;

const isReader = (value: unknown): value is Reader => typeof value === 'function';

async function load(): Promise<Reader> {
  const found: unknown = Reflect.get(await import('../../src/kit/ast.ts'), 'boundNameOf');
  if (!isReader(found)) throw new Error('src/kit/ast.ts exports no boundNameOf');
  return found;
}

const node = (parsed: Parsed, type: string, text: string): NodeRecord =>
  asRecord(nodeOf(parsed, type, text));

/** The function an object method holds. */
function methodOf(parsed: Parsed, text: string): NodeRecord {
  const found = node(parsed, 'Property', text)['value'];
  if (!isRecord(found)) throw new Error(`no function under ${text}`);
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
  it('[BN-01] a declaration gives its own name, a function that initialises a variable gives the variable name', async () => {
    const boundNameOf = await load();
    const parsed = parse(FUNCTIONS);
    expect(boundNameOf(node(parsed, 'FunctionDeclaration', 'function d() {}'))).toBe('d');
    expect(boundNameOf(node(parsed, 'ArrowFunctionExpression', '() => 1'))).toBe('e');
    expect(boundNameOf(node(parsed, 'FunctionExpression', 'function h() {}'))).toBe('g');
  });

  it('[BN-02] a function passed to a call, an object method and a nameless default export give undefined (invalid)', async () => {
    const boundNameOf = await load();
    const parsed = parse(FUNCTIONS);
    expect(boundNameOf(node(parsed, 'ArrowFunctionExpression', '() => 2'))).toBeUndefined();
    expect(boundNameOf(methodOf(parsed, 'm() {}'))).toBeUndefined();
    expect(boundNameOf(node(parsed, 'FunctionDeclaration', 'function () {}'))).toBeUndefined();
  });

  it('[BN-03] a function record without a parent, or whose parent initialises something else, gives undefined (exceptional)', async () => {
    const boundNameOf = await load();
    const holder = {
      type: 'VariableDeclarator',
      id: { type: 'Identifier', name: 'other' },
      init: { type: 'ArrowFunctionExpression' },
    };
    expect(boundNameOf({ type: 'ArrowFunctionExpression' })).toBeUndefined();
    expect(boundNameOf({ type: 'ArrowFunctionExpression', parent: holder })).toBeUndefined();
  });
});
