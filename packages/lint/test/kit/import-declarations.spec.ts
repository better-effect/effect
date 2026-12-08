import { describe, expect, it } from '@rstest/core';
import { parse } from '../support/parse.ts';
import { importDeclarations } from '../../src/kit/imports.ts';
import { asNode } from '../../src/kit/ast.ts';

function sourceOf(declaration: unknown): unknown {
  const source: unknown = Reflect.get(Object(declaration), 'source');
  return Reflect.get(Object(source), 'value');
}

describe('importDeclarations', () => {
  it('[ID-01] value, type, namespace and side-effect imports come back in source order', () => {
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

  it('[ID-02] re-exports, dynamic imports and other statements are left out (invalid)', () => {
    const without = parse("export { a } from 'm';\nconst later = import('n');\nconst one = 1;");
    expect(importDeclarations(without.program)).toEqual([]);
    expect(importDeclarations(parse('make();').program)).toEqual([]);
  });

  it('[ID-03] a malformed program record gives no throw and no invented entry (exceptional)', () => {
    const declaration = { type: 'ImportDeclaration' };
    expect(importDeclarations(asNode({}))).toEqual([]);
    expect(importDeclarations(asNode({ body: 'import' }))).toEqual([]);
    expect(importDeclarations(asNode({ body: [null, 7, declaration, null] }))).toEqual([
      declaration,
    ]);
  });
});
