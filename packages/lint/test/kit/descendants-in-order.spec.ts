import { describe, expect, it } from '@rstest/core';
import { asNode, asRecord, descendantsInOrder } from '../../src/kit/ast.ts';
import type { NodeRecord } from '../../src/kit/ast.ts';
import { nodeOf, parse } from '../support/parse.ts';

const CHAIN_LENGTH = 10_000;

function chain(length: number): NodeRecord {
  let below: NodeRecord = { type: 'Wrap', depth: length };
  for (let depth = length - 1; depth >= 0; depth -= 1) {
    below = { type: 'Wrap', depth, inner: below };
  }
  return below;
}

describe('descendantsInOrder', () => {
  it('[DI-01] each node comes before its children', () => {
    const parsed = parse('a(b(c), d);');
    const call = asRecord(nodeOf(parsed, 'CallExpression', 'a(b(c), d)'));
    const listed = descendantsInOrder(call).map((node) => {
      const text = parsed.sourceCode.getText(asNode(node));
      return `${String(node['type'])} ${text}`;
    });
    expect(listed).toStrictEqual([
      'CallExpression b(c)',
      'Identifier c',
      'Identifier b',
      'Identifier d',
      'Identifier a',
    ]);
  });

  it('[DI-02] a leaf has no descendant', () => {
    expect(descendantsInOrder(asRecord(nodeOf(parse('a;'), 'Identifier')))).toStrictEqual([]);
  });

  it('[DI-03] a very deep chain is listed in full without a stack overflow', () => {
    const depths = descendantsInOrder(chain(CHAIN_LENGTH)).map((node) => node['depth']);
    expect(depths).toStrictEqual(Array.from({ length: CHAIN_LENGTH }, (_, index) => index + 1));
  });
});
