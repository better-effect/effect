import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { panic } from '@better-effect/kernel';
import { isRecord, isString, outcomeMessage } from '@better-effect/kernel/guards';
import { MISSING_CODE, readJsonFile } from '@better-effect/tools-io';
import ts from 'typescript';

export type PublicExports = Readonly<Record<string, readonly string[]>>;

const MAX_REEXPORT_STEPS = 50;
const DEFAULT_NAME = 'default';
const SOURCE_CONDITION = '@better-effect/source';

type SourceOf = (file: string) => ts.SourceFile | undefined;

interface NamedPlace {
  readonly file: string;
  readonly name: string;
}

interface DeclaredPlace {
  readonly file: string;
  readonly names: readonly string[];
}

interface ImportedBinding {
  readonly local: string;
  readonly name: string | undefined;
  readonly specifier: ts.Expression;
}

interface PackageManifest {
  readonly folder: string;
  readonly value: unknown;
}

const isSubpath = (key: string): boolean => key.startsWith('.');

function targetOf(value: unknown): unknown {
  return isRecord(value) ? (value[SOURCE_CONDITION] ?? value[DEFAULT_NAME]) : value;
}

function targetsOf(manifest: unknown): readonly string[] {
  if (!isRecord(manifest)) return [];
  const exported = manifest['exports'];
  const subpaths = isRecord(exported) && Object.keys(exported).some(isSubpath);
  const values = subpaths ? Object.values(exported) : [exported];
  return values
    .map(targetOf)
    .filter(isString)
    .filter((target) => target.endsWith('.ts') && !target.includes('*'));
}

function manifestsOf(root: string, folder: string): readonly PackageManifest[] {
  const manifest = `packages/${folder}/package.json`;
  const read = readJsonFile(path.join(root, manifest));
  if (read.kind === 'ok') return [{ folder, value: read.value }];
  if (read.kind === 'failure' && read.error.code === MISSING_CODE) return [];
  return panic(new TypeError(`${manifest}: ${outcomeMessage(read)}`));
}

function isCommand({ value }: PackageManifest): boolean {
  return isRecord(value) && value['bin'] !== undefined;
}

function entriesOf({ folder, value }: PackageManifest): readonly string[] {
  return targetsOf(value).map((target) => path.posix.join('packages', folder, target));
}

