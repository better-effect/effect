import { err, ok } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import ts from 'typescript';
import { parseSource } from '@better-effect/tools-io/typescript-source';
import type { TreeError } from './export-drift-error.ts';
import type { ModuleFile, PinnedTree } from './export-drift-tree.ts';

export interface ModuleExports {
  readonly names: ReadonlyMap<string, boolean>;
  readonly outside: boolean;
}

interface Binding {
  readonly id: string;
  readonly internal: boolean;
}

type Source =
  | { readonly kind: 'own'; readonly binding: Binding }
  | { readonly kind: 'namespace'; readonly specifier: string }
  | { readonly kind: 'from'; readonly specifier: string; readonly name: string };

interface Surface {
  readonly explicit: ReadonlyMap<string, Source>;
  readonly stars: readonly string[];
}

type Locals = ReadonlyMap<string, Source>;

type Resolution = Binding | 'ambiguous' | 'outside' | undefined;

interface Release {
  readonly tree: PinnedTree;
  readonly surfaceOf: (file: string) => Surface;
  readonly refusals: TreeError[];
}

const DEFAULT = 'default';

const isInternal = (node: ts.Node): boolean =>
  ts.getJSDocTags(node).some((tag) => tag.tagName.text === 'internal');

const hasModifier = (node: ts.Node, kind: ts.SyntaxKind): boolean =>
  ts.canHaveModifiers(node) && (ts.getModifiers(node) ?? []).some((mod) => mod.kind === kind);

function boundNames(name: ts.BindingName): readonly string[] {
  if (ts.isIdentifier(name)) return [name.text];
  return name.elements.flatMap((element) =>
    ts.isBindingElement(element) ? boundNames(element.name) : [],
  );
}

type Named =
  | ts.FunctionDeclaration
  | ts.ClassDeclaration
  | ts.InterfaceDeclaration
  | ts.TypeAliasDeclaration
  | ts.EnumDeclaration
  | ts.ModuleDeclaration
  | ts.ImportEqualsDeclaration;

const isNamed = (node: ts.Statement): node is Named =>
  ts.isFunctionDeclaration(node) ||
  ts.isClassDeclaration(node) ||
  ts.isInterfaceDeclaration(node) ||
  ts.isTypeAliasDeclaration(node) ||
  ts.isEnumDeclaration(node) ||
  ts.isModuleDeclaration(node) ||
  ts.isImportEqualsDeclaration(node);

function declaredNames(statement: ts.Statement): readonly string[] {
  if (ts.isVariableStatement(statement)) {
    return statement.declarationList.declarations.flatMap((item) => boundNames(item.name));
  }
  if (!isNamed(statement)) return [];
  const { name } = statement;
  if (name === undefined) return [DEFAULT];
  return ts.isIdentifier(name) ? [name.text] : [];
}

function own(file: string, local: string, internal: boolean): Source {
  return { kind: 'own', binding: { id: `${file}#${local}`, internal } };
}

function declarations(file: string, statements: readonly ts.Statement[]): Locals {
  const internal = new Map<string, boolean>();
  for (const statement of statements) {
    const tagged = isInternal(statement);
    for (const name of declaredNames(statement)) {
      internal.set(name, tagged || internal.get(name) === true);
    }
  }
  return new Map([...internal].map(([name, tagged]) => [name, own(file, name, tagged)]));
}

function imported(statement: ts.Statement): readonly (readonly [string, Source])[] {
  if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) {
    return [];
  }
  const specifier = statement.moduleSpecifier.text;
  const from = (name: string): Source => ({ kind: 'from', specifier, name });
  const clause = statement.importClause;
  const first: (readonly [string, Source])[] =
    clause?.name === undefined ? [] : [[clause.name.text, from(DEFAULT)]];
  const bindings = clause?.namedBindings;
  if (bindings === undefined) return first;
  if (ts.isNamespaceImport(bindings)) {
    return [...first, [bindings.name.text, { kind: 'namespace', specifier }]];
  }
  return [
    ...first,
    ...bindings.elements.map(
      (item) => [item.name.text, from((item.propertyName ?? item.name).text)] as const,
    ),
  ];
}

function reexported(
  file: string,
  statement: ts.ExportDeclaration,
  locals: Locals,
): readonly (readonly [string, Source])[] {
  const { exportClause, moduleSpecifier } = statement;
  const specifier =
    moduleSpecifier !== undefined && ts.isStringLiteral(moduleSpecifier)
      ? moduleSpecifier.text
      : undefined;
  if (exportClause === undefined) return [];
  if (ts.isNamespaceExport(exportClause)) {
    return [[exportClause.name.text, { kind: 'namespace', specifier: specifier ?? '' }]];
  }
  return exportClause.elements.map((item) => {
    const local = (item.propertyName ?? item.name).text;
    const source: Source =
      specifier === undefined
        ? (locals.get(local) ?? own(file, local, false))
        : { kind: 'from', specifier, name: local };
    return [item.name.text, source] as const;
  });
}

