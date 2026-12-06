import { describe, expect, it } from '@rstest/core';
import { droppedValues, rangeOf } from '../../src/kit/ast.ts';
import type { NodeRecord } from '../../src/kit/ast.ts';
import { nodeOf, parse } from '../support/parse.ts';

function droppedTexts(source: string): readonly string[] {
  const parsed = parse(source);
  const statement = nodeOf(parsed, 'ExpressionStatement') as unknown as {
    readonly expression: NodeRecord;
  };
  return droppedValues(statement.expression).map((value) => parsed.text.slice(...rangeOf(value)));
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
