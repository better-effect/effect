import { describe, expect, it } from '@rstest/core';
import {
  asNode,
  asRecord,
  droppedValues,
  isHostNode,
  isRecord,
  rangeOf,
} from '../../src/kit/ast.ts';
import type { NodeRecord } from '../../src/kit/ast.ts';
import { nodeOf, parse } from '../support/parse.ts';

function droppedTexts(source: string): readonly string[] {
  const parsed = parse(source);
  const expression = asRecord(nodeOf(parsed, 'ExpressionStatement'))['expression'];
  return isRecord(expression)
    ? droppedValues(expression).map((value) => parsed.text.slice(...rangeOf(value)))
    : [];
}

describe('droppedValues', () => {
  it('[droppedValues] the value parts of a compound expression, in source order (valid)', () => {
    expect(droppedTexts('ready && use(sub);')).toStrictEqual(['use(sub)']);
    expect(droppedTexts('ready ? one() : two();')).toStrictEqual(['one()', 'two()']);
    expect(droppedTexts('(one(), two(), three());')).toStrictEqual(['one()', 'two()', 'three()']);
    expect(droppedTexts('ready && (other ? one() : two());')).toStrictEqual(['one()', 'two()']);
    expect(droppedTexts('(ready && use(sub));')).toStrictEqual(['use(sub)']);
  });

  it('[droppedValues] a plain expression gives itself, and a test position is never a value (invalid)', () => {
    expect(droppedTexts('use(sub);')).toStrictEqual(['use(sub)']);
    expect(droppedTexts('ready;')).toStrictEqual(['ready']);
    expect(droppedTexts('use(sub) && ready;')).toStrictEqual(['ready']);
    expect(droppedTexts('use(sub) ? one() : two();')).toStrictEqual(['one()', 'two()']);
  });

  it('[droppedValues] a malformed node gives no value (exceptional)', () => {
    const broken: NodeRecord = {
      type: 'LogicalExpression',
      operator: '&&',
      left: { type: 'Identifier', name: 'ready' },
    };
    expect(droppedValues(broken)).toStrictEqual([]);
  });
});

describe('isHostNode and the total casts', () => {
  it('[AST-1] isHostNode accepts a parsed node and a record with start and end', () => {
    const parsed = parse('f(a);');
    expect(isHostNode(nodeOf(parsed, 'CallExpression'))).toBe(true);
    expect(isHostNode(parsed.program)).toBe(true);
    expect(isHostNode({ type: 'Identifier', start: 0, end: 1 })).toBe(true);
  });

  it('[AST-2] isHostNode rejects a record without type, a numeric type, a record without a span and a non-record', () => {
    expect(isHostNode({ range: [0, 1] })).toBe(false);
    expect(isHostNode({ type: 5, range: [0, 1] })).toBe(false);
    expect(isHostNode({ type: 'Identifier' })).toBe(false);
    expect(isHostNode({ type: 'Identifier', start: 0 })).toBe(false);
    expect(isHostNode({ type: 'Identifier', range: 'text' })).toBe(false);
    expect(isHostNode('Identifier')).toBe(false);
    expect(isHostNode(null)).toBe(false);
  });

  it('[AST-3] [regression] asRecord and asNode return a parsed node unchanged', () => {
    const node = nodeOf(parse('f(a);'), 'CallExpression');
    const record = asRecord(node);
    expect(record).toBe(node);
    expect(asNode(record)).toBe(node);
  });

  it('[AST-4] asNode gives a span-only stand-in for a record that is no host node', () => {
    const record: NodeRecord = { type: 'Identifier' };
    const standIn = asNode(record);
    expect(standIn).not.toBe(record);
    expect(Reflect.has(standIn, 'type')).toBe(false);
    expect(Reflect.get(standIn, 'start')).toBe(0);
    expect(Reflect.get(standIn, 'end')).toBe(0);
    expect(Reflect.get(standIn, 'range')).toStrictEqual([0, 0]);
  });
});
