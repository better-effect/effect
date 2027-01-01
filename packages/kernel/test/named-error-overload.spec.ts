import { readFileSync } from 'node:fs';
import { describe, expect, it } from '@rstest/core';
import ts from 'typescript';
import { TimeoutLimitError } from '../src/named-error.ts';
import { parsedSource } from './support/erased-op-spellings.ts';

const SOURCE_URL = new URL('../src/named-error.ts', import.meta.url);
const SAMPLE_FILE = 'sample.ts';
const NAMED_ERROR = 'NamedError';
const NAMED_ERROR_CONSTRUCTOR = 'NamedErrorConstructor';
const PANIC_MODULE = './panic.ts';
const EXPORTED_NAMES: readonly string[] = [
  NAMED_ERROR,
  NAMED_ERROR_CONSTRUCTOR,
  'TimeoutLimitError',
];

const OVERLOADED_SAMPLE = [
  'export function NamedError<Name extends string>(name: Name): Ctor<Name>;',
  'export function NamedError(name: string): Ctor<string> {',
  '  return build(name);',
  '}',
].join('\n');
const SINGLE_SAMPLE =
  'export function NamedError(tag: string): Ctor<string> {\n  return build(tag);\n}';
const UNRELATED_SAMPLE = 'export function other(name: string): string {\n  return name;\n}';

const sourceText = readFileSync(SOURCE_URL, 'utf8');

