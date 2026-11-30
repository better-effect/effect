import { childNodes, isRecord } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { isFunctionNode } from '../../kit/core-ops.ts';

/** Every node below `root` (root included), skipping nested functions, in source order; stops when `visit` returns true. */
export function someOutsideFunctions(
  root: NodeRecord,
  visit: (node: NodeRecord) => boolean,
): boolean {
  if (visit(root)) return true;
  for (const child of childNodes(root)) {
    if (isFunctionNode(child)) continue;
    if (someOutsideFunctions(child, visit)) return true;
  }
  return false;
}

/** Property name of a non-computed member expression, or undefined. */
export function memberName(node: unknown): string | undefined {
  if (!isRecord(node) || node['type'] !== 'MemberExpression' || node['computed'] === true) {
    return undefined;
  }
  const property = node['property'];
  return isRecord(property) && typeof property['name'] === 'string' ? property['name'] : undefined;
}

/** True when the node is a string literal with this text. */
export function isStringLiteral(node: unknown, text: string): boolean {
  return isRecord(node) && node['type'] === 'Literal' && node['value'] === text;
}
