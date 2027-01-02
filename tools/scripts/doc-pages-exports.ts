import { NamedError, panic } from '@better-effect/core';
import { unaliasedSymbol } from '@better-effect/tools-io/typescript-source';
import path from 'node:path';
import ts from 'typescript';
import { MISSING_SUMMARY } from './doc-pages-model.ts';
import type { EntryRead, PageKind, PageSpec } from './doc-pages-model.ts';
import { firstSentence } from './doc-pages-render.ts';

export const PAGE_COMPILER_OPTIONS: ts.CompilerOptions = {
  target: ts.ScriptTarget.ES2023,
  module: ts.ModuleKind.NodeNext,
  moduleResolution: ts.ModuleResolutionKind.NodeNext,
  customConditions: ['@better-effect/source'],
  allowImportingTsExtensions: true,
  declaration: true,
  emitDeclarationOnly: true,
  skipLibCheck: true,
  types: [],
};

export const MAX_ALIAS_STEPS = 50;

const WILDCARD_TEXT = 're-exports with a wildcard; list the names (DL-264)';
const WHITESPACE_PATTERN = /\s+/gu;
const SOURCE_SUFFIX_PATTERN = /\.ts$/u;
const DECLARATION_SUFFIX = '.d.ts';
const DEFAULT_NAME = 'default';
const PARENT_FOLDER = '..';
const NODE_MODULES = 'node_modules';
const POSIX_SEPARATOR = '/';
const FIRST_LINE = 1;
const LINK_NAME = 'linkName';
const LINK_TEXT = 'linkText';
const LABEL_MARK = '|';

export class EntryReadError extends NamedError('EntryReadError')<{ readonly message: string }> {}

interface Located {
  readonly file: string;
  readonly line: number;
  readonly name: string;
  readonly text: string;
}

interface Reader {
  readonly checker: ts.TypeChecker;
  readonly packageDir: string;
  readonly emitted: ReadonlyMap<string, ts.SourceFile>;
}

type NamedStatement =
  | ts.FunctionDeclaration
  | ts.ClassDeclaration
  | ts.InterfaceDeclaration
  | ts.TypeAliasDeclaration
  | ts.EnumDeclaration
  | ts.ModuleDeclaration;

function compareCodeUnits(left: string, right: string): number {
  if (left < right) return -1;
  return left > right ? 1 : 0;
}

function compareLocated(left: Located, right: Located): number {
  const steps = [
    compareCodeUnits(left.file, right.file),
    left.line - right.line,
    compareCodeUnits(left.name, right.name),
    compareCodeUnits(left.text, right.text),
  ];
  return steps.find((step) => step !== 0) ?? 0;
}

function insidePackage(packageDir: string, file: string): boolean {
  const relative = path.relative(packageDir, file);
  const parts = relative.split(path.sep);
  return (
    relative !== '' &&
    !path.isAbsolute(relative) &&
    parts[0] !== PARENT_FOLDER &&
    !parts.includes(NODE_MODULES)
  );
}

function located(packageDir: string, node: ts.Node, name: string, text: string): Located {
  const source = node.getSourceFile();
  return {
    file: path.relative(packageDir, source.fileName).replaceAll(path.sep, POSIX_SEPARATOR),
    line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + FIRST_LINE,
    name,
    text,
  };
}

function problemLines(problems: readonly Located[]): readonly string[] {
  const lines = problems
    .toSorted(compareLocated)
    .map((problem) => `${problem.file}:${String(problem.line)} ${problem.text}`);
  return [...new Set(lines)];
}

function aliasChain(checker: ts.TypeChecker, symbol: ts.Symbol): readonly ts.Symbol[] {
  const chain: ts.Symbol[] = [];
  let current: ts.Symbol | undefined = symbol;
  while (
    current !== undefined &&
    (current.flags & ts.SymbolFlags.Alias) !== 0 &&
    chain.length < MAX_ALIAS_STEPS
  ) {
    chain.push(current);
    current = checker.getImmediateAliasedSymbol(current);
  }
  return chain;
}

