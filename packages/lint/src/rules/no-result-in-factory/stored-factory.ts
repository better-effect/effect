import { isRecord } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { listOf } from '../../kit/node-guards.ts';

const PROTOTYPE_KEY = '__proto__';
const FUNCTION_VALUES: ReadonlySet<unknown> = new Set([
  'ArrowFunctionExpression',
  'FunctionExpression',
]);

function staticKeyOf(property: NodeRecord): string | undefined {
  const key = property['key'];
  if (!isRecord(key)) return undefined;
  if (key['type'] === 'Literal') return String(key['value']);
  if (key['type'] === 'Identifier' && property['computed'] !== true) return String(key['name']);
  return undefined;
}

function isPlainInitializer(property: NodeRecord): boolean {
  return (
    property['kind'] === 'init' &&
    property['computed'] !== true &&
    property['method'] !== true &&
    property['shorthand'] !== true
  );
}

function writtenKeyOf(property: NodeRecord): string | undefined {
  const key = staticKeyOf(property);
  return key === PROTOTYPE_KEY && isPlainInitializer(property) ? undefined : key;
}

const isObjectLiteral = (node: unknown): node is NodeRecord =>
  isRecord(node) && node['type'] === 'ObjectExpression';

function entriesInWriteOrder(object: NodeRecord): readonly NodeRecord[] {
  const properties = object['properties'];
  if (!Array.isArray(properties)) return [];
  return listOf(properties)
    .filter(isRecord)
    .flatMap((entry) => {
      if (entry['type'] !== 'SpreadElement') return [entry];
      const spread = entry['argument'];
      return isObjectLiteral(spread) ? entriesInWriteOrder(spread) : [];
    });
}

function factoryOf(entry: NodeRecord): readonly NodeRecord[] {
  const value = entry['value'];
  if (entry['kind'] !== 'init' || !isRecord(value)) return [];
  return FUNCTION_VALUES.has(value['type']) && value['generator'] !== true ? [value] : [];
}

export function storedFactoriesOf(call: NodeRecord): readonly NodeRecord[] {
  const args = call['arguments'];
  const map: unknown = Array.isArray(args) ? args[0] : undefined;
  if (!isObjectLiteral(map)) return [];
  const lastWrites = new Map<string, NodeRecord>();
  for (const entry of entriesInWriteOrder(map)) {
    const key = writtenKeyOf(entry);
    if (key !== undefined) lastWrites.set(key, entry);
  }
  return [...lastWrites.values()].flatMap(factoryOf);
}
