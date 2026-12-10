import { describe, expect, it } from '@rstest/core';
import { asRecord, entityPath } from '../../src/kit/ast.ts';
import { nodeOf, parse } from '../support/parse.ts';

const READS =
  "a; a.b.c; a?.b; x['z']; x[w]; f().a; class Box { #p; read() { this.q; return this.#p; } }";

describe('entityPath', () => {
  it('[EP-01] an identifier and a chain of plain reads give the dotted path', () => {
    const parsed = parse(READS);
    expect(entityPath(asRecord(nodeOf(parsed, 'Identifier', 'a')))).toBe('a');
    expect(entityPath(asRecord(nodeOf(parsed, 'MemberExpression', 'a.b.c')))).toBe('a.b.c');
    expect(entityPath(asRecord(nodeOf(parsed, 'MemberExpression', 'a?.b')))).toBe('a.b');
  });

  it('[EP-02] a computed read, a private read and a chain on this or on a call give undefined (invalid)', () => {
    const parsed = parse(READS);
    for (const text of ["x['z']", 'x[w]', 'this.#p', 'this.q', 'f().a']) {
      expect(entityPath(asRecord(nodeOf(parsed, 'MemberExpression', text)))).toBeUndefined();
    }
  });

  it('[EP-03] values that are no node and an identifier whose name is no string give undefined (exceptional)', () => {
    for (const value of [undefined, null, 'a.b', { type: 'Identifier', name: 5 }]) {
      expect(entityPath(value)).toBeUndefined();
    }
  });
});
