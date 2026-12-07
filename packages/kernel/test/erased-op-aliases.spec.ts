import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from '@rstest/core';
import ts from 'typescript';
import { ALIAS_FILE, erasedOpSpellingsOf } from './support/erased-op-spellings.ts';

const SAMPLE_FILE = 'sample.ts';
const KERNEL_SRC = new URL('../src/', import.meta.url);
const CORE_SRC = new URL('../../core/src/', import.meta.url);
const UNTIL_1875 = 'kernel/src/internal/returned.ts';

const textOf = (url: URL): string => readFileSync(url, 'utf8');

const typeScriptFilesIn = (root: URL, prefix: string): readonly string[] =>
  readdirSync(root, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.ts'))
    .toSorted()
    .map((file) => `${prefix}${file}`);

const sourcesUnder = (root: URL, prefix: string) =>
  typeScriptFilesIn(root, prefix).map((file) => ({
    file,
    text: textOf(new URL(file.slice(prefix.length), root)),
  }));

const spellingsOf = (text: string) => erasedOpSpellingsOf(SAMPLE_FILE, text);

const sourceFileOf = (url: URL): ts.SourceFile =>
  ts.createSourceFile(url.pathname, textOf(url), ts.ScriptTarget.Latest, true);

const typesFile = (): ts.SourceFile => sourceFileOf(new URL('types.ts', KERNEL_SRC));

function aliasesNamed(source: ts.SourceFile, name: string): readonly ts.TypeAliasDeclaration[] {
  return source.statements.filter(
    (statement): statement is ts.TypeAliasDeclaration =>
      ts.isTypeAliasDeclaration(statement) && statement.name.text === name,
  );
}

function runContextMember(name: string): ts.PropertySignature | undefined {
  const declaration = typesFile().statements.find(
    (statement): statement is ts.InterfaceDeclaration =>
      ts.isInterfaceDeclaration(statement) && statement.name.text === 'RunContext',
  );
  return declaration?.members.find(
    (member): member is ts.PropertySignature =>
      ts.isPropertySignature(member) && member.name.getText() === name,
  );
}

function exportedTypeNames(url: URL): readonly string[] {
  return sourceFileOf(url).statements.flatMap((statement) => {
    if (!ts.isExportDeclaration(statement) || statement.exportClause === undefined) return [];
    if (!ts.isNamedExports(statement.exportClause)) return [];
    return statement.exportClause.elements.map((element) => element.name.text);
  });
}

describe('erased op aliases', () => {
  it('[regression] the detector finds Op<unknown, unknown, unknown> as a runnable spelling', () => {
    expect(spellingsOf('export type A = Op<unknown, unknown, unknown>;\n')).toEqual([
      { file: SAMPLE_FILE, line: 1, shape: 'runnable' },
    ]);
  });

  it('[regression] the detector finds Op<unknown, unknown, never> as a holding spelling', () => {
    expect(spellingsOf('export type A = Op<unknown, unknown, never>;\n')).toEqual([
      { file: SAMPLE_FILE, line: 1, shape: 'holding' },
    ]);
  });

  it('[regression] the detector ignores Op<unknown, never, never>, Op<string, unknown, unknown>, Op<unknown, unknown, R> and Op<unknown, unknown>', () => {
    const text = [
      'export type A = Op<unknown, never, never>;',
      'export type B = Op<string, unknown, unknown>;',
      'export type C<R> = Op<unknown, unknown, R>;',
      'export type D = Op<unknown, unknown>;',
      'export type E = Other<unknown, unknown, unknown>;',
    ].join('\n');
    expect(spellingsOf(text)).toEqual([]);
  });

  it('[regression] the detector ignores a string and a comment that spell an op', () => {
    const text = [
      "export const text = 'Op<unknown, unknown, unknown>';",
      '// Op<unknown, unknown, never>',
      '/** Op<unknown, unknown, unknown> */',
      'export const other = 1;',
    ].join('\n');
    expect(spellingsOf(text)).toEqual([]);
  });

  it('[regression] the detector reports the line of the spelling', () => {
    const text = [
      'export const first = 1;',
      '',
      'export function f(op: Op<unknown, unknown, never>): void {}',
      'export const g = (op: Op<unknown, unknown, unknown>): void => {};',
    ].join('\n');
    expect(spellingsOf(text)).toEqual([
      { file: SAMPLE_FILE, line: 3, shape: 'holding' },
      { file: SAMPLE_FILE, line: 4, shape: 'runnable' },
    ]);
  });

  it('[regression] the detector allows the right-hand side of AnyOp and RunnableOp in types.ts only', () => {
    const text = [
      'export type AnyOp = Op<unknown, unknown, never>;',
      'export type RunnableOp = Op<unknown, unknown, unknown>;',
      'export type Mine = Op<unknown, unknown, never>;',
    ].join('\n');
    expect(erasedOpSpellingsOf(ALIAS_FILE, text)).toEqual([
      { file: ALIAS_FILE, line: 3, shape: 'holding' },
    ]);
  });

  it('[regression] the detector reports an AnyOp or RunnableOp alias declared in another file', () => {
    const text = [
      'export type AnyOp = Op<unknown, unknown, never>;',
      'export type RunnableOp = Op<unknown, unknown, unknown>;',
    ].join('\n');
    expect(spellingsOf(text)).toEqual([
      { file: SAMPLE_FILE, line: 1, shape: 'holding' },
      { file: SAMPLE_FILE, line: 2, shape: 'runnable' },
    ]);
  });

  it('[regression] the detector reports a types.ts alias that has the shape of the other alias or sits in a module block', () => {
    const text = [
      'export type AnyOp = Op<unknown, unknown, unknown>;',
      'declare module "x" {',
      '  type RunnableOp = Op<unknown, unknown, unknown>;',
      '}',
    ].join('\n');
    expect(erasedOpSpellingsOf(ALIAS_FILE, text)).toEqual([
      { file: ALIAS_FILE, line: 1, shape: 'runnable' },
      { file: ALIAS_FILE, line: 3, shape: 'runnable' },
    ]);
  });

  it('[new] kernel and core sources spell no erased op shape outside its alias', () => {
    const sources = [
      ...sourcesUnder(KERNEL_SRC, 'kernel/src/'),
      ...sourcesUnder(CORE_SRC, 'core/src/'),
    ];
    expect(sources.length).toBeGreaterThan(0);
    const spellings = sources
      .filter(({ file }) => file !== UNTIL_1875)
      .flatMap(({ file, text }) => erasedOpSpellingsOf(file, text));
    expect(spellings.map(({ file, line, shape }) => `${file}:${String(line)} ${shape}`)).toEqual(
      [],
    );
  });

  it('[regression] types.ts declares AnyOp and RunnableOp once each, with their shapes', () => {
    const types = typesFile();
    const [anyOp, ...extraAny] = aliasesNamed(types, 'AnyOp');
    const [runnable, ...extraRunnable] = aliasesNamed(types, 'RunnableOp');
    expect(extraAny).toEqual([]);
    expect(extraRunnable).toEqual([]);
    expect(anyOp?.type.getText(types)).toBe('Op<unknown, unknown, never>');
    expect(runnable?.type.getText(types)).toBe('Op<unknown, unknown, unknown>');
  });

  it('[regression] types.ts declares Work once, as a promise of an unknown result', () => {
    const types = typesFile();
    const declarations = aliasesNamed(types, 'Work');
    expect(declarations).toHaveLength(1);
    expect(declarations[0]?.type.getText(types)).toBe('Promise<Result<unknown, unknown>>');
  });

  it('[regression] RunContext.waitUntil takes a Work', () => {
    const member = runContextMember('waitUntil');
    const written = member?.type;
    expect(written !== undefined && ts.isFunctionTypeNode(written)).toBe(true);
    const parameter =
      written !== undefined && ts.isFunctionTypeNode(written) ? written.parameters[0] : undefined;
    expect(parameter?.type?.getText()).toBe('Work');
  });

  it('[new] internal/join.ts imports Work and does not declare it', () => {
    const join = sourceFileOf(new URL('internal/join.ts', KERNEL_SRC));
    expect(aliasesNamed(join, 'Work')).toEqual([]);
    const importedFromTypes = join.statements.flatMap((statement) => {
      if (!ts.isImportDeclaration(statement)) return [];
      if (!ts.isStringLiteral(statement.moduleSpecifier)) return [];
      if (statement.moduleSpecifier.text !== '../types.ts') return [];
      const bindings = statement.importClause?.namedBindings;
      return bindings !== undefined && ts.isNamedImports(bindings)
        ? bindings.elements.map((element) => element.name.text)
        : [];
    });
    expect(importedFromTypes).toContain('Work');
  });

  it('[new] the kernel entry exports the type RunnableOp', () => {
    expect(exportedTypeNames(new URL('index.ts', KERNEL_SRC))).toContain('RunnableOp');
  });

  it('[new] the internal entry re-exports the type Work from ../types.ts', () => {
    const entry = sourceFileOf(new URL('internal/index.ts', KERNEL_SRC));
    const sources = entry.statements.flatMap((statement) => {
      if (!ts.isExportDeclaration(statement) || statement.exportClause === undefined) return [];
      if (!ts.isNamedExports(statement.exportClause)) return [];
      if (!statement.exportClause.elements.some((element) => element.name.text === 'Work'))
        return [];
      return statement.moduleSpecifier !== undefined &&
        ts.isStringLiteral(statement.moduleSpecifier)
        ? [statement.moduleSpecifier.text]
        : [];
    });
    expect(sources).toEqual(['../types.ts']);
  });
});
