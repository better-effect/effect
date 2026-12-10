import { childNodes, isRecord } from './ast.ts';
import type { NodeRecord } from './ast.ts';
import { isFunctionNode } from './core-ops.ts';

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

function memberProperty(node: unknown): NodeRecord | undefined {
  if (!isRecord(node) || node['type'] !== 'MemberExpression' || node['computed'] === true) {
    return undefined;
  }
  const property = node['property'];
  return isRecord(property) ? property : undefined;
}

export function memberName(node: unknown): string | undefined {
  const name = memberProperty(node)?.['name'];
  return typeof name === 'string' ? name : undefined;
}

export function identifierMemberName(node: unknown): string | undefined {
  const property = memberProperty(node);
  return property?.['type'] === 'Identifier' ? String(property['name']) : undefined;
}

export function isStringLiteral(node: unknown, text: string): boolean {
  return isRecord(node) && node['type'] === 'Literal' && node['value'] === text;
}
