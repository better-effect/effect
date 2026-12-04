// What the `lint:api` reader and its rules ask about files, declarations and exports. A rule imports from
// here, never a value from `lint-api.ts`, which imports the rules.
import path from 'node:path';
import ts from 'typescript';

/** The path of `file` from `root`, with `/` separators. */
export function relativeFile(root: string, file: string): string {
  return path.relative(root, file).split(path.sep).join('/');
}

/** True for a `private` or `protected` declaration. */
export function isHidden(declaration: ts.Declaration | ts.JSDocSignature): boolean {
  const flags = ts.getCombinedModifierFlags(declaration);
  return (flags & (ts.ModifierFlags.Private | ts.ModifierFlags.Protected)) !== 0;
}

/** True when a step of the alias chain says `type`: the name is no value for a consumer. */
export function isTypeOnly(checker: ts.TypeChecker, exported: ts.Symbol): boolean {
  const chain = new Set<ts.Symbol>();
  let step: ts.Symbol | undefined = exported;
  while (step !== undefined && (step.flags & ts.SymbolFlags.Alias) !== 0 && !chain.has(step)) {
    chain.add(step);
    step = checker.getImmediateAliasedSymbol(step);
  }
  const declarations = [...chain].flatMap((alias) => alias.declarations ?? []);
  return declarations.some((node) => ts.isTypeOnlyImportOrExportDeclaration(node));
}

/** A name as another module exports it: where an alias takes it from. */
interface Origin {
  readonly specifier: ts.Expression;
  readonly name: string;
}

/** The module and name an import or export declaration takes from; none for a name of its own module. */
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

/** True when the alias hands the value on: no step to its declaration says `type`. */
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

/** The `export *` statements of the module whose source exports the name. */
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

/**
 * True when a consumer of the module gets the exported name as a value: some route to its declaration has
 * no `type` step. Unlike `isTypeOnly` it also follows `export *` and `export type *`.
 */
export function isValueExport(
  checker: ts.TypeChecker,
  moduleSymbol: ts.Symbol,
  name: string,
): boolean {
  return givesValue(checker, moduleSymbol, name, new Set());
}
