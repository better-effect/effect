import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { panic } from '@better-effect/kernel';
import { isRecord, isString, outcomeMessage } from '@better-effect/kernel/guards';
import { MISSING_CODE, readJsonFile } from '@better-effect/tools-io';
import ts from 'typescript';

export type PublicExports = Readonly<Record<string, readonly string[]>>;

export const MAX_REEXPORT_STEPS = 50;

const PACKAGES = 'packages';
const MANIFEST = 'package.json';
const SOURCE_CONDITION = '@better-effect/source';
const DEFAULT_CONDITION = 'default';
const SOURCE_EXTENSION = '.ts';
const WILDCARD = '*';
const RELATIVE_SPECIFIER_START = '.';

interface NamedPlace {
  readonly file: string;
  readonly name: string;
}

type SourceOf = (file: string) => ts.SourceFile | undefined;

function targetOf(value: unknown): unknown {
  return isRecord(value) ? (value[SOURCE_CONDITION] ?? value[DEFAULT_CONDITION]) : value;
}

function targetsOf(manifest: unknown): readonly string[] {
  const exported = isRecord(manifest) ? manifest['exports'] : undefined;
  const values = isRecord(exported) ? Object.values(exported) : [exported];
  return values
    .map(targetOf)
    .filter(isString)
    .filter((target) => target.endsWith(SOURCE_EXTENSION) && !target.includes(WILDCARD));
}

function entriesOf(root: string, folder: string): readonly string[] {
  const manifest = path.posix.join(PACKAGES, folder, MANIFEST);
  const read = readJsonFile(path.join(root, manifest));
  if (read.kind === 'ok') {
    return targetsOf(read.value).map((target) => path.posix.join(PACKAGES, folder, target));
  }
  if (read.kind === 'failure' && read.error.code === MISSING_CODE) return [];
  return panic(new TypeError(`${manifest}: ${outcomeMessage(read)}`));
}

function packageFolders(root: string): readonly string[] {
  const packages = path.join(root, PACKAGES);
  if (!existsSync(packages)) return [];
  return readdirSync(packages, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
}

function parsed(root: string, file: string): ts.SourceFile | undefined {
  const absolute = path.join(root, file);
  if (!existsSync(absolute)) return undefined;
  const text = readFileSync(absolute, 'utf8');
  return ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
}

function sourcesOf(root: string): SourceOf {
  const sources = new Map<string, ts.SourceFile | undefined>();
  return (file) => {
    if (!sources.has(file)) sources.set(file, parsed(root, file));
    return sources.get(file);
  };
}

function relativeModule(file: string, specifier: ts.Expression): string | undefined {
  return ts.isStringLiteralLike(specifier) && specifier.text.startsWith(RELATIVE_SPECIFIER_START)
    ? path.posix.join(path.posix.dirname(file), specifier.text)
    : undefined;
}

function isExported(statement: ts.Statement): boolean {
  return (
    ts.canHaveModifiers(statement) &&
    (ts.getModifiers(statement) ?? []).some(
      (modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword,
    )
  );
}

function declaredNames(statement: ts.Statement): readonly string[] {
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

function exportListOf(statement: ts.Statement): readonly ts.ExportSpecifier[] {
  if (!ts.isExportDeclaration(statement)) return [];
  const clause = statement.exportClause;
  return clause !== undefined && ts.isNamedExports(clause) ? clause.elements : [];
}

function importListOf(statement: ts.Statement): readonly ts.ImportSpecifier[] {
  if (!ts.isImportDeclaration(statement)) return [];
  const bindings = statement.importClause?.namedBindings;
  return bindings !== undefined && ts.isNamedImports(bindings) ? bindings.elements : [];
}

function exportedNames(source: ts.SourceFile): readonly string[] {
  return source.statements.flatMap((statement) => [
    ...(isExported(statement) ? declaredNames(statement) : []),
    ...exportListOf(statement).map((element) => element.name.text),
  ]);
}

function resolveThrough(
  sourceOf: SourceOf,
  { file, name }: NamedPlace,
  specifier: ts.Expression,
  steps: number,
): NamedPlace | undefined {
  const next = relativeModule(file, specifier);
  return next === undefined ? undefined : resolveIn(sourceOf, { file: next, name }, steps + 1);
}

function resolveLocal(
  sourceOf: SourceOf,
  source: ts.SourceFile,
  place: NamedPlace,
  steps: number,
): NamedPlace | undefined {
  const { file, name } = place;
  if (source.statements.some((statement) => declaredNames(statement).includes(name))) return place;
  const bound = source.statements.flatMap(importListOf).find((one) => one.name.text === name);
  if (bound === undefined) return undefined;
  const imported = (bound.propertyName ?? bound.name).text;
  const { moduleSpecifier } = bound.parent.parent.parent;
  return resolveThrough(sourceOf, { file, name: imported }, moduleSpecifier, steps);
}

function resolveIn(sourceOf: SourceOf, place: NamedPlace, steps: number): NamedPlace | undefined {
  const { file, name } = place;
  const source = steps > MAX_REEXPORT_STEPS ? undefined : sourceOf(file);
  if (source === undefined) return undefined;
  const declares = source.statements.some(
    (statement) => isExported(statement) && declaredNames(statement).includes(name),
  );
  if (declares) return place;
  const listed = source.statements.flatMap(exportListOf).find((one) => one.name.text === name);
  if (listed === undefined) return undefined;
  const inner = { file, name: (listed.propertyName ?? listed.name).text };
  const { moduleSpecifier } = listed.parent.parent;
  return moduleSpecifier === undefined
    ? resolveLocal(sourceOf, source, inner, steps)
    : resolveThrough(sourceOf, inner, moduleSpecifier, steps);
}

function placesOf(sourceOf: SourceOf, entry: string): readonly NamedPlace[] {
  const source = sourceOf(entry);
  if (source === undefined) return [];
  return [...new Set(exportedNames(source))].flatMap(
    (name) => resolveIn(sourceOf, { file: entry, name }, 0) ?? [],
  );
}

export function publicExportsOf(root: string): PublicExports {
  const sourceOf = sourcesOf(root);
  const names = new Map<string, Set<string>>();
  for (const entry of packageFolders(root).flatMap((folder) => entriesOf(root, folder))) {
    for (const { file, name } of placesOf(sourceOf, entry)) {
      const known = names.get(file) ?? new Set<string>();
      names.set(file, known.add(name));
    }
  }
  return Object.fromEntries(
    [...names.keys()].toSorted().map((file) => [file, [...(names.get(file) ?? [])].toSorted()]),
  );
}
