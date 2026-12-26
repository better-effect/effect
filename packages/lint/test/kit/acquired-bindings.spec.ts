import assert from 'node:assert/strict';
import { describe, expect, it } from '@rstest/core';
import { asRecord } from '../../src/kit/ast.ts';
import type { NodeRecord } from '../../src/kit/ast.ts';
import type { HandleMatcher } from '../../src/kit/handles.ts';
import { nodeOf, parse } from '../support/parse.ts';
import { acquiredBindings } from '../../src/kit/handles.ts';

function callsOpen(init: unknown): boolean {
  if (typeof init !== 'object' || init === null) return false;
  const callee: unknown = Reflect.get(init, 'callee');
  return typeof callee === 'object' && callee !== null && Reflect.get(callee, 'name') === 'open';
}

const opens: HandleMatcher = {
  acquisitionKind: (init) => (callsOpen(init) ? 'resource' : undefined),
  isAcquisition: callsOpen,
};

function declarationOf(source: string): NodeRecord {
  return asRecord(nodeOf(parse(source), 'VariableDeclaration'));
}

describe('acquiredBindings', () => {
  it('[AB-01] only the declarator that the matcher accepts comes back', () => {
    const parsed = parse('const first = open(), second = other();');
    const declaration = asRecord(nodeOf(parsed, 'VariableDeclaration'));
    const found = acquiredBindings(declaration, opens);
    expect(found).toHaveLength(1);
    const declarator = asRecord(nodeOf(parsed, 'VariableDeclarator', 'first = open()'));
    expect(found[0]?.declarator).toBe(declarator);
    expect(found[0]?.id).toBe(declarator['id']);
  });

  it('[AB-02] a pattern and a record without declarators give nothing', () => {
    expect(acquiredBindings(declarationOf('const { a } = open();'), opens)).toStrictEqual([]);
    expect(acquiredBindings({ type: 'VariableDeclaration', kind: 'const' }, opens)).toStrictEqual(
      [],
    );
  });

  it('[AB-03] an error of the matcher reaches the caller', () => {
    const failure = new Error('matcher failed');
    const refuse = (): never => assert.fail(failure);
    const broken: HandleMatcher = { acquisitionKind: refuse, isAcquisition: refuse };
    const read = (): unknown => acquiredBindings(declarationOf('const first = open();'), broken);
    expect(read).toThrow(failure);
    assert.throws(read, (error) => error === failure);
  });
});
