/*
@lint @EA-03
Feature: isPlainPropertyKey tells the written key of an object property
  As a rule author
  I want to know that an identifier is only the key of a property
  So that a rewrite of a binding leaves keys alone
  No `@B-` tag applies, because no ledger row covers a refactor of the repository.

  Scenario: [PK-01] the key of a plain, a shorthand and a pattern property is a plain key
    Given the key "k" in "({ k: 1 })", the key of "({ s })" and the key "p" in "const { p: q } = o", each with its parent
    When isPlainPropertyKey reads each
    Then each gives true

  Scenario: [PK-02] a computed key, a value, a member name and a class field key are not plain keys (invalid)
    Given "c" in "({ [c]: 2 })", the value "1" in "({ k: 1 })", "y" in "x.y" and the key of a class field, each with its parent
    When isPlainPropertyKey reads each
    Then each gives false

  Scenario: [PK-03] without a parent, or under a parent that does not hold the node as its key, the answer is false (exceptional)
    Given the key "k" with no parent, with an empty record as parent and with a property record whose key is another node
    When isPlainPropertyKey reads each
    Then each gives false

Unit tests are generated from this BDD description.
*/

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
