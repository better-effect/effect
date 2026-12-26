import assert from 'node:assert/strict';
import { describe, expect, it } from '@rstest/core';
import {
  asNode,
  asRecord,
  declaratorsOf,
  isRecord,
  variableDeclarationOf,
} from '../../src/kit/ast.ts';
import type { NodeRecord } from '../../src/kit/ast.ts';
import { parse } from '../support/parse.ts';
import type { Parsed } from '../support/parse.ts';

function statementsOf(parsed: Parsed): readonly NodeRecord[] {
  return parsed.program.body.map((statement) => asRecord(statement));
}

function textOf(parsed: Parsed, node: unknown): string {
  assert(isRecord(node), 'the node is not a record');
  return parsed.sourceCode.getText(asNode(node));
}

describe('variableDeclarationOf and declaratorsOf', () => {
  it('[DO-01] a declaration gives itself and its declarators in order', () => {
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

  it('[DO-02] a statement that declares no variable gives nothing', () => {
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

  it('[DO-03] a value that is no statement gives nothing and nothing throws', () => {
    for (const value of [undefined, null, 'const a = 1;']) {
      expect(variableDeclarationOf(value)).toBeUndefined();
      expect(declaratorsOf(value)).toStrictEqual([]);
    }
  });
});
