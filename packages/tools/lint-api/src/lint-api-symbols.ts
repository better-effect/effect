import path from 'node:path';
import ts from 'typescript';
import type { ApiEntry, ApiRepository } from './lint-api-types.ts';

export function relativeFile(root: string, file: string): string {
  return path.relative(root, file).split(path.sep).join('/');
}

export function pathInPackages(
  { root, packages }: ApiRepository,
  file: string,
): string | undefined {
  const inside = relativeFile(path.join(root, packages), file);
  const outside = inside === '..' || inside.startsWith('../') || path.isAbsolute(inside);
  return outside ? undefined : inside;
}

export function isHidden(declaration: ts.Declaration | ts.JSDocSignature): boolean {
  const flags = ts.getCombinedModifierFlags(declaration);
  return (flags & (ts.ModifierFlags.Private | ts.ModifierFlags.Protected)) !== 0;
}

export function isConstant(node: ts.VariableDeclaration | ts.BindingElement): boolean {
  return (ts.getCombinedNodeFlags(node) & ts.NodeFlags.Const) !== 0;
}

export function ancestorOf<T extends ts.Node>(
  node: ts.Node | undefined,
  is: (ancestor: ts.Node) => ancestor is T,
): T | undefined {
  return ts.findAncestor(node, is);
}

interface Origin {
  readonly specifier: ts.Expression;
  readonly name: string;
}

function originOf(declaration: ts.Declaration): Origin | undefined {
  if (ts.isImportClause(declaration)) {
    return { specifier: declaration.parent.moduleSpecifier, name: 'default' };
  }
  if (!ts.isImportSpecifier(declaration) && !ts.isExportSpecifier(declaration)) return undefined;
  const statement = ts.isImportSpecifier(declaration)
    ? declaration.parent.parent.parent
    : declaration.parent.parent;
  const specifier = statement.moduleSpecifier;
  const { text } = declaration.propertyName ?? declaration.name;
  return specifier === undefined ? undefined : { specifier, name: text };
}

function aliasGivesValue(checker: ts.TypeChecker, alias: ts.Symbol, seen: Set<string>): boolean {
  if ((alias.flags & ts.SymbolFlags.Alias) === 0) return true;
  const declaration = alias.declarations?.[0];
  if (declaration === undefined) return true;
  if (ts.isTypeOnlyImportOrExportDeclaration(declaration)) return false;
  const origin = originOf(declaration);
  if (origin === undefined) {
    const next = checker.getImmediateAliasedSymbol(alias);
    return next === undefined || aliasGivesValue(checker, next, seen);
  }
  const source = checker.getSymbolAtLocation(origin.specifier);
  return source === undefined || givesValue(checker, source, origin.name, seen);
}

function wildcardsFor(
  checker: ts.TypeChecker,
  moduleSymbol: ts.Symbol,
  name: string,
): readonly { readonly typeOnly: boolean; readonly source: ts.Symbol }[] {
  const stars = moduleSymbol.exports?.get(ts.InternalSymbolName.ExportStar)?.declarations ?? [];
  return stars.filter(ts.isExportDeclaration).flatMap((star) => {
    const specifier = star.moduleSpecifier;
    const source = specifier === undefined ? undefined : checker.getSymbolAtLocation(specifier);
    if (source === undefined) return [];
    const provides = checker.getExportsOfModule(source).some((one) => one.name === name);
    return provides ? [{ typeOnly: star.isTypeOnly, source }] : [];
  });
}

function givesValue(
  checker: ts.TypeChecker,
  moduleSymbol: ts.Symbol,
  name: string,
  seen: Set<string>,
): boolean {
  const step = `${moduleSymbol.name}:${name}`;
  if (seen.has(step)) return false;
  seen.add(step);
  const own = moduleSymbol.exports?.get(ts.escapeLeadingUnderscores(name));
  if (own !== undefined) return aliasGivesValue(checker, own, seen);
  const wildcards = wildcardsFor(checker, moduleSymbol, name);
  if (wildcards.length === 0) return true;
  return wildcards.some(
    ({ typeOnly, source }) => !typeOnly && givesValue(checker, source, name, seen),
  );
}

export function isValueExport(
  checker: ts.TypeChecker,
  moduleSymbol: ts.Symbol,
  name: string,
): boolean {
  return givesValue(checker, moduleSymbol, name, new Set());
}

export interface EntryExport {
  readonly name: string;
  readonly written: ts.Symbol;
  readonly target: ts.Symbol;
  readonly value: boolean;
}

export function entryExports(
  program: ts.Program,
  entry: { readonly file: string },
): readonly EntryExport[] {
  const checker = program.getTypeChecker();
  const source = program.getSourceFile(entry.file);
  const moduleSymbol = source === undefined ? undefined : checker.getSymbolAtLocation(source);
  if (moduleSymbol === undefined) return [];
  return checker.getExportsOfModule(moduleSymbol).map((exported) => ({
    name: exported.name,
    written: exported,
    target:
      (exported.flags & ts.SymbolFlags.Alias) === 0 ? exported : checker.getAliasedSymbol(exported),
    value: isValueExport(checker, moduleSymbol, exported.name),
  }));
}

export interface PublicEntryExport {
  readonly entry: ApiEntry;
  readonly exported: EntryExport;
}

export function publicEntryExports(
  program: ts.Program,
  entries: readonly ApiEntry[],
): readonly PublicEntryExport[] {
  return entries.flatMap((entry) =>
    entryExports(program, entry).map((exported) => ({ entry, exported })),
  );
}
