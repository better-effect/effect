import { isRecord } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import type { CoreCallee } from '../../kit/core-callee.ts';
import { queryOf } from '../migrate-combinators/suggest.ts';
import type { TextOf } from '../migrate-combinators/suggest.ts';

interface MapShape {
  readonly types: readonly string[];
  readonly keys: readonly string[];
  readonly roots: readonly NodeRecord[];
}

export interface WrapperSpec {
  readonly errors: readonly string[];
  readonly deps: string;
  readonly roots: readonly NodeRecord[] | undefined;
}

const EMPTY: MapShape = Object.freeze({
  types: Object.freeze([]),
  keys: Object.freeze([]),
  roots: Object.freeze([]),
});

function merged(a: MapShape, b: MapShape): MapShape {
  return {
    types: [...a.types, ...b.types],
    keys: [...a.keys, ...b.keys],
    roots: [...a.roots, ...b.roots],
  };
}

function identifierOf(node: unknown): NodeRecord | undefined {
  return isRecord(node) && node['type'] === 'Identifier' ? node : undefined;
}

function literalKey(property: NodeRecord): string | undefined {
  const key = property['key'];
  if (property['computed'] === true || !isRecord(key)) return undefined;
  const name = key['type'] === 'Identifier' ? key['name'] : key['value'];
  return typeof name !== 'string' || /['\\\n]/.test(name) ? undefined : `'${name}'`;
}

function propertyShape(property: NodeRecord): MapShape | undefined {
  if (property['type'] === 'SpreadElement') {
    const argument = property['argument'];
    return isRecord(argument) ? mapShapeOf(argument) : undefined;
  }
  const key = property['type'] === 'Property' ? literalKey(property) : undefined;
  return key === undefined ? undefined : { ...EMPTY, keys: [key] };
}

function objectShape(node: NodeRecord): MapShape | undefined {
  let shape = EMPTY;
  const properties: unknown = node['properties'];
  if (!Array.isArray(properties)) return undefined;
  for (const property of properties.filter(isRecord)) {
    const part = propertyShape(property);
    if (part === undefined) return undefined;
    shape = merged(shape, part);
  }
  return shape;
}

function mapShapeOf(node: NodeRecord): MapShape | undefined {
  if (node['type'] === 'ObjectExpression') return objectShape(node);
  const name = identifierOf(node);
  if (name !== undefined)
    return { ...EMPTY, types: [`typeof ${String(name['name'])}`], roots: [name] };
  const callee = node['type'] === 'CallExpression' ? identifierOf(node['callee']) : undefined;
  return callee === undefined
    ? undefined
    : { ...EMPTY, types: [`ReturnType<typeof ${String(callee['name'])}>`], roots: [callee] };
}

function pathRoot(node: unknown): NodeRecord | undefined {
  if (!isRecord(node)) return undefined;
  if (node['type'] === 'Identifier') return node;
  return node['type'] === 'MemberExpression' && node['computed'] !== true
    ? pathRoot(node['object'])
    : undefined;
}

function operandRoot(operand: NodeRecord, query: string, text: TextOf): NodeRecord | undefined {
  const call = operand['type'] === 'CallExpression';
  const path = call ? operand['callee'] : operand;
  const root = pathRoot(path);
  if (root === undefined || !isRecord(path)) return undefined;
  const plain = call ? `ReturnType<typeof ${text(path)}>` : `typeof ${text(path)}`;
  return query === plain ? root : undefined;
}

export function wrapperSpecOf(
  operand: NodeRecord,
  map: NodeRecord,
  coreOf: CoreCallee,
  text: TextOf,
): WrapperSpec | undefined {
  const query = queryOf(operand, coreOf, text, operand);
  const shape = mapShapeOf(map);
  if (query === undefined || shape === undefined) return undefined;
  const keys = [...shape.types.map((type) => `keyof ${type}`), ...shape.keys];
  const root = operandRoot(operand, query, text);
  return {
    errors: [`ErrorOf<${query}>`, ...shape.types.map((type) => `WireErrors<${type}>`)],
    deps: `Omit<Deps<${query}>, ${keys.join(' | ')}>`,
    roots: root === undefined ? undefined : [root, ...shape.roots],
  };
}

export function specText(spec: WrapperSpec, errorsOnly: boolean): string {
  const errors = `errors: ${spec.errors.join(' | ')}`;
  return errorsOnly ? `<{ ${errors} }>` : `<{ ${errors}; deps: ${spec.deps} }>`;
}
