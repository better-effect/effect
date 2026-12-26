import { describe, expect, it } from '@rstest/core';
import { nodeOf, parse } from '../support/parse.ts';
import { nameOrValueOf } from '../../src/kit/ast.ts';

describe('nameOrValueOf', () => {
  it('[NV-01] an identifier, a string literal and a private identifier give their name or text', () => {
    const parsed = parse("plain; 'quoted'; class Box { #hidden; read() { return this.#hidden; } }");
    expect(nameOrValueOf(nodeOf(parsed, 'Identifier', 'plain'))).toBe('plain');
    expect(nameOrValueOf(nodeOf(parsed, 'Literal', "'quoted'"))).toBe('quoted');
    expect(nameOrValueOf(nodeOf(parsed, 'PrivateIdentifier'))).toBe('hidden');
  });

  it('[NV-02] other nodes and values that are no node give undefined (invalid)', () => {
    const parsed = parse('7; `text`; make();');
    const others: readonly unknown[] = [
      nodeOf(parsed, 'Literal', '7'),
      nodeOf(parsed, 'TemplateLiteral'),
      nodeOf(parsed, 'CallExpression'),
      undefined,
      null,
      'plain',
    ];
    expect(others.map((node) => nameOrValueOf(node))).toStrictEqual(others.map(() => undefined));
  });

  it('[NV-03] a record without a string name falls back to its string value, else undefined (exceptional)', () => {
    expect(nameOrValueOf({})).toBeUndefined();
    expect(nameOrValueOf({ name: 5, value: 'x' })).toBe('x');
  });
});
