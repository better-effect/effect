import type { Context, Scope } from '@oxlint/plugins';
import { assert, describe, expect, it } from '@rstest/core';
import { asNode, asRecord, isRecord } from '../../src/kit/ast.ts';
import { collectEffectBindings, effectBindingsOf } from '../../src/kit/effect-bindings.ts';
import { importedLocalNames, scopeOf } from '../../src/kit/imports.ts';
import { findAll, nodeOf, parse } from '../support/parse.ts';

const SCOPED = 'function outer() { const inner = 1; read(inner); } read(outside);';

const isContext = (value: unknown): value is Context => isRecord(value) && 'sourceCode' in value;

function contextOf(sourceCode: unknown): Context {
  const stub: unknown = { sourceCode };
  assert(isContext(stub));
  return stub;
}

function sees(scope: Scope | null, name: string): boolean {
  let current = scope;
  while (current !== null) {
    if (current.set.has(name)) return true;
    current = current.upper;
  }
  return false;
}

function seenFrom(call: string): boolean {
  const parsed = parse(SCOPED);
  const node = asRecord(nodeOf(parsed, 'CallExpression', call));
  return sees(scopeOf(contextOf(parsed.sourceCode), node), 'inner');
}

describe('scopeOf', () => {
  it('[SO-01] scopeOf gives the scope that holds a node', () => {
    expect(seenFrom('read(inner)')).toBe(true);
  });

  it('[SO-02] a node outside the function does not see its local names (invalid)', () => {
    expect(seenFrom('read(outside)')).toBe(false);
  });

  it('[SO-03] a failing host lookup is not swallowed (exceptional)', () => {
    const sourceCode = { getScope: (): unknown => structuredClone(Symbol('no scope')) };
    const node = asRecord(nodeOf(parse('const value = 1;'), 'Program'));
    expect(() => scopeOf(contextOf(sourceCode), node)).toThrow('no scope');
  });

  it('[SO-04] an invalid host node has no scope (invalid)', () => {
    const sourceCode = { getScope: (): unknown => structuredClone(Symbol('no scope')) };
    expect(scopeOf(contextOf(sourceCode), {})).toBeNull();
  });
});

const declarationsOf = (code: string, type: string): readonly unknown[] =>
  findAll(parse(code).program, (node) => asRecord(node)['type'] === type);

describe('importedLocalNames', () => {
  it('[IL-01] importedLocalNames lists the local names of default, aliased, namespace and type imports', () => {
    const code = [
      "import base, { a as b, c } from 'x';",
      "import * as space from 'y';",
      "import type { T } from 'z';",
    ].join('\n');
    expect(declarationsOf(code, 'ImportDeclaration').map(importedLocalNames)).toStrictEqual([
      ['base', 'b', 'c'],
      ['space'],
      ['T'],
    ]);
  });

  it('[IL-02] another statement binds no imported name (invalid)', () => {
    const code = 'const a = 1; export { a };';
    const statements = [
      ...declarationsOf(code, 'VariableDeclaration'),
      ...declarationsOf(code, 'ExportNamedDeclaration'),
    ];
    expect(statements.map((statement) => importedLocalNames(statement))).toStrictEqual([[], []]);
  });

  it('[IL-03] a missing or malformed declaration binds nothing (exceptional)', () => {
    expect(importedLocalNames(undefined)).toStrictEqual([]);
    expect(importedLocalNames({ type: 'ImportDeclaration' })).toStrictEqual([]);
    const specifiers = [null, {}, { local: { name: 5 } }];
    expect(importedLocalNames({ type: 'ImportDeclaration', specifiers })).toStrictEqual([]);
  });
});

describe('effectBindingsOf', () => {
  it('[EB-01] effectBindingsOf gives the bindings of the Effect imports of a program', () => {
    const { program } = parse(
      "import { Effect, Data as Records } from 'effect';\nimport * as Plans from 'effect/Schedule';",
    );
    const found = effectBindingsOf(program);
    expect([...found.keys()]).toStrictEqual(['Effect', 'Records', 'Plans']);
    expect([...found]).toStrictEqual([...collectEffectBindings(program)]);
  });

  it('[EB-02] imports of other libraries give no binding (invalid)', () => {
    const { program } = parse("import { Effect } from 'other';");
    expect(effectBindingsOf(program).size).toBe(0);
  });

  it('[EB-03] a record that is no program has no bindings (exceptional)', () => {
    expect(effectBindingsOf(asNode({}))).toStrictEqual(new Map());
  });
});
