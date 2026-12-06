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
    expect(importDeclarations(program).map(sourceOf)).toStrictEqual([
      'first',
      'second',
      'third',
      'fourth',
    ]);
  });

  it('[ID-02] re-exports, dynamic imports and other statements are left out (invalid)', async () => {
    const importDeclarations = await load();
    const without = parse("export { a } from 'm';\nconst later = import('n');\nconst one = 1;");
    expect(importDeclarations(without.program)).toStrictEqual([]);
    expect(importDeclarations(parse('make();').program)).toStrictEqual([]);
  });

  it('[ID-03] a malformed program record gives no throw and no invented entry (exceptional)', async () => {
    const importDeclarations = await load();
    const declaration = { type: 'ImportDeclaration' };
    expect(importDeclarations({})).toStrictEqual([]);
    expect(importDeclarations({ body: 'import' })).toStrictEqual([]);
    expect(importDeclarations({ body: [null, 7, declaration, null] })).toStrictEqual([declaration]);
  });
});
