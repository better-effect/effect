import { describe, expect, it } from '@rstest/core';
import { asRecord, isRecord } from '../../src/kit/ast.ts';
import type { NodeRecord } from '../../src/kit/ast.ts';
import { nodeOf, parse } from '../support/parse.ts';
import type { Parsed } from '../support/parse.ts';

type PositionTest = (node: NodeRecord, parent: NodeRecord | undefined) => boolean;

const isPositionTest = (value: unknown): value is PositionTest => typeof value === 'function';

async function load(): Promise<PositionTest> {
  const found: unknown = Reflect.get(await import('../../src/kit/ast.ts'), 'isPlainPropertyKey');
  if (!isPositionTest(found)) throw new Error('src/kit/ast.ts exports no isPlainPropertyKey');
  return found;
}

/** The child under `key` of the first node of `type` (with the source text `text`, when given), with that node. */
function part(
  parsed: Parsed,
  type: string,
  text: string | undefined,
  key: string,
): readonly [NodeRecord, NodeRecord] {
  const holder = asRecord(nodeOf(parsed, type, text));
  const found = holder[key];
  if (!isRecord(found)) throw new Error(`no node under ${key} of ${text ?? type}`);
  return [found, holder];
}

const KEYS = '({ k: 1 }); ({ s }); const { p: q } = o; ({ [c]: 2 }); x.y; class Box { f = 0; }';

describe('isPlainPropertyKey', () => {
  it('[PK-01] the key of a plain, a shorthand and a pattern property is a plain key', async () => {
    const isPlainPropertyKey = await load();
    const parsed = parse(KEYS);
    for (const text of ['k: 1', 's', 'p: q']) {
      expect(isPlainPropertyKey(...part(parsed, 'Property', text, 'key'))).toBe(true);
    }
  });

  it('[PK-02] a computed key, a value, a member name and a class field key are not plain keys (invalid)', async () => {
    const isPlainPropertyKey = await load();
    const parsed = parse(KEYS);
    const others = [
      part(parsed, 'Property', '[c]: 2', 'key'),
      part(parsed, 'Property', 'k: 1', 'value'),
      part(parsed, 'MemberExpression', 'x.y', 'property'),
      part(parsed, 'PropertyDefinition', undefined, 'key'),
    ];
    for (const [node, parent] of others) {
      expect(isPlainPropertyKey(node, parent)).toBe(false);
    }
  });

  it('[PK-03] without a parent, or under a parent that does not hold the node as its key, the answer is false (exceptional)', async () => {
    const isPlainPropertyKey = await load();
    const [key, property] = part(parse(KEYS), 'Property', 'k: 1', 'key');
    const elsewhere = { type: 'Property', key: property['value'], computed: false };
    expect(isPlainPropertyKey(key, undefined)).toBe(false);
    expect(isPlainPropertyKey(key, {})).toBe(false);
    expect(isPlainPropertyKey(key, elsewhere)).toBe(false);
  });
});
