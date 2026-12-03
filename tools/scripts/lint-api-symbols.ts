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
