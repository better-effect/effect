/*
@lint @EA-03
Feature: nameOrValueOf reads a name, or the text of a string in a name position
  As a rule author
  I want one reader for a node in a name position
  So that imports with a plain name and with a quoted name read the same way
  No `@B-` tag applies, because no ledger row covers a refactor of the repository.

  Scenario: [NV-01] an identifier, a string literal and a private identifier give their name or text
    Given an identifier, a string literal and a private identifier of parsed code
    When nameOrValueOf reads each
    Then it gives the name, the text and the name without "#"

  Scenario: [NV-02] other nodes and values that are no node give undefined (invalid)
    Given a number literal, a template literal, a call, undefined, null and a plain string
    When nameOrValueOf reads each
    Then each gives undefined

  Scenario: [NV-03] a record without a string name falls back to its string value, else undefined (exceptional)
    Given an empty record, and a record whose name is the number 5 and whose value is "x"
    When nameOrValueOf reads each
    Then they give undefined and "x"

Unit tests are generated from this BDD description.
*/

import { describe, expect, it } from '@rstest/core';
import { nodeOf, parse } from '../support/parse.ts';

type Reader = (node: unknown) => string | undefined;

const isReader = (value: unknown): value is Reader => typeof value === 'function';

async function load(): Promise<Reader> {
  const found: unknown = Reflect.get(await import('../../src/kit/ast.ts'), 'nameOrValueOf');
  if (!isReader(found)) throw new Error('src/kit/ast.ts exports no nameOrValueOf');
  return found;
}

describe('nameOrValueOf', () => {
  it('[NV-01] an identifier, a string literal and a private identifier give their name or text', async () => {
    const nameOrValueOf = await load();
    const parsed = parse("plain; 'quoted'; class Box { #hidden; read() { return this.#hidden; } }");
    expect(nameOrValueOf(nodeOf(parsed, 'Identifier', 'plain'))).toBe('plain');
    expect(nameOrValueOf(nodeOf(parsed, 'Literal', "'quoted'"))).toBe('quoted');
    expect(nameOrValueOf(nodeOf(parsed, 'PrivateIdentifier'))).toBe('hidden');
  });

  it('[NV-02] other nodes and values that are no node give undefined (invalid)', async () => {
    const nameOrValueOf = await load();
    const parsed = parse('7; `text`; make();');
    const others: readonly unknown[] = [
      nodeOf(parsed, 'Literal', '7'),
      nodeOf(parsed, 'TemplateLiteral'),
      nodeOf(parsed, 'CallExpression'),
      undefined,
      null,
      'plain',
    ];
    expect(others.map((node) => nameOrValueOf(node))).toEqual(others.map(() => undefined));
  });

  it('[NV-03] a record without a string name falls back to its string value, else undefined (exceptional)', async () => {
    const nameOrValueOf = await load();
    expect(nameOrValueOf({})).toBeUndefined();
    expect(nameOrValueOf({ name: 5, value: 'x' })).toBe('x');
  });
});