function nodesOf<T extends ts.Node>(
  source: ts.SourceFile,
  guard: (node: ts.Node) => node is T,
): readonly T[] {
  const found: T[] = [];
  const visit = (node: ts.Node): void => {
    if (guard(node)) found.push(node);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

const sampleOf = (text: string): ts.SourceFile => parsedSource(SAMPLE_FILE, text);

const namedErrorFunctions = (source: ts.SourceFile): readonly ts.FunctionDeclaration[] =>
  source.statements
    .filter(ts.isFunctionDeclaration)
    .filter((declaration) => declaration.name?.text === NAMED_ERROR);

const parameterNames = (declaration: ts.FunctionDeclaration): readonly string[] =>
  declaration.parameters.map((parameter) =>
    ts.isIdentifier(parameter.name) ? parameter.name.text : '',
  );

const typeParameterNames = (
  declaration: ts.FunctionDeclaration | ts.InterfaceDeclaration | ts.TypeAliasDeclaration,
): readonly string[] => (declaration.typeParameters ?? []).map((parameter) => parameter.name.text);

function typeParametersOfDeclared(
  source: ts.SourceFile,
  name: string,
): readonly string[] | undefined {
  const declaration = source.statements.find(
    (statement) =>
      (ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement)) &&
      statement.name.text === name,
  );
  return declaration !== undefined &&
    (ts.isInterfaceDeclaration(declaration) || ts.isTypeAliasDeclaration(declaration))
    ? typeParameterNames(declaration)
    : undefined;
}

const typePredicates = (source: ts.SourceFile): readonly ts.TypePredicateNode[] =>
  nodesOf(source, ts.isTypePredicateNode);

const importedModules = (source: ts.SourceFile): readonly string[] =>
  source.statements
    .filter(ts.isImportDeclaration)
    .map((statement) =>
      ts.isStringLiteral(statement.moduleSpecifier) ? statement.moduleSpecifier.text : '',
    );

const isConstAssertion = (node: ts.AsExpression): boolean =>
  ts.isTypeReferenceNode(node.type) &&
  ts.isIdentifier(node.type.typeName) &&
  node.type.typeName.text === 'const';

const isAnyKeyword = (node: ts.Node): node is ts.KeywordTypeNode<ts.SyntaxKind.AnyKeyword> =>
  node.kind === ts.SyntaxKind.AnyKeyword;

function assertionsOf(source: ts.SourceFile): readonly ts.Node[] {
  return [
    ...nodesOf(source, ts.isAsExpression).filter((node) => !isConstAssertion(node)),
    ...nodesOf(source, ts.isTypeAssertionExpression),
    ...nodesOf(source, ts.isNonNullExpression),
  ];
}

const anyKeywordsOf = (source: ts.SourceFile): readonly ts.Node[] => nodesOf(source, isAnyKeyword);

const identifierTexts = (source: ts.SourceFile): readonly string[] =>
  nodesOf(source, ts.isIdentifier).map((identifier) => identifier.text);

function exportedNames(source: ts.SourceFile): readonly string[] {
  const isExported = (statement: ts.Statement): boolean =>
    ts.canHaveModifiers(statement) &&
    (ts.getModifiers(statement) ?? []).some(
      (modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword,
    );
  return source.statements.filter(isExported).flatMap((statement) => {
    if (ts.isVariableStatement(statement)) {
      return statement.declarationList.declarations.flatMap((declaration) =>
        ts.isIdentifier(declaration.name) ? [declaration.name.text] : [],
      );
    }
    if (
      ts.isFunctionDeclaration(statement) ||
      ts.isClassDeclaration(statement) ||
      ts.isInterfaceDeclaration(statement) ||
      ts.isTypeAliasDeclaration(statement)
    ) {
      return statement.name === undefined ? [] : [statement.name.text];
    }
    return [];
  });
}

const kernelSource = parsedSource('src/named-error.ts', sourceText);
const kernelFunctions = namedErrorFunctions(kernelSource);

describe('named error overload', () => {
  it('[DL-334] NamedError is one overload with no body, then one implementation', () => {
    expect(kernelFunctions).toHaveLength(2);
    expect(kernelFunctions.map((declaration) => declaration.body === undefined)).toStrictEqual([
      true,
      false,
    ]);
  });

  it('[DL-334] the overload names its parameter name', () => {
    const [overload] = kernelFunctions;
    expect(overload === undefined ? [] : parameterNames(overload)).toStrictEqual(['name']);
  });

  it('[DL-334] the overload names its type parameter Name', () => {
    const [overload] = kernelFunctions;
    expect(overload === undefined ? [] : typeParameterNames(overload)).toStrictEqual(['Name']);
  });

  it('[DL-334] the file keeps no identifier called tag or Tag', () => {
    const left = identifierTexts(kernelSource).filter((text) => text === 'tag' || text === 'Tag');
    expect(left).toStrictEqual([]);
  });

  it('[DL-334] the interface NamedError and the type NamedErrorConstructor name their type parameter Name', () => {
    expect(typeParametersOfDeclared(kernelSource, NAMED_ERROR)).toStrictEqual(['Name']);
    expect(typeParametersOfDeclared(kernelSource, NAMED_ERROR_CONSTRUCTOR)).toStrictEqual(['Name']);
  });

  it('[DL-334] the file has no function with a type predicate return type', () => {
    expect(typePredicates(kernelSource).map((node) => node.getText(kernelSource))).toStrictEqual(
      [],
    );
  });

  it('[DL-334] the file does not import the panic module', () => {
    expect(importedModules(kernelSource)).not.toContain(PANIC_MODULE);
  });

  it('[regression] [DL-334] the file has no as assertion, no non-null assertion and no any', () => {
    expect(assertionsOf(kernelSource)).toStrictEqual([]);
    expect(anyKeywordsOf(kernelSource)).toStrictEqual([]);
  });

  it('[regression] [DL-334] the file still exports NamedError, NamedErrorConstructor and TimeoutLimitError', () => {
    const exported = exportedNames(kernelSource);
    for (const name of EXPORTED_NAMES) expect(exported).toContain(name);
  });

  it('[regression] [DL-334] TimeoutLimitError keeps its timeout message', () => {
    expect(new TimeoutLimitError({ ms: 5 }).message).toBe('timed out after 5 ms');
  });
});

describe('named error overload helpers', () => {
  it('[regression] [DL-334] a lone function with no overload has one declaration and a tag parameter', () => {
    const functions = namedErrorFunctions(sampleOf(SINGLE_SAMPLE));
    expect(functions).toHaveLength(1);
    expect(functions.map((declaration) => declaration.body === undefined)).toStrictEqual([false]);
    expect(functions.flatMap(parameterNames)).toStrictEqual(['tag']);
  });

  it('[regression] [DL-334] an overload and an implementation are told apart and give name and Name', () => {
    const functions = namedErrorFunctions(sampleOf(OVERLOADED_SAMPLE));
    expect(functions.map((declaration) => declaration.body === undefined)).toStrictEqual([
      true,
      false,
    ]);
    expect(functions.flatMap(parameterNames)).toStrictEqual(['name', 'name']);
    expect(functions.flatMap(typeParameterNames)).toStrictEqual(['Name']);
  });

  it('[regression] [DL-334] a source with no NamedError function reports an empty result', () => {
    expect(namedErrorFunctions(sampleOf(UNRELATED_SAMPLE))).toStrictEqual([]);
    expect(namedErrorFunctions(sampleOf(''))).toStrictEqual([]);
  });

  it('[regression] [DL-334] a declaration that is missing reports no type parameters', () => {
    expect(typeParametersOfDeclared(sampleOf(UNRELATED_SAMPLE), NAMED_ERROR)).toBeUndefined();
    expect(
      typeParametersOfDeclared(
        sampleOf('export type NamedErrorConstructor<Name extends string> = Name;'),
        NAMED_ERROR_CONSTRUCTOR,
      ),
    ).toStrictEqual(['Name']);
    expect(
      typeParametersOfDeclared(
        sampleOf('export interface NamedErrorConstructor {}'),
        NAMED_ERROR_CONSTRUCTOR,
      ),
    ).toStrictEqual([]);
  });

  it('[regression] [DL-334] a type predicate is found in a function and in a method signature', () => {
    const text = [
      'function isText(value: unknown): value is string { return true; }',
      'interface Guard { check(value: unknown): value is number }',
      'function plain(value: unknown): boolean { return true; }',
    ].join('\n');
    expect(typePredicates(sampleOf(text))).toHaveLength(2);
    expect(typePredicates(sampleOf(UNRELATED_SAMPLE))).toStrictEqual([]);
  });

  it('[regression] [DL-334] an import of the panic module is listed with every other import', () => {
    const text = "import { panic } from './panic.ts';\nimport type { Op } from './types.ts';";
    expect(importedModules(sampleOf(text))).toStrictEqual([PANIC_MODULE, './types.ts']);
    expect(importedModules(sampleOf(''))).toStrictEqual([]);
  });

  it('[regression] [DL-334] an as, an angle-bracket and a non-null assertion are found, as const and satisfies are not', () => {
    const found = [
      'export const a = value as Shape;',
      'export const b = <Shape>value;',
      'export const c = value!;',
    ];
    for (const text of found) expect(assertionsOf(sampleOf(text))).toHaveLength(1);
    const allowed = [
      "export const d = ['x'] as const;",
      'export const e = { id: 1 } satisfies Shape;',
    ];
    for (const text of allowed) expect(assertionsOf(sampleOf(text))).toStrictEqual([]);
  });

  it('[regression] [DL-334] an any keyword is found in a type and a source with no any reports none', () => {
    expect(anyKeywordsOf(sampleOf('export let a: any;'))).toHaveLength(1);
    expect(anyKeywordsOf(sampleOf('export let a: unknown;'))).toStrictEqual([]);
  });

  it('[regression] [DL-334] exported names cover functions, classes, types and variables but not private ones', () => {
    const text = [
      'export function f(): void {}',
      'export class C {}',
      'export interface I {}',
      'export type T = string;',
      'export const v = 1, w = 2;',
      'const hidden = 3;',
      'function inner(): void {}',
    ].join('\n');
    expect(exportedNames(sampleOf(text))).toStrictEqual(['f', 'C', 'I', 'T', 'v', 'w']);
    expect(exportedNames(sampleOf(''))).toStrictEqual([]);
  });

  it('[regression] [DL-334] the identifiers tag and Tag are found by name only', () => {
    const texts = identifierTexts(sampleOf("export const tag: string = 'Tag';"));
    expect(texts).toContain('tag');
    expect(texts).not.toContain('Tag');
  });
});
