import { isRecord } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';

function isFunctionValue(value: unknown): value is NodeRecord {
  return (
    isRecord(value) &&
    (value['type'] === 'ArrowFunctionExpression' || value['type'] === 'FunctionExpression')
  );
}

/** The object-literal map passed as first argument of a `wire(...)` call, or undefined. */
function wireMapOf(call: NodeRecord, isWire: (callee: unknown) => boolean): NodeRecord | undefined {
  if (call['type'] !== 'CallExpression' || !isWire(call['callee'])) return undefined;
  const args = call['arguments'];
  const map: unknown = Array.isArray(args) ? args[0] : undefined;
  return isRecord(map) && map['type'] === 'ObjectExpression' ? map : undefined;
}

/** Function values (arrow, function expression, method shorthand) of the object-literal map of a `wire(...)` call. */
export function factoriesOfWireCall(
  call: NodeRecord,
  isWire: (callee: unknown) => boolean,
): readonly NodeRecord[] {
  const map = wireMapOf(call, isWire);
  if (map === undefined) return [];
  const found: NodeRecord[] = [];
  for (const property of (map['properties'] as readonly unknown[] | undefined) ?? []) {
    if (!isRecord(property) || property['type'] !== 'Property') continue;
    const value = property['value'];
    if (isFunctionValue(value)) found.push(value);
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

/** The `kind` values of the one `Result` union. */
export const RESULT_KINDS: readonly string[] = ['ok', 'failure', 'defect', 'aborted'];

function isKindKey(key: NodeRecord): boolean {
  return (
    (key['type'] === 'Identifier' && key['name'] === 'kind') ||
    (key['type'] === 'Literal' && key['value'] === 'kind')
  );
}

/** True for a plain property `kind: '<result kind>'`. */
function isResultKindProperty(property: unknown): boolean {
  if (!isRecord(property) || property['type'] !== 'Property' || property['computed'] === true) {
    return false;
  }
  const key = property['key'];
  const value = property['value'];
  if (!isRecord(key) || !isRecord(value)) return false;
  return (
    isKindKey(key) && value['type'] === 'Literal' && RESULT_KINDS.includes(String(value['value']))
  );
}

/** An object literal with a plain (non-computed) `kind` property holding one of the `Result` kinds as a string literal. */
export function isResultShapedObject(node: NodeRecord): boolean {
  if (node['type'] !== 'ObjectExpression') return false;
  return ((node['properties'] as readonly unknown[] | undefined) ?? []).some(isResultKindProperty);
}
