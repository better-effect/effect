import assert from 'node:assert/strict';
import { describe, expect, it } from '@rstest/core';
import { asRecord, droppedValues, isRecord, rangeOf } from '../../src/kit/ast.ts';
import type { NodeRecord } from '../../src/kit/ast.ts';
import { nodeOf, parse } from '../support/parse.ts';

function droppedTexts(source: string): readonly string[] {
  const parsed = parse(source);
  const expression = asRecord(nodeOf(parsed, 'ExpressionStatement'))['expression'];
  assert(isRecord(expression), 'the statement has no expression');
  return droppedValues(expression).map((value) => parsed.text.slice(...rangeOf(value)));
}

describe('droppedValues', () => {
  it('[droppedValues] the value parts of a compound expression, in source order (valid)', () => {
    expect(droppedTexts('ready && use(sub);')).toEqual(['use(sub)']);
    expect(droppedTexts('ready ? one() : two();')).toEqual(['one()', 'two()']);
    expect(droppedTexts('(one(), two(), three());')).toEqual(['one()', 'two()', 'three()']);
    expect(droppedTexts('ready && (other ? one() : two());')).toEqual(['one()', 'two()']);
    expect(droppedTexts('(ready && use(sub));')).toEqual(['use(sub)']);
  });

  it('[droppedValues] a plain expression gives itself, and a test position is never a value (invalid)', () => {
    expect(droppedTexts('use(sub);')).toEqual(['use(sub)']);
    expect(droppedTexts('ready;')).toEqual(['ready']);
    expect(droppedTexts('use(sub) && ready;')).toEqual(['ready']);
    expect(droppedTexts('use(sub) ? one() : two();')).toEqual(['one()', 'two()']);
  });

  it('[droppedValues] a malformed node gives no value (exceptional)', () => {
    const broken: NodeRecord = {
      type: 'LogicalExpression',
      operator: '&&',
      left: { type: 'Identifier', name: 'ready' },
    };
    expect(droppedValues(broken)).toEqual([]);
  });
});
