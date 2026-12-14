import path from 'node:path';
import ts from 'typescript';
import { NamedError, panic } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import {
  hasEntry,
  listProjectFolders,
  parseJsonText,
  readProjectFile,
} from '../airlocks/project-files.ts';
import type { BorderConfigError } from '../airlocks/project-files.ts';

export type PublicExports = Readonly<Record<string, readonly string[]>>;

const MAX_REEXPORT_STEPS = 50;
const SOURCE_CONDITION = '@better-effect/source';
const DEFAULT_CONDITION = 'default';
const PACKAGES_FOLDER = 'packages';
const RELATIVE_PREFIX = '.';

interface Declaring {
  readonly file: string;
  readonly name: string;
}

interface Walker {
  readonly sourceOf: (file: string) => ts.SourceFile | undefined;
}

class PackageFileError extends NamedError('PackageFileError')<{ readonly message: string }> {}

function unwrap<A>(result: SyncResult<A, BorderConfigError>, relative: string): A {
  if (result.kind === 'ok') return result.value;
  const reason = result.kind === 'failure' ? result.error.message : String(result.defect);
  return panic(new PackageFileError({ message: `${relative}: ${reason}` }));
}

function readConfigAt(root: string, relative: string): unknown {
  const text = unwrap(readProjectFile(path.join(root, relative)), relative);
  if (text === undefined) return undefined;
  return unwrap(parseJsonText(text, relative), relative);
}

function createWalker(root: string): Walker {
  const cache = new Map<string, ts.SourceFile | undefined>();
  const parse = (file: string): ts.SourceFile | undefined => {
    if (!hasEntry(path.join(root, file))) return undefined;
    const text = unwrap(readProjectFile(path.join(root, file)), file);
    return text === undefined
      ? undefined
      : ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  };
  return {
    sourceOf: (file) => {
      if (!cache.has(file)) cache.set(file, parse(file));
      return cache.get(file);
    },
  };
}

function conditionTarget(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  if (!isRecord(value)) return undefined;
  const picked = value[SOURCE_CONDITION] ?? value[DEFAULT_CONDITION];
  return typeof picked === 'string' ? picked : undefined;
}

function targetsOf(exportsField: unknown): readonly string[] {
  if (typeof exportsField === 'string') return [exportsField];
  if (!isRecord(exportsField)) return [];
  return Object.values(exportsField).flatMap((value) => {
    const target = conditionTarget(value);
    return target === undefined ? [] : [target];
  });
}

function isTypeScriptTarget(target: string): boolean {
  return target.endsWith('.ts') && !target.includes('*');
}

function entriesOfPackage(root: string, folder: string): readonly string[] {
  const manifestPath = path.posix.join(PACKAGES_FOLDER, folder, 'package.json');
  const manifest = readConfigAt(root, manifestPath);
  if (!isRecord(manifest)) return [];
  return targetsOf(manifest['exports'])
    .filter(isTypeScriptTarget)
    .map((target) => path.posix.join(PACKAGES_FOLDER, folder, target))
    .filter((entry) => hasEntry(path.join(root, entry)));
}

function packageEntriesOf(root: string): readonly string[] {
  return listProjectFolders(path.join(root, PACKAGES_FOLDER)).flatMap((folder) =>
    entriesOfPackage(root, folder),
  );
}