function isWildcardExport(statement: ts.Statement): boolean {
  return (
    ts.isExportDeclaration(statement) &&
    statement.moduleSpecifier !== undefined &&
    (statement.exportClause === undefined || ts.isNamespaceExport(statement.exportClause))
  );
}

function wildcardProblems(
  program: ts.Program,
  reader: Reader,
  exported: readonly ts.Symbol[],
): readonly string[] {
  const stars = program
    .getSourceFiles()
    .filter((file) => !file.isDeclarationFile && insidePackage(reader.packageDir, file.fileName))
    .flatMap((file) => file.statements.filter(isWildcardExport));
  const namespaces = exported
    .flatMap((symbol) => aliasChain(reader.checker, symbol))
    .flatMap((symbol) => symbol.declarations ?? [])
    .filter((node) => ts.isNamespaceImport(node) || ts.isNamespaceExport(node))
    .filter((node) => insidePackage(reader.packageDir, node.getSourceFile().fileName));
  return problemLines(
    [...stars, ...namespaces].map((node) => located(reader.packageDir, node, '', WILDCARD_TEXT)),
  );
}

function keptName(resolved: ts.Symbol, names: readonly string[]): string {
  const declared = names.find((name) => name === resolved.name);
  return declared ?? names.toSorted(compareCodeUnits)[0] ?? resolved.name;
}

function secondNames(reader: Reader, group: readonly ts.Symbol[], resolved: ts.Symbol): Located[] {
  const kept = keptName(
    resolved,
    group.map((symbol) => symbol.name),
  );
  return group
    .filter((symbol) => symbol.name !== kept)
    .flatMap((symbol) => {
      const [declaration] = symbol.declarations ?? [];
      const text = `exports ${symbol.name} as a second name of ${kept}; keep one public name (DL-265)`;
      return declaration === undefined
        ? []
        : [located(reader.packageDir, declaration, symbol.name, text)];
    });
}

function aliasProblems(reader: Reader, exported: readonly ts.Symbol[]): readonly string[] {
  const groups = Map.groupBy(exported, (symbol) => unaliasedSymbol(reader.checker, symbol));
  const problems = [...groups.entries()]
    .filter(([, group]) => group.length > 1)
    .flatMap(([resolved, group]) => secondNames(reader, group, resolved));
  return problemLines(problems);
}

function hasCallSignature(checker: ts.TypeChecker, symbol: ts.Symbol): boolean {
  const declaration = symbol.valueDeclaration ?? symbol.declarations?.[0];
  return (
    declaration !== undefined &&
    checker.getTypeOfSymbolAtLocation(symbol, declaration).getCallSignatures().length > 0
  );
}

function kindOf(checker: ts.TypeChecker, resolved: ts.Symbol): PageKind {
  if ((resolved.flags & ts.SymbolFlags.Value) === 0) return 'type';
  const plain = (resolved.flags & ts.SymbolFlags.Type) === 0;
  return plain && hasCallSignature(checker, resolved) ? 'function' : 'other';
}

function isTypeOnly(checker: ts.TypeChecker, symbol: ts.Symbol, resolved: ts.Symbol): boolean {
  return (
    (resolved.flags & ts.SymbolFlags.Value) !== 0 &&
    aliasChain(checker, symbol)
      .flatMap((link) => link.declarations ?? [])
      .some((node) => ts.isTypeOnlyImportOrExportDeclaration(node))
  );
}

function textOfPart(
  part: ts.SymbolDisplayPart,
  index: number,
  parts: readonly ts.SymbolDisplayPart[],
): string {
  const isLabel = part.kind === LINK_TEXT && parts[index - 1]?.kind === LINK_NAME;
  return isLabel && !part.text.trimStart().startsWith(LABEL_MARK)
    ? ` ${LABEL_MARK} ${part.text}`
    : part.text;
}

function summaryOf(checker: ts.TypeChecker, resolved: ts.Symbol): string {
  const text = resolved
    .getDocumentationComment(checker)
    .map(textOfPart)
    .join('')
    .replaceAll(WHITESPACE_PATTERN, ' ')
    .trim();
  const sentence = firstSentence(text);
  return sentence === '' ? MISSING_SUMMARY : sentence;
}

