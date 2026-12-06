import { describe, expect, it } from '@rstest/core';
import { asRecord } from '../../src/kit/ast.ts';
import type { NodeRecord } from '../../src/kit/ast.ts';
import { nodeOf, parse } from '../support/parse.ts';

type DescendantsInOrder = (root: NodeRecord) => readonly NodeRecord[];

const isDescendantsInOrder = (value: unknown): value is DescendantsInOrder =>
  typeof value === 'function';

async function loadDescendantsInOrder(): Promise<DescendantsInOrder> {
  const specifier = new URL('../../src/kit/ast.ts', import.meta.url).pathname;
  const loaded = (await import(specifier)) as Readonly<Record<string, unknown>>;
  const found: unknown = Reflect.get(loaded, 'descendantsInOrder');
  if (!isDescendantsInOrder(found)) throw new Error('src/kit/ast.ts exports no descendantsInOrder');
  return found;
}

const CHAIN_LENGTH = 10_000;

function chain(length: number): NodeRecord {
  let below: NodeRecord = { type: 'Wrap', depth: length };
  for (let depth = length - 1; depth >= 0; depth -= 1) {
    below = { type: 'Wrap', depth, inner: below };
  }
  return below;
}

describe('descendantsInOrder', () => {
  it('[DI-01] each node comes before its children', async () => {
    const descendantsInOrder = await loadDescendantsInOrder();
    const parsed = parse('a(b(c), d);');
    const call = asRecord(nodeOf(parsed, 'CallExpression', 'a(b(c), d)'));
    const listed = descendantsInOrder(call).map((node) => {
      const text = parsed.sourceCode.getText(node as unknown as Parameters<typeof asRecord>[0]);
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

  it('[DI-02] a leaf has no descendant', async () => {
    const descendantsInOrder = await loadDescendantsInOrder();
    expect(descendantsInOrder(asRecord(nodeOf(parse('a;'), 'Identifier')))).toStrictEqual([]);
  });

  it('[DI-03] a very deep chain is listed in full without a stack overflow', async () => {
    const descendantsInOrder = await loadDescendantsInOrder();
    const depths = descendantsInOrder(chain(CHAIN_LENGTH)).map((node) => node['depth']);
    expect(depths).toStrictEqual(Array.from({ length: CHAIN_LENGTH }, (_, index) => index + 1));
  });
});
