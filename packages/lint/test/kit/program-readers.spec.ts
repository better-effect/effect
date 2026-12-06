import type { Context, Node, Scope } from '@oxlint/plugins';
import { describe, expect, it } from '@rstest/core';
import { asNode, asRecord } from '../../src/kit/ast.ts';
import type { NodeRecord } from '../../src/kit/ast.ts';
import { collectEffectBindings } from '../../src/kit/effect-bindings.ts';
import type { EffectBinding } from '../../src/kit/effect-bindings.ts';
import { findAll, nodeOf, parse } from '../support/parse.ts';
import type { Parsed } from '../support/parse.ts';

type ScopeReader = (context: Context, node: NodeRecord) => Scope | null;
type NamesReader = (statement: unknown) => readonly string[];
type BindingsReader = (program: Node) => ReadonlyMap<string, EffectBinding>;

const isScopeReader = (value: unknown): value is ScopeReader => typeof value === 'function';
const isNamesReader = (value: unknown): value is NamesReader => typeof value === 'function';
const isBindingsReader = (value: unknown): value is BindingsReader => typeof value === 'function';

async function scopeReader(): Promise<ScopeReader> {
  const found: unknown = Reflect.get(await import('../../src/kit/imports.ts'), 'scopeOf');
  if (!isScopeReader(found)) throw new Error('src/kit/imports.ts exports no scopeOf');
  return found;
}

async function namesReader(): Promise<NamesReader> {
  const found: unknown = Reflect.get(
    await import('../../src/kit/imports.ts'),
    'importedLocalNames',
  );
  if (!isNamesReader(found)) throw new Error('src/kit/imports.ts exports no importedLocalNames');
  return found;
}

async function bindingsReader(): Promise<BindingsReader> {
  const found: unknown = Reflect.get(
    await import('../../src/kit/effect-bindings.ts'),
    'effectBindingsOf',
  );
  if (!isBindingsReader(found)) {
    throw new Error('src/kit/effect-bindings.ts exports no effectBindingsOf');
  }
  return found;
}

const SCOPED = 'function outer() { const inner = 1; read(inner); } read(outside);';

const contextOf = (parsed: Parsed): Context =>
  ({ sourceCode: parsed.sourceCode }) as unknown as Context;

/** True when `name` is declared in `scope` or above it. */
function sees(scope: Scope | null, name: string): boolean {
  let current = scope;
  while (current !== null) {
    if (current.set.has(name)) return true;
    current = current.upper;
  }
  return false;
}

async function seenFrom(call: string): Promise<boolean> {
  const scopeOf = await scopeReader();
  const parsed = parse(SCOPED);
  const node = asRecord(nodeOf(parsed, 'CallExpression', call));
  return sees(scopeOf(contextOf(parsed), node), 'inner');
}

describe('scopeOf', () => {
  it('[SO-01] scopeOf gives the scope that holds a node', async () => {
    expect(await seenFrom('read(inner)')).toBe(true);
  });

  it('[SO-02] a node outside the function does not see its local names (invalid)', async () => {
    expect(await seenFrom('read(outside)')).toBe(false);
  });

  it('[SO-03] a failing host lookup is not swallowed (exceptional)', async () => {
    const scopeOf = await scopeReader();
    const sourceCode = {
      getScope: (): never => {
        throw new Error('no scope');
      },
    };
    expect(() => scopeOf({ sourceCode } as unknown as Context, {})).toThrow('no scope');
  });
});

const declarationsOf = (code: string, type: string): readonly unknown[] =>
  findAll(
    parse(code).program,
    (node) => (node as unknown as { readonly type: string }).type === type,
  );

describe('importedLocalNames', () => {
  it('[IL-01] importedLocalNames lists the local names of default, aliased, namespace and type imports', async () => {
    const importedLocalNames = await namesReader();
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

  it('[IL-02] another statement binds no imported name (invalid)', async () => {
    const importedLocalNames = await namesReader();
    const code = 'const a = 1; export { a };';
    const statements = [
      ...declarationsOf(code, 'VariableDeclaration'),
      ...declarationsOf(code, 'ExportNamedDeclaration'),
    ];
    expect(statements.map((statement) => importedLocalNames(statement))).toStrictEqual([[], []]);
  });

  it('[IL-03] a missing or malformed declaration binds nothing (exceptional)', async () => {
    const importedLocalNames = await namesReader();
    expect(importedLocalNames(undefined)).toStrictEqual([]);
    expect(importedLocalNames({ type: 'ImportDeclaration' })).toStrictEqual([]);
    const specifiers = [null, {}, { local: { name: 5 } }];
    expect(importedLocalNames({ type: 'ImportDeclaration', specifiers })).toStrictEqual([]);
  });
});

describe('effectBindingsOf', () => {
  it('[EB-01] effectBindingsOf gives the bindings of the Effect imports of a program', async () => {
    const effectBindingsOf = await bindingsReader();
    const { program } = parse(
      "import { Effect, Data as Records } from 'effect';\nimport * as Plans from 'effect/Schedule';",
    );
    const found = effectBindingsOf(program);
    expect([...found.keys()]).toStrictEqual(['Effect', 'Records', 'Plans']);
    expect([...found]).toStrictEqual([...collectEffectBindings(program)]);
  });

  it('[EB-02] imports of other libraries give no binding (invalid)', async () => {
    const effectBindingsOf = await bindingsReader();
    const { program } = parse("import { Effect } from 'other';");
    expect(effectBindingsOf(program).size).toBe(0);
  });

  it('[EB-03] a record that is no program is an error (exceptional)', async () => {
    const effectBindingsOf = await bindingsReader();
    expect(() => effectBindingsOf(asNode({}))).toThrow(TypeError);
  });
});
