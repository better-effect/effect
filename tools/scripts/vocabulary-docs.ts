import path from 'node:path';
import ts from 'typescript';
import { parseSource } from '@better-effect/tools-io/typescript-source';
import { REFERENCE_MARKER } from './doc-sample-model.ts';
import { fencedBlocks } from './vocabulary-markdown.ts';
import type { Block } from './vocabulary-markdown.ts';
import { PACKAGE_PREFIX, isRecord } from './vocabulary-model.ts';
import type { Occurrence } from './vocabulary-model.ts';
import {
  declaredBy,
  publishedPackages,
  statementNames,
  textOf,
  toOccurrence,
} from './vocabulary-surface.ts';
import type { Declared, Published } from './vocabulary-surface.ts';

function importedNames(statement: ts.ImportDeclaration): readonly Declared[] {
  const bindings = statement.importClause?.namedBindings;
  if (bindings === undefined || !ts.isNamedImports(bindings)) return [];
  return bindings.elements.map((element) => ({
    at: element,
    kind: 'export',
    name: (element.propertyName ?? element.name).text,
    owner: undefined,
  }));
}

function importedFrom(statement: ts.ImportDeclaration): string | undefined {
  if (!ts.isStringLiteral(statement.moduleSpecifier)) return undefined;
  const specifier = statement.moduleSpecifier.text;
  if (!specifier.startsWith(PACKAGE_PREFIX)) return undefined;
  return specifier.slice(PACKAGE_PREFIX.length).split('/')[0];
}

function snippetOccurrences(file: string, block: Block): readonly Occurrence[] {
  const source = parseSource(`${file}.snippet.tsx`, block.code, ts.ScriptKind.TSX);
  const found: Occurrence[] = [];
  const add = (declared: Declared, packages: readonly string[]): void => {
    found.push(toOccurrence(declared, '', packages, block.fenceLine, file));
  };
  for (const statement of source.statements) {
    for (const declared of statementNames(statement)) add(declared, []);
    if (!ts.isImportDeclaration(statement)) continue;
    const from = importedFrom(statement);
    if (from !== undefined) for (const declared of importedNames(statement)) add(declared, [from]);
  }
  const visit = (node: ts.Node): void => {
    const declared = declaredBy(node);
    if (declared !== undefined) add(declared, []);
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(source, visit);
  return found;
}

export function docOccurrences(file: string, text: string): readonly Occurrence[] {
  return fencedBlocks(text)
    .filter((block) => !block.info.split(/\s+/u).includes(REFERENCE_MARKER))
    .flatMap((block) => snippetOccurrences(file, block));
}

function propertyNamed(
  value: ts.Expression | undefined,
  key: string,
): ts.PropertyAssignment | undefined {
  if (value === undefined || !ts.isObjectLiteralExpression(value)) return undefined;
  return value.properties.findLast(
    (property): property is ts.PropertyAssignment =>
      ts.isPropertyAssignment(property) && textOf(property.name) === key,
  );
}

function lineOfExportKey(pkg: Published, key: string): number {
  const source = ts.parseJsonText(pkg.file, pkg.text);
  const exportMap = propertyNamed(source.statements[0]?.expression, 'exports')?.initializer;
  const property = propertyNamed(exportMap, key);
  if (property === undefined) return 1;
  return source.getLineAndCharacterOfPosition(property.name.getStart(source)).line + 1;
}

export function subpathOccurrences(root: string): readonly Occurrence[] {
  return publishedPackages(root).flatMap((pkg) => {
    const exportMap = pkg.manifest['exports'];
    if (!isRecord(exportMap)) return [];
    return Object.keys(exportMap).map((key): Occurrence => ({
      file: path.relative(root, pkg.file).split(path.sep).join('/'),
      line: lineOfExportKey(pkg, key),
      column: 1,
      kind: 'subpath',
      name: `${pkg.name}${key.slice(1)}`,
      packages: [pkg.short],
    }));
  });
}