function isNamedStatement(statement: ts.Statement): statement is NamedStatement {
  return (
    ts.isFunctionDeclaration(statement) ||
    ts.isClassDeclaration(statement) ||
    ts.isInterfaceDeclaration(statement) ||
    ts.isTypeAliasDeclaration(statement) ||
    ts.isEnumDeclaration(statement) ||
    ts.isModuleDeclaration(statement)
  );
}

function declaresName(statement: ts.Statement, name: string): boolean {
  if (ts.isVariableStatement(statement)) {
    return statement.declarationList.declarations.some(
      (declaration) => ts.isIdentifier(declaration.name) && declaration.name.text === name,
    );
  }
  return isNamedStatement(statement) && (statement.name?.text ?? DEFAULT_NAME) === name;
}

function printedDeclarations(file: ts.SourceFile | undefined, name: string): readonly string[] {
  if (file === undefined) return [];
  const printer = ts.createPrinter({ removeComments: true });
  return file.statements
    .filter((statement) => declaresName(statement, name))
    .map((statement) => printer.printNode(ts.EmitHint.Unspecified, statement, file));
}

function signatureOf(reader: Reader, resolved: ts.Symbol): readonly string[] {
  const files = new Set(
    (resolved.declarations ?? []).map((declaration) => declaration.getSourceFile().fileName),
  );
  return [...files].flatMap((file) =>
    printedDeclarations(
      reader.emitted.get(file.replace(SOURCE_SUFFIX_PATTERN, DECLARATION_SUFFIX)),
      resolved.name,
    ),
  );
}

function specOf(reader: Reader, symbol: ts.Symbol): PageSpec {
  const resolved = unaliasedSymbol(reader.checker, symbol);
  return {
    name: symbol.name,
    kind: kindOf(reader.checker, resolved),
    typeOnly: isTypeOnly(reader.checker, symbol, resolved),
    summary: summaryOf(reader.checker, resolved),
    signature: signatureOf(reader, resolved),
  };
}

function emitDeclarations(program: ts.Program): ReadonlyMap<string, ts.SourceFile> {
  const emitted = new Map<string, ts.SourceFile>();
  program.emit(
    undefined,
    (fileName, text) => {
      emitted.set(fileName, ts.createSourceFile(fileName, text, ts.ScriptTarget.ES2023, true));
    },
    undefined,
    true,
  );
  return emitted;
}

function exportsOf(checker: ts.TypeChecker, entry: ts.SourceFile): readonly ts.Symbol[] {
  const moduleSymbol = checker.getSymbolAtLocation(entry);
  return moduleSymbol === undefined ? [] : checker.getExportsOfModule(moduleSymbol);
}

export function readPageSpecs(packageDir: string, entryFile: string): EntryRead {
  const first = ts.createProgram([entryFile], PAGE_COMPILER_OPTIONS);
  const outside = first
    .getSourceFiles()
    .filter((file) => !file.isDeclarationFile && first.isSourceFileFromExternalLibrary(file))
    .map((file) => file.fileName);
  const program = ts.createProgram([entryFile, ...outside], PAGE_COMPILER_OPTIONS);
  const entry = program.getSourceFile(entryFile);
  if (entry === undefined) {
    return panic(
      new EntryReadError({
        message: `package ${path.basename(packageDir)}: cannot read the entry file ${entryFile}`,
      }),
    );
  }
  const checker = program.getTypeChecker();
  const exported = exportsOf(checker, entry);
  const reader: Reader = { checker, packageDir, emitted: new Map() };
  const wildcards = wildcardProblems(program, reader, exported);
  if (wildcards.length > 0) return { specs: [], problems: wildcards };
  const ready: Reader = { ...reader, emitted: emitDeclarations(program) };
  const specs = exported
    .map((symbol) => specOf(ready, symbol))
    .toSorted((left, right) => compareCodeUnits(left.name, right.name));
  return { specs, problems: aliasProblems(ready, exported) };
}
