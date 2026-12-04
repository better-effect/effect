import { entityPath, isRecord } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';

/** Class name of a `new X(...)` expression. */
export function newClassOf(node: unknown): string | undefined {
  return isRecord(node) && node['type'] === 'NewExpression'
    ? entityPath(node['callee'])
    : undefined;
}

function negativeNumberType(node: NodeRecord): string | undefined {
  const arg = node['argument'];
  return node['operator'] === '-' && isRecord(arg) && typeof arg['value'] === 'number'
    ? 'number'
    : undefined;
}

function primitiveLiteralType(node: NodeRecord): string | undefined {
  const kind = typeof node['value'];
  return kind === 'string' || kind === 'number' || kind === 'boolean' ? kind : undefined;
}

/** Failure type text for an `Effect.fail` argument: class, widened primitive or `typeof id`; undefined otherwise. */
export function failureTypeOf(node: unknown): string | undefined {
  const klass = newClassOf(node);
  if (klass !== undefined) return klass;
  if (!isRecord(node)) return undefined;
  switch (node['type']) {
    case 'Identifier':
      return `typeof ${String(node['name'])}`;
    case 'TemplateLiteral':
      return 'string';
    case 'UnaryExpression':
      return negativeNumberType(node);
    case 'Literal':
      return primitiveLiteralType(node);
    default:
      return undefined;
  }
}
