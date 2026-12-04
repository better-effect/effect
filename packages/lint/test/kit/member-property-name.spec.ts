import { describe, expect, it } from '@rstest/core';
import { asRecord, isRecord } from '../../src/kit/ast.ts';
import type { NodeRecord } from '../../src/kit/ast.ts';
import { nodeOf, parse } from '../support/parse.ts';
import type { Parsed } from '../support/parse.ts';

type PositionTest = (node: NodeRecord, parent: NodeRecord | undefined) => boolean;

const isPositionTest = (value: unknown): value is PositionTest => typeof value === 'function';

async function load(): Promise<PositionTest> {
  const found: unknown = Reflect.get(await import('../../src/kit/ast.ts'), 'isMemberPropertyName');
  if (!isPositionTest(found)) throw new Error('src/kit/ast.ts exports no isMemberPropertyName');
  return found;
}

/** The child under `key` of the first node of `type` with the source text `text`, with that node. */
function part(
  parsed: Parsed,
  type: string,
  text: string,
  key: string,
): readonly [NodeRecord, NodeRecord] {
  const holder = asRecord(nodeOf(parsed, type, text));
  const found = holder[key];
  if (!isRecord(found)) throw new Error(`no node under ${key} of ${text}`);
  return [found, holder];
}

const READS = "x.y; a?.b; x[w]; x['z']; ({ k: 1 }); class Box { #p; read() { return this.#p; } }";

describe('isMemberPropertyName', () => {
  it('[MP-01] the property of a plain, an optional and a private member read is a member name', async () => {
    const isMemberPropertyName = await load();
    const parsed = parse(READS);
    for (const text of ['x.y', 'a?.b', 'this.#p']) {
      expect(isMemberPropertyName(...part(parsed, 'MemberExpression', text, 'property'))).toBe(
        true,
      );
    }
  });

  it('[MP-02] the object, a computed property and a property key are not member names (invalid)', async () => {
    const isMemberPropertyName = await load();
    const parsed = parse(READS);
    const others = [
      part(parsed, 'MemberExpression', 'x.y', 'object'),
      part(parsed, 'MemberExpression', 'x[w]', 'property'),
      part(parsed, 'MemberExpression', "x['z']", 'property'),
      part(parsed, 'Property', 'k: 1', 'key'),
    ];
    for (const [node, parent] of others) {
      expect(isMemberPropertyName(node, parent)).toBe(false);
    }
  });

  it('[MP-03] without a parent, or under a parent that does not hold the node as its property, the answer is false (exceptional)', async () => {
    const isMemberPropertyName = await load();
    const [name, member] = part(parse(READS), 'MemberExpression', 'x.y', 'property');
    const elsewhere = { type: 'MemberExpression', property: member['object'], computed: false };
    expect(isMemberPropertyName(name, undefined)).toBe(false);
    expect(isMemberPropertyName(name, {})).toBe(false);
    expect(isMemberPropertyName(name, elsewhere)).toBe(false);
  });
});
