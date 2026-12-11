import { describe, expect, it } from '@rstest/core';
import { memberName, identifierMemberName } from '../../src/kit/scan.ts';
import { nodeOf, parse } from '../support/parse.ts';

const READS = "a.b; c?.b; a['b']; a[b]; bare; class Box { #b; read() { return this.#b; } }";

describe('identifierMemberName', () => {
  it('[IM-01] a plain and an optional member read give the property name', () => {
    const parsed = parse(READS);
    expect(identifierMemberName(nodeOf(parsed, 'MemberExpression', 'a.b'))).toBe('b');
    expect(identifierMemberName(nodeOf(parsed, 'MemberExpression', 'c?.b'))).toBe('b');
  });

  it('[IM-02] computed, private and bare reads give undefined, while memberName still reads a private name (invalid)', () => {
    const parsed = parse(READS);
    const hidden = nodeOf(parsed, 'MemberExpression', 'this.#b');
    expect(identifierMemberName(nodeOf(parsed, 'MemberExpression', "a['b']"))).toBeUndefined();
    expect(identifierMemberName(nodeOf(parsed, 'MemberExpression', 'a[b]'))).toBeUndefined();
    expect(identifierMemberName(hidden)).toBeUndefined();
    expect(identifierMemberName(nodeOf(parsed, 'Identifier', 'bare'))).toBeUndefined();
    expect(memberName(hidden)).toBe('b');
  });

  it('[IM-03] values that are no node and a member record without a property give undefined (exceptional)', () => {
    for (const value of [undefined, null, 'a.b', { type: 'MemberExpression' }]) {
      expect(identifierMemberName(value)).toBeUndefined();
    }
  });
});
