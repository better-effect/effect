import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

export type PublicExports = Readonly<Record<string, readonly string[]>>;

export const PUBLIC_ENTRIES: readonly string[] = Object.freeze([
  'packages/cache/src/index.ts',
  'packages/core/src/index.ts',
  'packages/kernel/src/index.ts',
  'packages/kernel/src/internal/index.ts',
  'packages/lint/src/lint.plugin.ts',
  'packages/schedule/src/index.ts',
  'packages/schema/src/index.ts',
  'packages/sql-pg/src/index.ts',
  'packages/sync/src/index.ts',
  'packages/test/src/index.ts',
  'packages/wire/src/index.ts',
]);

export const NO_PUBLIC_EXPORTS: PublicExports = Object.freeze({});

export const RELATIVE_SPECIFIER_PREFIX = '.';

type Listing = readonly (readonly [string, readonly string[]])[];

function relativeSpecifier(statement: ts.ExportDeclaration): string | undefined {
  const specifier = statement.moduleSpecifier;
  return specifier !== undefined &&
    ts.isStringLiteralLike(specifier) &&
    specifier.text.startsWith(RELATIVE_SPECIFIER_PREFIX)
    ? specifier.text
    : undefined;
}

function reExported(entry: string, statement: ts.Statement): Listing {
  if (!ts.isExportDeclaration(statement)) return [];
  const clause = statement.exportClause;
  const specifier = relativeSpecifier(statement);
  if (specifier === undefined || clause === undefined || !ts.isNamedExports(clause)) return [];
  const names = clause.elements.map((element) => (element.propertyName ?? element.name).text);
  return [[path.posix.join(path.posix.dirname(entry), specifier), names]];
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
  if (!isExported(statement)) return [];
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

function listEntry(root: string, entry: string): Listing {
  const file = path.join(root, entry);
  if (!existsSync(file)) return [];
  const text = readFileSync(file, 'utf8');
  const source = ts.createSourceFile(entry, text, ts.ScriptTarget.Latest, true);
  return source.statements.flatMap((statement): Listing => {
    const own = declaredNames(statement);
    return [...reExported(entry, statement), ...(own.length === 0 ? [] : [[entry, own] as const])];
  });
}

export function publicExportsOf(
  root: string,
  entries: readonly string[] = PUBLIC_ENTRIES,
): PublicExports {
  const merged = new Map<string, Set<string>>();
  for (const [key, names] of entries.flatMap((entry) => listEntry(root, entry))) {
    const known = merged.get(key) ?? new Set<string>();
    for (const name of names) known.add(name);
    merged.set(key, known);
  }
  return Object.fromEntries(
    [...merged.keys()].toSorted().map((key) => [key, [...(merged.get(key) ?? [])].toSorted()]),
  );
}
