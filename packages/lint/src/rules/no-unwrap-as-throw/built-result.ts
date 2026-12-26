import { isRecord, stringTextOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { listOf } from '../../kit/node-guards.ts';
import { hasSpread, objectProperty } from '../../kit/options.ts';

export interface BuiltResult {
  readonly kind: string;
  readonly payload: NodeRecord | undefined;
}

const PAYLOAD_KEYS: ReadonlyMap<string, string> = new Map([
  ['failure', 'error'],
  ['defect', 'defect'],
  ['aborted', 'reason'],
]);

const LITERAL_PROPERTY_COUNT = 2;

export function onlyArgument(call: NodeRecord): NodeRecord | undefined {
  const args = listOf(call['arguments']);
  const first = args[0];
  if (args.length !== 1 || !isRecord(first)) return undefined;
  return first['type'] === 'SpreadElement' ? undefined : first;
}

function plainValue(property: NodeRecord | undefined): NodeRecord | undefined {
  if (property === undefined || property['kind'] !== 'init' || property['method'] === true) {
    return undefined;
  }
  const value = property['value'];
  return isRecord(value) ? value : undefined;
}

function literalResult(literal: NodeRecord): BuiltResult | undefined {
  if (hasSpread(literal)) return undefined;
  const kind = stringTextOf(plainValue(objectProperty(literal, 'kind')));
  const key = kind === undefined ? undefined : PAYLOAD_KEYS.get(kind);
  if (kind === undefined || key === undefined) return undefined;
  const isPair = listOf(literal['properties']).length === LITERAL_PROPERTY_COUNT;
  return { kind, payload: isPair ? plainValue(objectProperty(literal, key)) : undefined };
}

export function builtResult(
  argument: unknown,
  isErr: (callee: unknown) => boolean,
): BuiltResult | undefined {
  if (!isRecord(argument)) return undefined;
  if (argument['type'] === 'ObjectExpression') return literalResult(argument);
  if (argument['type'] !== 'CallExpression' || !isErr(argument['callee'])) return undefined;
  return { kind: 'failure', payload: onlyArgument(argument) };
}
