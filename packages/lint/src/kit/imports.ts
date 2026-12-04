import type { Context, Node, Scope, Variable } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, nameOrValueOf } from './ast.ts';
import type { NodeRecord } from './ast.ts';

/** One local name bound by an import declaration. */
export interface ImportedName {
  /** Module specifier of the declaration. */
  readonly source: string;
  /** Imported name; `*` for a namespace import and `default` for a default import. */
  readonly imported: string;
}

/** The top-level import declarations of a program. */
export function importDeclarations(program: Node): readonly NodeRecord[] {
  const body = asRecord(program)['body'];
  if (!Array.isArray(body)) return [];
  return (body as readonly unknown[]).filter(
    (statement): statement is NodeRecord =>
      isRecord(statement) && statement['type'] === 'ImportDeclaration',
  );
}

/** Local name to its import (value imports and type imports alike), for every import declaration of the program. */
export function importedNames(program: Node): ReadonlyMap<string, ImportedName> {
  const found = new Map<string, ImportedName>();
  for (const statement of importDeclarations(program)) addDeclarationNames(statement, found);
  return found;
}

function addDeclarationNames(statement: NodeRecord, found: Map<string, ImportedName>): void {
  const source = nameOrValueOf(statement['source']);
  if (source === undefined || !Array.isArray(statement['specifiers'])) return;
  for (const specifier of statement['specifiers'] as readonly unknown[]) {
    if (!isRecord(specifier)) continue;
    const local = nameOrValueOf(specifier['local']);
    const imported = local === undefined ? undefined : importedOf(specifier, local);
    if (local !== undefined && imported !== undefined) found.set(local, { source, imported });
  }
}

/** Imported name of a specifier: `*` (namespace), `default`, or the named export (alias aware). */
function importedOf(specifier: NodeRecord, local: string): string | undefined {
  const type = specifier['type'];
  if (type === 'ImportNamespaceSpecifier') return '*';
  if (type === 'ImportDefaultSpecifier') return 'default';
  return type === 'ImportSpecifier' ? (nameOrValueOf(specifier['imported']) ?? local) : undefined;
}

/**
 * True when `name`, looked up from `scope` outwards, resolves to the import binding and not to a nearer local
 * declaration (a parameter, a local constant).
 */
export function resolvesToImport(scope: Scope | null, name: string): boolean {
  const variable = variableNamed(scope, name);
  if (variable === undefined) return false;
  const first = variable.defs[0] as { readonly type?: unknown } | undefined;
  return first?.type === 'ImportBinding';
}

/** The variable `name` names, looked up from `scope` outwards; undefined when no scope holds it. */
export function variableNamed(scope: Scope | null, name: string): Variable | undefined {
  let current = scope;
  while (current !== null) {
    const variable = current.set.get(name);
    if (variable !== undefined) return variable;
    current = current.upper;
  }
  return undefined;
}

const BETTER_EFFECT_SCOPE = '@better-effect/';

/** The scope the host gives for `node`. */
export function scopeOf(context: Context, node: NodeRecord): Scope | null {
  return context.sourceCode.getScope(
    asNode(node) as Parameters<Context['sourceCode']['getScope']>[0],
  );
}

/** Local import name to the module specifier it comes from (every specifier style). */
export function importSources(program: Node): ReadonlyMap<string, string> {
  return new Map([...importedNames(program)].map(([local, entry]) => [local, entry.source]));
}

/**
 * True when `identifier` is imported from a `@better-effect/*` module according to `imports` and the name still
 * resolves to that import from the identifier's scope (not shadowed).
 */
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

/** True when the root identifier of a callee (`f` or `ns.f`) resolves to an import and is not shadowed. */
export function isImportedCallee(context: Context, callee: NodeRecord): boolean {
  const root = callee['type'] === 'MemberExpression' ? callee['object'] : callee;
  if (!isRecord(root) || root['type'] !== 'Identifier') return false;
  return resolvesToImport(scopeOf(context, callee), String(root['name']));
}

/** The local name every specifier of an import declaration binds; none for any other statement. */
export function importedLocalNames(statement: unknown): readonly string[] {
  if (!isRecord(statement) || statement['type'] !== 'ImportDeclaration') return [];
  const specifiers = statement['specifiers'];
  if (!Array.isArray(specifiers)) return [];
  return (specifiers as readonly unknown[]).flatMap((specifier) => {
    const local = isRecord(specifier) ? specifier['local'] : undefined;
    const name = isRecord(local) ? local['name'] : undefined;
    return typeof name === 'string' ? [name] : [];
  });
}
