import type { Context, Node, Scope } from '@oxlint/plugins';
import { asRecord, isRecord } from './ast.ts';
import type { NodeRecord } from './ast.ts';

/** One local name bound by an import declaration. */
export interface ImportedName {
  /** Module specifier of the declaration. */
  readonly source: string;
  /** Imported name; `*` for a namespace import and `default` for a default import. */
  readonly imported: string;
}

function nameOf(value: unknown): string | undefined {
  if (!isRecord(value)) return undefined;
  if (typeof value['name'] === 'string') return value['name'];
  return typeof value['value'] === 'string' ? value['value'] : undefined;
}

/** Local name to its import (value imports and type imports alike), for every import declaration of the program. */
export function importedNames(program: Node): ReadonlyMap<string, ImportedName> {
  const found = new Map<string, ImportedName>();
  const body = asRecord(program)['body'];
  if (!Array.isArray(body)) return found;
  for (const statement of body as readonly unknown[]) {
    if (!isRecord(statement) || statement['type'] !== 'ImportDeclaration') continue;
    const source = nameOf(statement['source']);
    if (source === undefined || !Array.isArray(statement['specifiers'])) continue;
    for (const specifier of statement['specifiers'] as readonly unknown[]) {
      if (!isRecord(specifier)) continue;
      const local = nameOf(specifier['local']);
      if (local === undefined) continue;
      if (specifier['type'] === 'ImportNamespaceSpecifier') {
        found.set(local, { source, imported: '*' });
      } else if (specifier['type'] === 'ImportDefaultSpecifier') {
        found.set(local, { source, imported: 'default' });
      } else if (specifier['type'] === 'ImportSpecifier') {
        found.set(local, { source, imported: nameOf(specifier['imported']) ?? local });
      }
    }
  }
  return found;
}

/**
 * True when `name`, looked up from `scope` outwards, resolves to the import binding and not to a nearer local
 * declaration (a parameter, a local constant).
 */
export function resolvesToImport(scope: Scope | null, name: string): boolean {
  let current = scope;
  while (current !== null) {
    const variable = current.set.get(name);
    if (variable !== undefined) {
      const first = variable.defs[0] as { readonly type?: unknown } | undefined;
      return first?.type === 'ImportBinding';
    }
    current = current.upper;
  }
  return false;
}

/** Local import name to the module specifier it comes from (every specifier style). */
export function importSources(program: Node): ReadonlyMap<string, string> {
  void program;
  throw new Error('not implemented');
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
  void context;
  void imports;
  void identifier;
  throw new Error('not implemented');
}

/** True when the root identifier of a callee (`f` or `ns.f`) resolves to an import and is not shadowed. */
export function isImportedCallee(context: Context, callee: NodeRecord): boolean {
  void context;
  void callee;
  throw new Error('not implemented');
}
