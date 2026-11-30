import { isRecord } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';

/** Function values (arrow, function expression, method shorthand) of the object-literal map of a `wire(...)` call. */
export function factoriesOfWireCall(
  call: NodeRecord,
  isWire: (callee: unknown) => boolean,
): readonly NodeRecord[] {
  if (call['type'] !== 'CallExpression' || !isWire(call['callee'])) return [];
  const args = call['arguments'];
  const map: unknown = Array.isArray(args) ? args[0] : undefined;
  if (!isRecord(map) || map['type'] !== 'ObjectExpression') return [];
  const found: NodeRecord[] = [];
  for (const property of (map['properties'] as readonly unknown[] | undefined) ?? []) {
    if (!isRecord(property) || property['type'] !== 'Property') continue;
    const value = property['value'];
    if (
      isRecord(value) &&
      (value['type'] === 'ArrowFunctionExpression' || value['type'] === 'FunctionExpression')
    ) {
      found.push(value);
    }
  }
  return found;
}

/** Expressions a factory returns directly: an arrow expression body and the `return` arguments owned by the factory itself. */
export function returnedExpressions(
  factory: NodeRecord,
  isOwnFunction: (node: NodeRecord) => boolean,
): readonly NodeRecord[] {
  const body = factory['body'];
  if (!isRecord(body)) return [];
  if (body['type'] !== 'BlockStatement') return [body];
  const found: NodeRecord[] = [];
  const visit = (node: NodeRecord): void => {
    if (node['type'] === 'ReturnStatement' && isRecord(node['argument'])) {
      found.push(node['argument']);
    }
    for (const [key, value] of Object.entries(node)) {
      if (key === 'parent') continue;
      const children = Array.isArray(value) ? (value as readonly unknown[]) : [value];
      for (const child of children) {
        if (isRecord(child) && typeof child['type'] === 'string' && !isOwnFunction(child)) {
          visit(child);
        }
      }
    }
  };
  visit(body);
  return found;
}
