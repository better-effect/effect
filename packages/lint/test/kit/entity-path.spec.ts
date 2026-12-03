/*
@lint @EA-03
Feature: entityPath gives the dotted path of a chain of plain reads
  As a rule author
  I want the written path of a reference
  So that a codemod can name the thing it rewrites
  No `@B-` tag applies, because no ledger row covers a refactor of the repository.

  Scenario: [EP-01] an identifier and a chain of plain reads give the dotted path
    Given the identifier "a", the read "a.b.c" and the member read of "a?.b"
    When entityPath reads each
    Then they give "a", "a.b.c" and "a.b"

  Scenario: [EP-02] a computed read, a private read and a chain on this or on a call give undefined (invalid)
    Given the reads "x['z']", "x[w]", "this.#p", "this.q" and "f().a"
    When entityPath reads each
    Then each gives undefined

  Scenario: [EP-03] values that are no node and an identifier whose name is no string give undefined (exceptional)
    Given undefined, null, a plain string and an identifier record whose name is the number 5
    When entityPath reads each
    Then each gives undefined

Unit tests are generated from this BDD description.
*/

import { describe, expect, it } from '@rstest/core';
import { asRecord } from '../../src/kit/ast.ts';
import { nodeOf, parse } from '../support/parse.ts';

type Reader = (node: unknown) => string | undefined;

const isReader = (value: unknown): value is Reader => typeof value === 'function';

async function load(): Promise<Reader> {
  const found: unknown = Reflect.get(await import('../../src/kit/ast.ts'), 'entityPath');
  if (!isReader(found)) throw new Error('src/kit/ast.ts exports no entityPath');
  return found;
}

const READS =
  "a; a.b.c; a?.b; x['z']; x[w]; f().a; class Box { #p; read() { this.q; return this.#p; } }";

describe('entityPath', () => {
  it('[EP-01] an identifier and a chain of plain reads give the dotted path', async () => {
    const entityPath = await load();
    const parsed = parse(READS);
    expect(entityPath(asRecord(nodeOf(parsed, 'Identifier', 'a')))).toBe('a');
    expect(entityPath(asRecord(nodeOf(parsed, 'MemberExpression', 'a.b.c')))).toBe('a.b.c');
    expect(entityPath(asRecord(nodeOf(parsed, 'MemberExpression', 'a?.b')))).toBe('a.b');
  });

  it('[EP-02] a computed read, a private read and a chain on this or on a call give undefined (invalid)', async () => {
    const entityPath = await load();
    const parsed = parse(READS);
    for (const text of ["x['z']", 'x[w]', 'this.#p', 'this.q', 'f().a']) {
      expect(entityPath(asRecord(nodeOf(parsed, 'MemberExpression', text)))).toBeUndefined();
    }
  });

  it('[EP-03] values that are no node and an identifier whose name is no string give undefined (exceptional)', async () => {
    const entityPath = await load();
    for (const value of [undefined, null, 'a.b', { type: 'Identifier', name: 5 }]) {
      expect(entityPath(value)).toBeUndefined();
    }
  });
});
