import { isRecord } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import type { CoreCallee } from '../../kit/core-callee.ts';
import { queryOf } from '../migrate-combinators/suggest.ts';
import type { TextOf } from '../migrate-combinators/suggest.ts';

/** What a factory map is made of, in type terms: the types it is or spreads, and the literal keys of its own factories. */
interface MapShape {
  readonly types: readonly string[];
  readonly keys: readonly string[];
  /** Identifiers the type texts start from. */
  readonly roots: readonly NodeRecord[];
}

/** The spec of the provide wrapper (T-1372): its errors (a union) and the deps the map leaves over. */
export interface WrapperSpec {
  readonly errors: readonly string[];
  readonly deps: string;
  /** Identifiers the texts start from; undefined when they cannot all be named (a combinator or op-call operand). */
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

/** `'name'` of a plain or string-literal key that needs no escaping; undefined for a computed or other key. */
function literalKey(property: NodeRecord): string | undefined {
  const key = property['key'];
  if (property['computed'] === true || !isRecord(key)) return undefined;
  const name = key['type'] === 'Identifier' ? key['name'] : key['value'];
  return typeof name !== 'string' || /['\\\n]/.test(name) ? undefined : `'${name}'`;
}

/** A spread of a map, or a factory under a literal key (which adds its key, its failures cannot be stated). */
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
  for (const property of node['properties'] as readonly NodeRecord[]) {
    const part = propertyShape(property);
    if (part === undefined) return undefined;
    shape = merged(shape, part);
  }
  return shape;
}

/** Type shape of a factory map node (a name, a call of a named function, or a literal); undefined when it has none. */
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

/** Leftmost identifier of a non-computed member path, or undefined. */
function pathRoot(node: unknown): NodeRecord | undefined {
  if (!isRecord(node)) return undefined;
  if (node['type'] === 'Identifier') return node;
  return node['type'] === 'MemberExpression' && node['computed'] !== true
    ? pathRoot(node['object'])
    : undefined;
}

/**
 * Identifier the operand query starts from, when the query is `typeof <path>` of the operand or `ReturnType<typeof <path>>`
 * of its callee; undefined for a query read through a core combinator or a migrated op call (its texts name more).
 */
function operandRoot(operand: NodeRecord, query: string, text: TextOf): NodeRecord | undefined {
  const call = operand['type'] === 'CallExpression';
  const path = call ? operand['callee'] : operand;
  const root = pathRoot(path);
  if (root === undefined || !isRecord(path)) return undefined;
  const plain = call ? `ReturnType<typeof ${text(path)}>` : `typeof ${text(path)}`;
  return query === plain ? root : undefined;
}

/**
 * Spec of `provide(operand, await use(wire(map).deps))` in its wrapper op: the errors of the operand and of the map's
 * factories, the operand deps without the keys of the map. Undefined when the operand has no type query or the map has
 * no type shape (a computed key, a spread of anything but a name or a call of a name): the wrapper then stays without
 * a spec and tsc reports what is missing.
 */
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

/** `<{ errors: ...; deps: ... }>` of a spec; a wrapper directly under `run` states its errors only. */
export function specText(spec: WrapperSpec, errorsOnly: boolean): string {
  const errors = `errors: ${spec.errors.join(' | ')}`;
  return errorsOnly ? `<{ ${errors} }>` : `<{ ${errors}; deps: ${spec.deps} }>`;
}
