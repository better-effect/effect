import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { panic } from '@better-effect/kernel';
import { isRecord, isString, outcomeMessage } from '@better-effect/kernel/guards';
import { MISSING_CODE, readJsonFile } from '@better-effect/tools-io';
import ts from 'typescript';

export type PublicExports = Readonly<Record<string, readonly string[]>>;

const MAX_REEXPORT_STEPS = 50;

type SourceOf = (file: string) => ts.SourceFile | undefined;

interface NamedPlace {
  readonly file: string;
  readonly name: string;
}

function targetsOf(manifest: unknown): readonly string[] {
  if (!isRecord(manifest) || manifest['bin'] !== undefined) return [];
  const exported = manifest['exports'];
  const values = isRecord(exported) ? Object.values(exported) : [exported];
  return values
    .map((value) =>
      isRecord(value) ? (value['@better-effect/source'] ?? value['default']) : value,
    )
    .filter(isString)
    .filter((target) => target.endsWith('.ts') && !target.includes('*'));
}

function publicEntriesOf(root: string, folder: string): readonly string[] {
  const manifest = `packages/${folder}/package.json`;
  const read = readJsonFile(path.join(root, manifest));
  if (read.kind === 'ok') {
    return targetsOf(read.value)
      .map((target) => path.posix.join('packages', folder, target))
      .filter((entry) => existsSync(path.join(root, entry)));
  }
  if (read.kind === 'failure' && read.error.code === MISSING_CODE) return [];
  return panic(new TypeError(`${manifest}: ${outcomeMessage(read)}`));
}

function sourcesOf(root: string): SourceOf {
  const sources = new Map<string, ts.SourceFile | undefined>();
  return (file) => {
    const absolute = path.join(root, file);
    if (!sources.has(file) && existsSync(absolute)) {
      const text = readFileSync(absolute, 'utf8');
      sources.set(file, ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true));
    }
    return sources.get(file);
  };
}

function relativeModule(file: string, specifier: ts.Expression): string | undefined {
  return ts.isStringLiteralLike(specifier) && specifier.text.startsWith('.')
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

function packageFolders(root: string): readonly string[] {
  const packages = path.join(root, 'packages');
  if (!existsSync(packages)) return [];
  return readdirSync(packages, { withFileTypes: true })
    .filter((one) => one.isDirectory())
    .map(({ name }) => name);
}

function entryNames(source: ts.SourceFile | undefined): ReadonlySet<string> {
  return new Set(
    (source?.statements ?? []).flatMap((statement) => [
      ...(isExported(statement) ? declaredNames(statement) : []),
      ...exportListOf(statement).map((element) => element.name.text),
    ]),
  );
}

export function publicExportsOf(root: string): PublicExports {
  const sourceOf = sourcesOf(root);
  const names = new Map<string, Set<string>>();
  for (const entry of packageFolders(root).flatMap((folder) => publicEntriesOf(root, folder))) {
    for (const name of entryNames(sourceOf(entry))) {
      const place = resolveIn(sourceOf, { file: entry, name }, 0);
      if (place === undefined) continue;
      names.set(place.file, (names.get(place.file) ?? new Set<string>()).add(place.name));
    }
  }
  return Object.fromEntries(
    [...names.keys()].toSorted().map((file) => [file, [...(names.get(file) ?? [])].toSorted()]),
  );
}
