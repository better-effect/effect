/*
@lint @EA-03
Feature: importDeclarations lists the import declarations of a program
  As a rule author
  I want the imports of a file from one place
  So that every rule that reads imports walks the program the same way
  No `@B-` tag applies, because no ledger row covers a refactor of the repository.

  Scenario: [ID-01] value, type, namespace and side-effect imports come back in source order
    Given a file with a default import, a type import, a namespace import, a side-effect import and a constant
    When importDeclarations reads its program
    Then it gives the four import declarations in source order

  Scenario: [ID-02] re-exports, dynamic imports and other statements are left out (invalid)
    Given a file with a re-export, a dynamic import and a constant, and a file without any import
    When importDeclarations reads each program
    Then each gives an empty list

  Scenario: [ID-03] a malformed program record gives no throw and no invented entry (exceptional)
    Given program records without a body, with a body that is no list, and with null and number entries beside one import declaration
    When importDeclarations reads each
    Then nothing throws, and only the import declaration is listed

Unit tests are generated from this BDD description.
*/

import { describe, expect, it } from '@rstest/core';
import { parse } from '../support/parse.ts';

type Lister = (program: unknown) => readonly unknown[];

const isLister = (value: unknown): value is Lister => typeof value === 'function';

async function load(): Promise<Lister> {
  const found: unknown = Reflect.get(
    await import('../../src/kit/imports.ts'),
    'importDeclarations',
  );
  if (!isLister(found)) throw new Error('src/kit/imports.ts exports no importDeclarations');
  return found;
}

/** The module specifier of a listed declaration. */
function sourceOf(declaration: unknown): unknown {
  const source: unknown = Reflect.get(Object(declaration), 'source');
  return Reflect.get(Object(source), 'value');
}

describe('importDeclarations', () => {
  it('[ID-01] value, type, namespace and side-effect imports come back in source order', async () => {
    const importDeclarations = await load();
    const { program } = parse(
      "import a from 'first';\nimport type { B } from 'second';\nconst d = 1;\nimport * as c from 'third';\nimport 'fourth';",
    );
    expect(importDeclarations(program).map(sourceOf)).toEqual([
      'first',
      'second',
      'third',
      'fourth',
    ]);
  });

  it('[ID-02] re-exports, dynamic imports and other statements are left out (invalid)', async () => {
    const importDeclarations = await load();
    const without = parse("export { a } from 'm';\nconst later = import('n');\nconst one = 1;");
    expect(importDeclarations(without.program)).toEqual([]);
    expect(importDeclarations(parse('make();').program)).toEqual([]);
  });

  it('[ID-03] a malformed program record gives no throw and no invented entry (exceptional)', async () => {
    const importDeclarations = await load();
    const declaration = { type: 'ImportDeclaration' };
    expect(importDeclarations({})).toEqual([]);
    expect(importDeclarations({ body: 'import' })).toEqual([]);
    expect(importDeclarations({ body: [null, 7, declaration, null] })).toEqual([declaration]);
  });
});
