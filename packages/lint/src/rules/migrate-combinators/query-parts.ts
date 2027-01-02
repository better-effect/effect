import type { NodeRecord } from '../../kit/ast.ts';
import { entityPath, identifierName, isRecord, nodesOf } from '../../kit/ast.ts';
import { isEmitted } from '../../kit/emitted-names.ts';

export type Args = readonly NodeRecord[];

/**
 * Holds the error and dependency type expressions inferred for a call.
 * @see https://better-effect.dev/api/lint/CallSpec
 */
export interface CallSpec {
  readonly error: string;
  readonly deps: string | undefined;
}

export type CallSpecParts = CallSpec & { readonly deps: string };

export function opText(errors: string, deps: string): string {
  return `Op<unknown, ${errors}, ${deps}>`;
}

export function isMapMember(callee: unknown): boolean {
  return (
    isRecord(callee) &&
    callee['type'] === 'MemberExpression' &&
    callee['computed'] !== true &&
    identifierName(callee['property']) === 'map'
  );
}

export function quoted(name: unknown): string | undefined {
  return typeof name !== 'string' || /['\\\n]/.test(name) ? undefined : `'${name}'`;
}

export function literalKeyText(property: NodeRecord): string | undefined {
  const key = property['key'];
  if (property['type'] !== 'Property' || property['computed'] === true || !isRecord(key)) {
    return undefined;
  }
  return quoted(key['type'] === 'Identifier' ? key['name'] : key['value']);
}

export function providedKeys(node: NodeRecord): string | undefined {
  if (node['type'] !== 'ObjectExpression') {
    const path = entityPath(node);
    return path === undefined ? undefined : `keyof typeof ${path}`;
  }
  const keys: string[] = [];
  for (const property of nodesOf(node['properties'])) {
    const key = literalKeyText(property);
    if (key === undefined) return undefined;
    keys.push(key);
  }
  return keys.length === 0 ? 'never' : keys.join(' | ');
}

/**
 * Returns the source text of a syntax tree node.
 * @see https://better-effect.dev/api/lint/TextOf
 */
export type TextOf = (node: NodeRecord) => string;

export function migratedOpQuery(call: NodeRecord, text: TextOf): string | undefined {
  const callee = call['callee'];
  if (!isRecord(callee) || callee['type'] !== 'CallExpression') return undefined;
  if (identifierName(callee['callee']) !== 'op') return undefined;
  const typeArgs = callee['typeArguments'] ?? callee['typeParameters'];
  const params = isRecord(typeArgs) ? typeArgs['params'] : undefined;
  const spec = Array.isArray(params) && isRecord(params[0]) ? text(params[0]) : '{}';
  return `ReturnType<ReturnType<typeof op<${spec}>>>`;
}

export function isBareOpCall(node: unknown): boolean {
  if (!isRecord(node) || node['type'] !== 'CallExpression') return false;
  const builder = node['callee'];
  return (
    isRecord(builder) &&
    builder['type'] === 'CallExpression' &&
    isEmitted(identifierName(builder['callee']), 'op') &&
    !isRecord(builder['typeArguments'] ?? builder['typeParameters'])
  );
}
