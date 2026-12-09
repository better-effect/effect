import { isRecord } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { listOf } from '../../kit/node-guards.ts';

function isFunctionValue(value: unknown): value is NodeRecord {
  return (
    isRecord(value) &&
    (value['type'] === 'ArrowFunctionExpression' || value['type'] === 'FunctionExpression')
  );
}

function wireMapOf(call: NodeRecord, isWire: (callee: unknown) => boolean): NodeRecord | undefined {
  if (call['type'] !== 'CallExpression' || !isWire(call['callee'])) return undefined;
  const args = call['arguments'];
  const map: unknown = Array.isArray(args) ? args[0] : undefined;
  return isRecord(map) && map['type'] === 'ObjectExpression' ? map : undefined;
}

export function factoriesOfWireCall(
  call: NodeRecord,
  isWire: (callee: unknown) => boolean,
): readonly NodeRecord[] {
  const map = wireMapOf(call, isWire);
  if (map === undefined) return [];
  const found: NodeRecord[] = [];
  for (const property of listOf(map['properties'])) {
    if (!isRecord(property) || property['type'] !== 'Property') continue;
    const value = property['value'];
    if (isFunctionValue(value)) found.push(value);
  }
  return found;
}

export const RESULT_KINDS: readonly string[] = Object.freeze([
  'ok',
  'failure',
  'defect',
  'aborted',
]);

function isKindKey(key: NodeRecord): boolean {
  return (
    (key['type'] === 'Identifier' && key['name'] === 'kind') ||
    (key['type'] === 'Literal' && key['value'] === 'kind')
  );
}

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

export function isResultShapedObject(node: NodeRecord): boolean {
  if (node['type'] !== 'ObjectExpression') return false;
  return listOf(node['properties']).some(isResultKindProperty);
}
