import {
  SyntaxKind,
  isImportDeclaration,
  isImportSpecifier,
  isNamedImports,
  isStringLiteral,
} from 'typescript';
import type { ImportDeclaration, Node, SourceFile } from 'typescript';

const KIT_PREFIX = '@better-effect/kit/';

export const KIT_CORE_SOURCE = `${KIT_PREFIX}core`;

export const CORE_SOURCES: readonly string[] = Object.freeze([
  '@better-effect/core',
  KIT_CORE_SOURCE,
]);

interface Insertion {
  readonly position: number;
  readonly text: string;
}

export function isCoreImport(statement: Node): statement is ImportDeclaration {
  return (
    isImportDeclaration(statement) &&
    isStringLiteral(statement.moduleSpecifier) &&
    CORE_SOURCES.includes(statement.moduleSpecifier.text)
  );
}

export function isValueNamedErrorImport(
  declaration: Node | undefined,
  namedError: string,
): boolean {
  if (declaration === undefined || !isImportSpecifier(declaration)) return false;
  const clause = declaration.parent.parent;
  return (
    (declaration.propertyName ?? declaration.name).text === namedError &&
    !declaration.isTypeOnly &&
    clause.phaseModifier !== SyntaxKind.TypeKeyword &&
    isCoreImport(clause.parent)
  );
}

function newImportSource(file: SourceFile, coreSources: readonly string[]): string {
  const existing = file.statements.filter(isCoreImport)[0];
  if (existing !== undefined && isStringLiteral(existing.moduleSpecifier)) {
    return existing.moduleSpecifier.text;
  }
  const hasKitSubpath = file.statements.some(
    (statement) =>
      isImportDeclaration(statement) &&
      isStringLiteral(statement.moduleSpecifier) &&
      statement.moduleSpecifier.text.startsWith(KIT_PREFIX),
  );
  if (hasKitSubpath && coreSources.includes(KIT_CORE_SOURCE)) return KIT_CORE_SOURCE;
  return coreSources[0] ?? '@better-effect/core';
}

export function importInsertion(
  file: SourceFile,
  eol: string,
  coreSources: readonly string[],
  namedError: string,
): Insertion {
  const target = file.statements
    .filter(isCoreImport)
    .find(
      (statement) =>
        statement.importClause?.phaseModifier !== SyntaxKind.TypeKeyword &&
        statement.importClause?.namedBindings !== undefined &&
        isNamedImports(statement.importClause.namedBindings) &&
        statement.importClause.namedBindings.elements.length > 0,
    );
  const bindings = target?.importClause?.namedBindings;
  const first =
    bindings !== undefined && isNamedImports(bindings) ? bindings.elements[0] : undefined;
  if (first !== undefined) return { position: first.getStart(file), text: `${namedError}, ` };
  const line = `import { ${namedError} } from '${newImportSource(file, coreSources)}';`;
  const last = file.statements.filter(isImportDeclaration).at(-1);
  if (last !== undefined) return { position: last.getEnd(), text: `${eol}${line}` };
  const [firstStatement] = file.statements;
  return { position: firstStatement?.getStart(file, true) ?? 0, text: `${line}${eol}` };
}