function sourcesOf(root: string): SourceOf {
  const sources = new Map<string, ts.SourceFile | undefined>();
  return (file) => {
    const absolute = path.join(root, file);
    if (!sources.has(file) && statSync(absolute, { throwIfNoEntry: false })?.isFile() === true) {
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

function hasModifier(statement: ts.Statement, kind: ts.SyntaxKind): boolean {
  return (
    ts.canHaveModifiers(statement) &&
    (ts.getModifiers(statement) ?? []).some((modifier) => modifier.kind === kind)
  );
}

function boundNames(name: ts.BindingName): readonly string[] {
  if (ts.isIdentifier(name)) return [name.text];
  const elements: readonly ts.ArrayBindingElement[] = name.elements;
  return elements.flatMap((element) =>
    ts.isOmittedExpression(element) ? [] : boundNames(element.name),
  );
}

function declaredNames(statement: ts.Statement): readonly string[] {
  if (ts.isVariableStatement(statement)) {
    return statement.declarationList.declarations.flatMap(({ name }) => boundNames(name));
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

function exportedNames(statement: ts.Statement): readonly string[] {
  if (ts.isExportAssignment(statement)) {
    return statement.isExportEquals === true ? [] : [DEFAULT_NAME];
  }
  if (!hasModifier(statement, ts.SyntaxKind.ExportKeyword)) return [];
  return hasModifier(statement, ts.SyntaxKind.DefaultKeyword)
    ? [DEFAULT_NAME]
    : declaredNames(statement);
}

function listedNames(statement: ts.Statement, name: string): readonly string[] {
  return hasModifier(statement, ts.SyntaxKind.DefaultKeyword)
    ? [DEFAULT_NAME, ...declaredNames(statement)]
    : [name];
}

function exportListOf(statement: ts.Statement): readonly ts.ExportSpecifier[] {
  if (!ts.isExportDeclaration(statement)) return [];
  const clause = statement.exportClause;
  return clause !== undefined && ts.isNamedExports(clause) ? clause.elements : [];
}

function importsOf(statement: ts.Statement): readonly ImportedBinding[] {
  if (!ts.isImportDeclaration(statement)) return [];
  const { importClause, moduleSpecifier: specifier } = statement;
  const bindings = importClause?.namedBindings;
  const named = bindings !== undefined && ts.isNamedImports(bindings) ? bindings.elements : [];
  const whole = importClause?.name;
  const namespace = bindings !== undefined && ts.isNamespaceImport(bindings) ? [bindings] : [];
  return [
    ...(whole === undefined ? [] : [{ local: whole.text, name: DEFAULT_NAME, specifier }]),
    ...namespace.map((one) => ({ local: one.name.text, name: undefined, specifier })),
    ...named.map((one) => ({
      local: one.name.text,
      name: (one.propertyName ?? one.name).text,
      specifier,
    })),
  ];
}

function resolveThrough(
  sourceOf: SourceOf,
  { file, name }: NamedPlace,
  specifier: ts.Expression,
  steps: number,
): DeclaredPlace | undefined {
  const next = relativeModule(file, specifier);
  return next === undefined ? undefined : resolveIn(sourceOf, { file: next, name }, steps + 1);
}

function resolveLocal(
  sourceOf: SourceOf,
  source: ts.SourceFile,
  place: NamedPlace,
  steps: number,
): DeclaredPlace | undefined {
  const { file, name } = place;
  const declaring = source.statements.find((one) => declaredNames(one).includes(name));
  if (declaring !== undefined) return { file, names: listedNames(declaring, name) };
  const bound = source.statements.flatMap(importsOf).find((one) => one.local === name);
  if (bound?.name === undefined) return undefined;
  return resolveThrough(sourceOf, { file, name: bound.name }, bound.specifier, steps);
}

function moduleNames(statement: ts.Statement): readonly string[] {
  return [...declaredNames(statement), ...importsOf(statement).map(({ local }) => local)];
}

function defaultBindingOf(source: ts.SourceFile, statement: ts.Statement): string | undefined {
  if (!ts.isExportAssignment(statement) || !ts.isIdentifier(statement.expression)) return undefined;
  const { text } = statement.expression;
  return source.statements.flatMap(moduleNames).includes(text) ? text : undefined;
}

function resolveIn(
  sourceOf: SourceOf,
  place: NamedPlace,
  steps: number,
): DeclaredPlace | undefined {
  const { file, name } = place;
  const source = steps > MAX_REEXPORT_STEPS ? undefined : sourceOf(file);
  if (source === undefined) return undefined;
  const declaring = source.statements.find((one) => exportedNames(one).includes(name));
  if (declaring !== undefined) {
    const local = defaultBindingOf(source, declaring);
    return local === undefined
      ? { file, names: listedNames(declaring, name) }
      : resolveLocal(sourceOf, source, { file, name: local }, steps);
  }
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
      ...exportedNames(statement),
      ...exportListOf(statement).map((element) => element.name.text),
    ]),
  );
}

export function publicExportsOf(root: string): PublicExports {
  const manifests = packageFolders(root).flatMap((folder) => manifestsOf(root, folder));
  const commandFolders = manifests.filter(isCommand).map(({ folder }) => `packages/${folder}/`);
  const isCommandFile = (file: string): boolean =>
    commandFolders.some((folder) => file.startsWith(folder));
  const entries = manifests.filter((one) => !isCommand(one)).flatMap(entriesOf);
  const sourceOf = sourcesOf(root);
  const names = new Map<string, Set<string>>();
  for (const entry of entries) {
    for (const name of entryNames(sourceOf(entry))) {
      const place = resolveIn(sourceOf, { file: entry, name }, 0);
      if (place === undefined || isCommandFile(place.file)) continue;
      const known = names.get(place.file) ?? new Set<string>();
      for (const one of place.names) known.add(one);
      names.set(place.file, known);
    }
  }
  return Object.fromEntries(
    [...names.keys()].toSorted().map((file) => [file, [...(names.get(file) ?? [])].toSorted()]),
  );
}
