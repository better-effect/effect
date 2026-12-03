import { childNodes, isRecord } from './ast.ts';
import type { NodeRecord } from './ast.ts';
import { isFunctionNode } from './core-ops.ts';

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

/** What a function returns, in source order: its expression body, or each `return` value outside nested functions. */
export function returnedExpressions(fn: NodeRecord): readonly NodeRecord[] {
  const body = fn['body'];
  if (!isRecord(body)) return [];
  if (body['type'] !== 'BlockStatement') return [body];
  const found: NodeRecord[] = [];
  someOutsideFunctions(body, (node) => {
    const argument = node['argument'];
    if (node['type'] === 'ReturnStatement' && isRecord(argument)) found.push(argument);
    return false;
  });
  return found;
}

/** The property node of a non-computed member expression, or undefined. */
function memberProperty(node: unknown): NodeRecord | undefined {
  if (!isRecord(node) || node['type'] !== 'MemberExpression' || node['computed'] === true) {
    return undefined;
  }
  const property = node['property'];
  return isRecord(property) ? property : undefined;
}

/** Property name of a non-computed member expression (private names included), or undefined. */
export function memberName(node: unknown): string | undefined {
  const name = memberProperty(node)?.['name'];
  return typeof name === 'string' ? name : undefined;
}

/** Property name of a non-computed member expression whose property is an identifier, or undefined. */
export function identifierMemberName(node: unknown): string | undefined {
  const property = memberProperty(node);
  return property?.['type'] === 'Identifier' ? String(property['name']) : undefined;
}

/** True when the node is a string literal with this text. */
export function isStringLiteral(node: unknown, text: string): boolean {
  return isRecord(node) && node['type'] === 'Literal' && node['value'] === text;
}
