import { isRecord } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';

/** The name of an identifier node, or undefined for any other node. */
function identifierName(node: unknown): string | undefined {
  return isRecord(node) && node['type'] === 'Identifier' ? String(node['name']) : undefined;
}

/** `a` or `a.b.c` for an identifier or a chain of plain property reads; undefined for anything a `typeof` cannot name. */
function pathOf(node: unknown): string | undefined {
  if (!isRecord(node)) return undefined;
  const name = identifierName(node);
  if (name !== undefined) return name;
  if (node['type'] !== 'MemberExpression' || node['computed'] === true) return undefined;
  const object = pathOf(node['object']);
  const property = identifierName(node['property']);
  return object === undefined || property === undefined ? undefined : `${object}.${property}`;
}

/**
 * The type of the key parameter of the arrow written for a lookup that is a function reference (T-1414): the first
 * parameter of the referenced function, named as `Parameters<typeof lookup>[0]`. The reference stands where the arrow
 * does, so every name it uses is in scope. Undefined (the caller falls back) when the reference is not a path a
 * `typeof` can name (`this.load`, `loads[i]`), or when its first name is the key parameter `param`, which the arrow
 * would shadow.
 */
export function lookupKeyType(lookup: NodeRecord, param: string): string | undefined {
  const path = pathOf(lookup);
  return path === undefined || path.split('.')[0] === param
    ? undefined
    : `Parameters<typeof ${path}>[0]`;
}
