import type { Context, Node, Scope, Variable } from '@oxlint/plugins';
import { asRecord, isRecord, nameOrValueOf } from './ast.ts';
import type { NodeRecord } from './ast.ts';
import { listOf, scopeAt } from './node-guards.ts';

export interface ImportedName {
  readonly source: string;

  readonly imported: string;
}

export function importDeclarations(program: Node): readonly NodeRecord[] {
  const body = asRecord(program)['body'];
  if (!Array.isArray(body)) return [];
  return listOf(body).filter(
    (statement): statement is NodeRecord =>
      isRecord(statement) && statement['type'] === 'ImportDeclaration',
  );
}

export function importedNames(program: Node): ReadonlyMap<string, ImportedName> {
  const found = new Map<string, ImportedName>();
  for (const statement of importDeclarations(program)) addDeclarationNames(statement, found);
  return found;
}

function addDeclarationNames(statement: NodeRecord, found: Map<string, ImportedName>): void {
  const source = nameOrValueOf(statement['source']);
  if (source === undefined || !Array.isArray(statement['specifiers'])) return;
  for (const specifier of listOf(statement['specifiers'])) {
    if (!isRecord(specifier)) continue;
    const local = nameOrValueOf(specifier['local']);
    const imported = local === undefined ? undefined : importedOf(specifier, local);
    if (local !== undefined && imported !== undefined) found.set(local, { source, imported });
  }
}

function importedOf(specifier: NodeRecord, local: string): string | undefined {
  const type = specifier['type'];
  if (type === 'ImportNamespaceSpecifier') return '*';
  if (type === 'ImportDefaultSpecifier') return 'default';
  return type === 'ImportSpecifier' ? (nameOrValueOf(specifier['imported']) ?? local) : undefined;
}

const TYPE_DEFINITION = 'Type';

function isImportBinding(variable: Variable): boolean {
  const first = variable.defs.at(0);
  return first?.type === 'ImportBinding';
}

function definitionKind(definition: { readonly type: string }): string {
  return definition.type;
}

function bindsValue(variable: Variable): boolean {
  if (variable.defs.length === 0) return true;
  return variable.defs.some((definition) => definitionKind(definition) !== TYPE_DEFINITION);
}

export function resolvesToImport(scope: Scope | null, name: string): boolean {
  const variable = variableNamed(scope, name);
  return variable !== undefined && isImportBinding(variable);
}

export function variableNamed(
  scope: Scope | null,
  name: string,
  accepts?: (variable: Variable) => boolean,
): Variable | undefined {
  let current = scope;
  while (current !== null) {
    const variable = current.set.get(name);
    if (variable !== undefined && accepts?.(variable) !== false) return variable;
    current = current.upper;
  }
  return undefined;
}

const BETTER_EFFECT_SCOPE = '@better-effect/';

export function scopeOf(context: Context, node: NodeRecord): Scope | null {
  return scopeAt(context.sourceCode, node);
}

export function importSources(program: Node): ReadonlyMap<string, string> {
  return new Map([...importedNames(program)].map(([local, entry]) => [local, entry.source]));
}

export function isImportedFromBetterEffect(
  context: Context,
  imports: ReadonlyMap<string, ImportedName>,
  identifier: NodeRecord,
): boolean {
  const name = String(identifier['name']);
  const entry = imports.get(name);
  return (
    entry !== undefined &&
    entry.source.startsWith(BETTER_EFFECT_SCOPE) &&
    resolvesToImport(scopeOf(context, identifier), name)
  );
}

export function isImportedCallee(context: Context, callee: NodeRecord): boolean {
  const root = callee['type'] === 'MemberExpression' ? callee['object'] : callee;
  if (!isRecord(root) || root['type'] !== 'Identifier') return false;
  const variable = variableNamed(scopeOf(context, callee), String(root['name']), bindsValue);
  return variable !== undefined && isImportBinding(variable);
}

export function importedLocalNames(statement: unknown): readonly string[] {
  if (!isRecord(statement) || statement['type'] !== 'ImportDeclaration') return [];
  const specifiers = statement['specifiers'];
  if (!Array.isArray(specifiers)) return [];
  return listOf(specifiers).flatMap((specifier) => {
    const local = isRecord(specifier) ? specifier['local'] : undefined;
    const name = isRecord(local) ? local['name'] : undefined;
    return typeof name === 'string' ? [name] : [];
  });
}
