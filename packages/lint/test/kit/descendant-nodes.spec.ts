import { describe, expect, it } from '@rstest/core';
import { asRecord, rangeOf } from '../../src/kit/ast.ts';
import type { NodeRecord } from '../../src/kit/ast.ts';
import { descendantsOf } from '../../src/rules/migrate-services/edits.ts';
import { findAll, nodeOf, parse } from '../support/parse.ts';
import type { Parsed } from '../support/parse.ts';

type Walk = (root: NodeRecord) => readonly NodeRecord[];

const isWalk = (value: unknown): value is Walk => typeof value === 'function';

async function load(): Promise<Walk> {
  const found: unknown = Reflect.get(await import('../../src/kit/ast.ts'), 'descendantNodes');
  if (!isWalk(found)) throw new Error('src/kit/ast.ts exports no descendantNodes');
  return found;
}

const NESTED =
  'function outer(first) { const inner = (second) => { return function () { return first + second; }; }; return inner; }';
const CHAIN_LENGTH = 50_000;

/** Every node below the program, found by the test support walk. */
const belowProgram = (parsed: Parsed): readonly NodeRecord[] =>
  findAll(parsed.program, () => true)
    .map(asRecord)
    .filter((node) => node !== asRecord(parsed.program));

/** True when both lists hold the same node objects, each one once. */
function expectSameNodes(actual: readonly NodeRecord[], expected: readonly NodeRecord[]): void {
  const found = new Set(actual);
  expect(actual.length).toBe(expected.length);
  expect(found.size).toBe(expected.length);
  expect(expected.every((node) => found.has(node))).toBe(true);
}

/** A root above `length` records that each hold the next one as their child. */
function chain(length: number): NodeRecord {
  let current: NodeRecord = { type: 'Leaf' };
  for (let depth = 1; depth < length; depth += 1) current = { type: 'Link', child: current };
  return { type: 'Root', child: current };
}

describe('descendantNodes', () => {
  it('[DN-01] every node below the root comes back once, without the root', async () => {
    const descendantNodes = await load();
    const parsed = parse(NESTED);
    const below = belowProgram(parsed);
    expect(below.length).toBeGreaterThan(0);
    expectSameNodes(descendantNodes(asRecord(parsed.program)), below);
  });

  it('[DN-02] a leaf and a record without child nodes give an empty list (invalid)', async () => {
    const descendantNodes = await load();
    const leaf = asRecord(nodeOf(parse('alone;'), 'Identifier', 'alone'));
    for (const root of [leaf, {}, { value: { name: 1 } }]) {
      expect(descendantNodes(root)).toStrictEqual([]);
    }
  });

  it('[DN-03] parent links are not followed, and a very deep tree needs no recursion (exceptional)', async () => {
    const descendantNodes = await load();
    const parsed = parse('before(); middle(argument); after();');
    const inner = asRecord(nodeOf(parsed, 'CallExpression', 'middle(argument)'));
    const own = [
      asRecord(nodeOf(parsed, 'Identifier', 'middle')),
      asRecord(nodeOf(parsed, 'Identifier', 'argument')),
    ];
    expectSameNodes(descendantNodes(inner), own);
    expect(descendantNodes(chain(CHAIN_LENGTH)).length).toBe(CHAIN_LENGTH);
  });

  it('[DN-04] [regression] descendantsOf returns the same nodes ordered by start offset', () => {
    const parsed = parse(NESTED);
    const ordered = descendantsOf(asRecord(parsed.program));
    expectSameNodes(ordered, belowProgram(parsed));
    const starts = ordered.map((node) => rangeOf(node)[0]);
    expect(starts).toStrictEqual([...starts].sort((left, right) => left - right));
  });
});
