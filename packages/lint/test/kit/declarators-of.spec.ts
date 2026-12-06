import { describe, expect, it } from '@rstest/core';
import { asRecord } from '../../src/kit/ast.ts';
import type { NodeRecord } from '../../src/kit/ast.ts';
import { parse } from '../support/parse.ts';
import type { Parsed } from '../support/parse.ts';

type VariableDeclarationOf = (statement: unknown) => NodeRecord | undefined;
type DeclaratorsOf = (statement: unknown) => readonly unknown[];

const isVariableDeclarationOf = (value: unknown): value is VariableDeclarationOf =>
  typeof value === 'function';
const isDeclaratorsOf = (value: unknown): value is DeclaratorsOf => typeof value === 'function';

async function loadVariableDeclarationOf(): Promise<VariableDeclarationOf> {
  const specifier = new URL('../../src/kit/ast.ts', import.meta.url).pathname;
  const loaded = (await import(specifier)) as Readonly<Record<string, unknown>>;
  const found: unknown = Reflect.get(loaded, 'variableDeclarationOf');
  if (!isVariableDeclarationOf(found))
    throw new Error('src/kit/ast.ts exports no variableDeclarationOf');
  return found;
}

async function loadDeclaratorsOf(): Promise<DeclaratorsOf> {
  const specifier = new URL('../../src/kit/ast.ts', import.meta.url).pathname;
  const loaded = (await import(specifier)) as Readonly<Record<string, unknown>>;
  const found: unknown = Reflect.get(loaded, 'declaratorsOf');
  if (!isDeclaratorsOf(found)) throw new Error('src/kit/ast.ts exports no declaratorsOf');
  return found;
}

function statementsOf(parsed: Parsed): readonly NodeRecord[] {
  return parsed.program.body.map((statement) => asRecord(statement));
}

function textOf(parsed: Parsed, node: unknown): string {
  return parsed.sourceCode.getText(node as Parameters<Parsed['sourceCode']['getText']>[0]);
}

describe('variableDeclarationOf and declaratorsOf', () => {
  it('[DO-01] a declaration gives itself and its declarators in order', async () => {
    const variableDeclarationOf = await loadVariableDeclarationOf();
    const declaratorsOf = await loadDeclaratorsOf();
    const parsed = parse('const a = 1, b = 2;\nexport const c = 3;\nexport let d: number;');
    const statements = statementsOf(parsed);
    expect(statements.map((statement) => variableDeclarationOf(statement)?.['type'])).toStrictEqual(
      ['VariableDeclaration', 'VariableDeclaration', 'VariableDeclaration'],
    );
    expect(
      statements.map((statement) =>
        declaratorsOf(statement).map((declarator) => textOf(parsed, declarator)),
      ),
    ).toStrictEqual([['a = 1', 'b = 2'], ['c = 3'], ['d: number']]);
  });

  it('[DO-02] a statement that declares no variable gives nothing', async () => {
    const variableDeclarationOf = await loadVariableDeclarationOf();
    const declaratorsOf = await loadDeclaratorsOf();
    const parsed = parse(
      [
        "import { value } from './value.ts';",
        'function f() {}',
        'export default value;',
        'export { value };',
      ].join('\n'),
    );
    const statements = statementsOf(parsed);
    expect(statements).toHaveLength(4);
    for (const statement of statements) {
      expect(variableDeclarationOf(statement)).toBeUndefined();
      expect(declaratorsOf(statement)).toStrictEqual([]);
    }
  });

  it('[DO-03] a value that is no statement gives nothing and nothing throws', async () => {
    const variableDeclarationOf = await loadVariableDeclarationOf();
    const declaratorsOf = await loadDeclaratorsOf();
    for (const value of [undefined, null, 'const a = 1;']) {
      expect(variableDeclarationOf(value)).toBeUndefined();
      expect(declaratorsOf(value)).toStrictEqual([]);
    }
  });
});
