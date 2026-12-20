import ts from 'typescript';
import { sourceOf } from './zf-extract-plan.ts';
import type { Edit } from './zf-extract-plan.ts';

export type SplitMap = ReadonlyMap<string, string>;
export type Splits = ReadonlyMap<string, SplitMap>;

export interface SplitResult {
  readonly edits: readonly Edit[];
  readonly problems: readonly string[];
  readonly handled: ReadonlySet<number>;
}

interface Group {
  readonly values: string[];
  readonly types: string[];
}

export function splitOfShim(text: string): SplitMap | undefined {
  const names = new Map<string, string>();
  for (const statement of sourceOf(text).statements) {
    const clause = ts.isExportDeclaration(statement) ? statement.exportClause : undefined;
    const from = ts.isExportDeclaration(statement) ? statement.moduleSpecifier : undefined;
    if (clause === undefined || !ts.isNamedExports(clause) || from === undefined) continue;
    if (!ts.isStringLiteral(from)) continue;
    for (const element of clause.elements) names.set(element.name.text, from.text);
  }
  return new Set(names.values()).size > 1 ? names : undefined;
}

function bindingOf(element: ts.ImportSpecifier | ts.ExportSpecifier): {
  readonly imported: string;
  readonly text: string;
} {
  const imported = (element.propertyName ?? element.name).text;
  return {
    imported,
    text: element.propertyName === undefined ? imported : `${imported} as ${element.name.text}`,
  };
}

function elementsOf(
  statement: ts.Statement,
): readonly (ts.ImportSpecifier | ts.ExportSpecifier)[] | undefined {
  if (ts.isImportDeclaration(statement)) {
    const bindings = statement.importClause?.namedBindings;
    const plain = statement.importClause?.name === undefined;
    return plain && bindings !== undefined && ts.isNamedImports(bindings)
      ? bindings.elements
      : undefined;
  }
  const clause = ts.isExportDeclaration(statement) ? statement.exportClause : undefined;
  return clause !== undefined && ts.isNamedExports(clause) ? clause.elements : undefined;
}

function specifierOf(statement: ts.Statement): ts.StringLiteral | undefined {
  const node =
    ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement)
      ? statement.moduleSpecifier
      : undefined;
  return node !== undefined && ts.isStringLiteral(node) ? node : undefined;
}

function typeOnlyOf(statement: ts.Statement): boolean {
  if (ts.isImportDeclaration(statement))
    return statement.importClause?.phaseModifier === ts.SyntaxKind.TypeKeyword;
  return ts.isExportDeclaration(statement) && statement.isTypeOnly;
}

function groupsOf(
  statement: ts.Statement,
  elements: readonly (ts.ImportSpecifier | ts.ExportSpecifier)[],
  map: SplitMap,
  problems: string[],
): ReadonlyMap<string, Group> {
  const groups = new Map<string, Group>();
  for (const element of elements) {
    const { imported, text } = bindingOf(element);
    const target = map.get(imported);
    if (target === undefined) {
      problems.push(`'${imported}' is not exported by the split module`);
      continue;
    }
    const group = groups.get(target) ?? { values: [], types: [] };
    groups.set(target, group);
    (typeOnlyOf(statement) || element.isTypeOnly ? group.types : group.values).push(text);
  }
  return groups;
}

function statementTextOf(statement: ts.Statement, groups: ReadonlyMap<string, Group>): string {
  const verb = ts.isImportDeclaration(statement) ? 'import' : 'export';
  return [...groups]
    .flatMap(([target, group]) => [
      ...(group.values.length > 0
        ? [`${verb} { ${group.values.join(', ')} } from '${target}';`]
        : []),
      ...(group.types.length > 0
        ? [`${verb} type { ${group.types.join(', ')} } from '${target}';`]
        : []),
    ])
    .join('\n');
}

export function splitEdits(
  text: string,
  splitOf: (specifier: string) => SplitMap | undefined,
): SplitResult {
  const edits: Edit[] = [];
  const problems: string[] = [];
  const handled = new Set<number>();
  for (const statement of sourceOf(text).statements) {
    const literal = specifierOf(statement);
    const map = literal === undefined ? undefined : splitOf(literal.text);
    if (literal === undefined || map === undefined) continue;
    const elements = elementsOf(statement);
    if (elements === undefined) {
      problems.push(`${literal.text}: a default, namespace or star form of a split module`);
      continue;
    }
    const found: string[] = [];
    const groups = groupsOf(statement, elements, map, found);
    problems.push(...found.map((line) => `${literal.text}: ${line}`));
    handled.add(literal.getStart() + 1);
    edits.push({
      start: statement.getStart(),
      end: statement.getEnd(),
      text: statementTextOf(statement, groups),
    });
  }
  return { edits, problems, handled };
}