function declaredExports(
  file: string,
  statement: ts.Statement,
  locals: Locals,
): readonly (readonly [string, Source])[] {
  if (ts.isExportAssignment(statement)) {
    return [[DEFAULT, own(file, '*default*', isInternal(statement))]];
  }
  if (!hasModifier(statement, ts.SyntaxKind.ExportKeyword)) return [];
  const isDefault = hasModifier(statement, ts.SyntaxKind.DefaultKeyword);
  return declaredNames(statement).map((name) => [
    isDefault ? DEFAULT : name,
    locals.get(name) ?? own(file, name, false),
  ]);
}

const isStar = (statement: ts.ExportDeclaration): boolean => statement.exportClause === undefined;

function starOf(statement: ts.Statement): readonly string[] {
  if (!ts.isExportDeclaration(statement) || !isStar(statement)) return [];
  const { moduleSpecifier } = statement;
  return moduleSpecifier !== undefined && ts.isStringLiteral(moduleSpecifier)
    ? [moduleSpecifier.text]
    : [];
}

function surface(file: string, text: string): Surface {
  const { statements } = parseSource(file, text);
  const locals: Locals = new Map([
    ...statements.flatMap(imported),
    ...declarations(file, statements),
  ]);
  const explicit = statements.flatMap((statement) =>
    ts.isExportDeclaration(statement)
      ? reexported(file, statement, locals)
      : declaredExports(file, statement, locals),
  );
  return { explicit: new Map(explicit), stars: statements.flatMap(starOf) };
}

function targetOf(release: Release, file: string, specifier: string): string | undefined {
  const target = release.tree.resolveSpecifier(file, specifier);
  if (target.kind === 'ok') return target.value;
  if (target.kind === 'failure') release.refusals.push(target.error);
  return undefined;
}

function follow(release: Release, file: string, source: Source, seen: Set<string>): Resolution {
  if (source.kind === 'own') return source.binding;
  const target = targetOf(release, file, source.specifier);
  if (source.kind === 'namespace') {
    return { id: `namespace of ${target ?? source.specifier}`, internal: false };
  }
  if (target === undefined) return { id: `${source.specifier}#${source.name}`, internal: false };
  return resolveExport(release, target, source.name, seen);
}

function combined(results: readonly Resolution[]): Resolution {
  if (results.includes('ambiguous')) return 'ambiguous';
  const found = results.filter((result) => typeof result === 'object');
  if (found.length === 0) return results.find((result) => result === 'outside');
  return new Set(found.map((binding) => binding.id)).size > 1 ? 'ambiguous' : found[0];
}

function starTargets(release: Release, file: string): readonly (string | undefined)[] {
  return release.surfaceOf(file).stars.map((star) => targetOf(release, file, star));
}

function resolveExport(
  release: Release,
  file: string,
  name: string,
  seen: Set<string>,
): Resolution {
  const pair = `${file}\0${name}`;
  if (seen.has(pair)) return undefined;
  seen.add(pair);
  const source = release.surfaceOf(file).explicit.get(name);
  if (source !== undefined) return follow(release, file, source, seen);
  if (name === DEFAULT) return undefined;
  return combined(
    starTargets(release, file).map((target) =>
      target === undefined ? 'outside' : resolveExport(release, target, name, seen),
    ),
  );
}

function candidates(release: Release, file: string, visited: Set<string>): readonly string[] {
  if (visited.has(file)) return [];
  visited.add(file);
  const starred = starTargets(release, file)
    .filter((target) => target !== undefined)
    .flatMap((target) => candidates(release, target, visited));
  return [
    ...release.surfaceOf(file).explicit.keys(),
    ...starred.filter((name) => name !== DEFAULT),
  ];
}

function reachesOutside(release: Release, file: string, visited: Set<string>): boolean {
  if (visited.has(file)) return false;
  visited.add(file);
  return starTargets(release, file).some(
    (target) => target === undefined || reachesOutside(release, target, visited),
  );
}

function exportsOf(release: Release, file: string): ModuleExports {
  const names = new Set(candidates(release, file, new Set()));
  const resolved = [...names].flatMap((name) => {
    const result = resolveExport(release, file, name, new Set());
    if (result === 'outside') return [[name, false] as const];
    return typeof result === 'object' ? [[name, result.internal] as const] : [];
  });
  return { names: new Map(resolved), outside: reachesOutside(release, file, new Set()) };
}

export function releaseExports(
  tree: PinnedTree,
): Result<ReadonlyMap<string, ModuleExports>, TreeError> {
  const parsed = new Map<string, Surface>();
  const surfaceOf = (file: string): Surface => {
    const found = parsed.get(file) ?? surface(file, tree.textOf(file));
    parsed.set(file, found);
    return found;
  };
  const release: Release = { tree, surfaceOf, refusals: [] };
  const exports = new Map(
    tree.modules.map((module: ModuleFile) => [module.id, exportsOf(release, module.path)]),
  );
  const [first] = release.refusals;
  return first === undefined ? ok(exports) : err(first);
}