function hasExportKeyword(statement: ts.Statement): boolean {
  return (
    ts.canHaveModifiers(statement) &&
    (ts.getModifiers(statement) ?? []).some(
      (modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword,
    )
  );
}

function declaredNamesOf(statement: ts.Statement): readonly string[] {
  if (ts.isVariableStatement(statement)) {
    return statement.declarationList.declarations.flatMap(({ name }) =>
      ts.isIdentifier(name) ? [name.text] : [],
    );
  }
  if (
    ts.isFunctionDeclaration(statement) ||
    ts.isClassDeclaration(statement) ||
    ts.isInterfaceDeclaration(statement) ||
    ts.isTypeAliasDeclaration(statement) ||
    ts.isEnumDeclaration(statement)
  ) {
    return statement.name === undefined ? [] : [statement.name.text];
  }
  return [];
}

function exportedDeclarationNames(statement: ts.Statement): readonly string[] {
  return hasExportKeyword(statement) ? declaredNamesOf(statement) : [];
}

function relativeSpecifierOf(declaration: {
  readonly moduleSpecifier?: ts.Expression;
}): string | undefined {
  const specifier = declaration.moduleSpecifier;
  if (specifier === undefined || !ts.isStringLiteralLike(specifier)) return undefined;
  return specifier.text.startsWith(RELATIVE_PREFIX) ? specifier.text : undefined;
}

function exportSpecifiersOf(statement: ts.Statement): readonly ts.ExportSpecifier[] {
  if (!ts.isExportDeclaration(statement)) return [];
  const clause = statement.exportClause;
  return clause !== undefined && ts.isNamedExports(clause) ? [...clause.elements] : [];
}

function importSpecifiersOf(statement: ts.Statement): readonly ts.ImportSpecifier[] {
  if (!ts.isImportDeclaration(statement)) return [];
  const bindings = statement.importClause?.namedBindings;
  return bindings !== undefined && ts.isNamedImports(bindings) ? [...bindings.elements] : [];
}

function exportedNamesOf(source: ts.SourceFile): readonly string[] {
  const names = source.statements.flatMap((statement) => [
    ...exportedDeclarationNames(statement),
    ...exportSpecifiersOf(statement).map((element) => element.name.text),
  ]);
  return [...new Set(names)];
}

function declaresLocally(source: ts.SourceFile, name: string): boolean {
  return source.statements.some((statement) => declaredNamesOf(statement).includes(name));
}

function importedFrom(
  source: ts.SourceFile,
  local: string,
): { readonly specifier: string; readonly name: string } | undefined {
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement)) continue;
    const specifier = relativeSpecifierOf(statement);
    const element = importSpecifiersOf(statement).find((item) => item.name.text === local);
    if (element !== undefined && specifier !== undefined) {
      return { specifier, name: (element.propertyName ?? element.name).text };
    }
  }
  return undefined;
}

function resolveLocal(
  walker: Walker,
  file: string,
  source: ts.SourceFile,
  local: string,
  steps: number,
): Declaring | undefined {
  if (declaresLocally(source, local)) return { file, name: local };
  const imported = importedFrom(source, local);
  if (imported === undefined) return undefined;
  return resolveIn(
    walker,
    path.posix.join(path.posix.dirname(file), imported.specifier),
    imported.name,
    steps + 1,
  );
}

function resolveStatement(
  walker: Walker,
  file: string,
  source: ts.SourceFile,
  statement: ts.Statement,
  name: string,
  steps: number,
): Declaring | undefined {
  if (exportedDeclarationNames(statement).includes(name)) return { file, name };
  const element = exportSpecifiersOf(statement).find((item) => item.name.text === name);
  if (element === undefined) return undefined;
  const sourceName = (element.propertyName ?? element.name).text;
  const specifier = ts.isExportDeclaration(statement) ? relativeSpecifierOf(statement) : undefined;
  if (specifier === undefined) return resolveLocal(walker, file, source, sourceName, steps);
  return resolveIn(
    walker,
    path.posix.join(path.posix.dirname(file), specifier),
    sourceName,
    steps + 1,
  );
}

function resolveIn(
  walker: Walker,
  file: string,
  name: string,
  steps: number,
): Declaring | undefined {
  if (steps > MAX_REEXPORT_STEPS) return undefined;
  const source = walker.sourceOf(file);
  if (source === undefined) return undefined;
  for (const statement of source.statements) {
    const found = resolveStatement(walker, file, source, statement, name, steps);
    if (found !== undefined) return found;
  }
  return undefined;
}

function addDeclaring(merged: Map<string, Set<string>>, declaring: Declaring): void {
  const known = merged.get(declaring.file) ?? new Set<string>();
  known.add(declaring.name);
  merged.set(declaring.file, known);
}

export function publicExportsOf(root: string): PublicExports {
  const walker = createWalker(root);
  const merged = new Map<string, Set<string>>();
  for (const entry of packageEntriesOf(root)) {
    const source = walker.sourceOf(entry);
    if (source === undefined) continue;
    for (const name of exportedNamesOf(source)) {
      const declaring = resolveIn(walker, entry, name, 0);
      if (declaring !== undefined) addDeclaring(merged, declaring);
    }
  }
  return Object.fromEntries(
    [...merged.keys()]
      .toSorted()
      .map((file) => [file, [...(merged.get(file) ?? [])].toSorted()] as const),
  );
}
