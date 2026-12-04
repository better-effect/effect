import type { NodeRecord } from '../../kit/ast.ts';
import { entityPath, identifierName, isRecord } from '../../kit/ast.ts';

export type Args = readonly NodeRecord[];

/** What a `use(call)` of a call adds to an op spec: the failure and deps type texts (each may be absent). */
export interface CallSpec {
  readonly error: string;
  readonly deps: string | undefined;
}

/** A `CallSpec` whose failure and deps are both stated. */
export type CallSpecParts = CallSpec & { readonly deps: string };

export function opText(errors: string, deps: string): string {
  return `Op<unknown, ${errors}, ${deps}>`;
}

/** True when `callee` is a non-computed `<object>.map` member. */
export function isMapMember(callee: unknown): boolean {
  return (
    isRecord(callee) &&
    callee['type'] === 'MemberExpression' &&
    callee['computed'] !== true &&
    identifierName(callee['property']) === 'map'
  );
}

/** `'name'` for a string that needs no escaping; undefined for anything else. */
export function quoted(name: unknown): string | undefined {
  return typeof name !== 'string' || /['\\\n]/.test(name) ? undefined : `'${name}'`;
}

/** `'name'` for a plain or string-literal key that needs no escaping; undefined for any other property. */
export function literalKeyText(property: NodeRecord): string | undefined {
  const key = property['key'];
  if (property['type'] !== 'Property' || property['computed'] === true || !isRecord(key)) {
    return undefined;
  }
  return quoted(key['type'] === 'Identifier' ? key['name'] : key['value']);
}

/** Union of the literal keys an object literal provides, `keyof typeof path` for a path; undefined otherwise. */
export function providedKeys(node: NodeRecord): string | undefined {
  if (node['type'] !== 'ObjectExpression') {
    const path = entityPath(node);
    return path === undefined ? undefined : `keyof typeof ${path}`;
  }
  const keys: string[] = [];
  for (const property of node['properties'] as readonly NodeRecord[]) {
    const key = literalKeyText(property);
    if (key === undefined) return undefined;
    keys.push(key);
  }
  return keys.length === 0 ? 'never' : keys.join(' | ');
}

/** Source text of a node. */
export type TextOf = (node: NodeRecord) => string;

/**
 * Type query of an already migrated `op<Spec>('name')(async ...)` call: `ReturnType<ReturnType<typeof op<Spec>>>`
 * carries the spec's errors and deps (its value type is not read), so the call can feed `ErrorOf` and `Deps`.
 * Undefined for any other call, or without a plain `op` callee.
 */
export function migratedOpQuery(call: NodeRecord, text: TextOf): string | undefined {
  const callee = call['callee'];
  if (!isRecord(callee) || callee['type'] !== 'CallExpression') return undefined;
  if (identifierName(callee['callee']) !== 'op') return undefined;
  const typeArgs = callee['typeArguments'] ?? callee['typeParameters'];
  const params = isRecord(typeArgs) ? typeArgs['params'] : undefined;
  const spec = Array.isArray(params) && isRecord(params[0]) ? text(params[0]) : '{}';
  return `ReturnType<ReturnType<typeof op<${spec}>>>`;
}
