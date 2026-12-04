import { describe, expect, it } from '@rstest/core';
import { memberName } from '../../src/kit/scan.ts';
import { nodeOf, parse } from '../support/parse.ts';

type Reader = (node: unknown) => string | undefined;

const isReader = (value: unknown): value is Reader => typeof value === 'function';

async function load(): Promise<Reader> {
  const found: unknown = Reflect.get(await import('../../src/kit/scan.ts'), 'identifierMemberName');
  if (!isReader(found)) throw new Error('src/kit/scan.ts exports no identifierMemberName');
  return found;
}

const READS = "a.b; c?.b; a['b']; a[b]; bare; class Box { #b; read() { return this.#b; } }";

describe('identifierMemberName', () => {
  it('[IM-01] a plain and an optional member read give the property name', async () => {
    const identifierMemberName = await load();
    const parsed = parse(READS);
    expect(identifierMemberName(nodeOf(parsed, 'MemberExpression', 'a.b'))).toBe('b');
    expect(identifierMemberName(nodeOf(parsed, 'MemberExpression', 'c?.b'))).toBe('b');
  });

  it('[IM-02] computed, private and bare reads give undefined, while memberName still reads a private name (invalid)', async () => {
    const identifierMemberName = await load();
    const parsed = parse(READS);
    const hidden = nodeOf(parsed, 'MemberExpression', 'this.#b');
    expect(identifierMemberName(nodeOf(parsed, 'MemberExpression', "a['b']"))).toBeUndefined();
    expect(identifierMemberName(nodeOf(parsed, 'MemberExpression', 'a[b]'))).toBeUndefined();
    expect(identifierMemberName(hidden)).toBeUndefined();
    expect(identifierMemberName(nodeOf(parsed, 'Identifier', 'bare'))).toBeUndefined();
    expect(memberName(hidden)).toBe('b');
  });

  it('[IM-03] values that are no node and a member record without a property give undefined (exceptional)', async () => {
    const identifierMemberName = await load();
    for (const value of [undefined, null, 'a.b', { type: 'MemberExpression' }]) {
      expect(identifierMemberName(value)).toBeUndefined();
    }
  });
});
