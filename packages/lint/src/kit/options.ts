import { isRecord } from './ast.ts';
import type { NodeRecord } from './ast.ts';

function argumentsOf(call: NodeRecord): readonly unknown[] {
  const args = call['arguments'];
  return Array.isArray(args) ? (args as readonly unknown[]) : [];
}

/** The last argument of a call when it is an object literal. */
export function lastObjectArgument(call: NodeRecord): NodeRecord | undefined {
  const last = argumentsOf(call).at(-1);
  return isRecord(last) && last['type'] === 'ObjectExpression' ? last : undefined;
}

/** The options argument at `index`: the object literal, `'missing'` when absent, `'opaque'` for an identifier, call or spread. */
export function optionsArgument(
  call: NodeRecord,
  index: number,
): NodeRecord | 'missing' | 'opaque' {
  const argument = argumentsOf(call)[index];
  if (argument === undefined) return 'missing';
  return isRecord(argument) && argument['type'] === 'ObjectExpression' ? argument : 'opaque';
}

/**
 * True when the options argument at `index` is known to set none of `keys`: absent, or an object literal without
 * a spread, a computed key of unknown text or any of the keys.
 */
export function setsNoneOf(call: NodeRecord, index: number, keys: readonly string[]): boolean {
  const options = optionsArgument(call, index);
  if (options === 'opaque') return false;
  if (options === 'missing') return true;
  if (hasSpread(options) || hasOpaqueKey(options)) return false;
  return keys.every((key) => objectProperty(options, key) === undefined);
}

/** Static key name of a property, or undefined when computed (non-string) or not a property. */
export function propertyKeyName(property: NodeRecord): string | undefined {
  if (property['type'] !== 'Property') return undefined;
  const key = property['key'];
  if (!isRecord(key)) return undefined;
  if (key['type'] === 'Literal') return typeof key['value'] === 'string' ? key['value'] : undefined;
  if (key['type'] === 'Identifier' && property['computed'] !== true) return String(key['name']);
  return undefined;
}

/** The record entries of an object literal's `properties`; empty when there is no list. */
function entriesOf(object: NodeRecord): readonly NodeRecord[] {
  const properties = object['properties'];
  return Array.isArray(properties) ? (properties as readonly unknown[]).filter(isRecord) : [];
}

/** The property named `key` (identifier, string-literal or bracketed string-literal key) of an object literal. */
export function objectProperty(object: NodeRecord, key: string): NodeRecord | undefined {
  return entriesOf(object).find((property) => propertyKeyName(property) === key);
}

/** True when the object literal has a bracketed key that is not a string literal (`[k]`, `[f()]`): it may name any key. */
export function hasOpaqueKey(object: NodeRecord): boolean {
  return entriesOf(object).some(
    (property) =>
      property['type'] === 'Property' &&
      property['computed'] === true &&
      propertyKeyName(property) === undefined,
  );
}

/** True when the object literal contains a spread element. */
export function hasSpread(object: NodeRecord): boolean {
  return entriesOf(object).some((property) => property['type'] === 'SpreadElement');
}

/**
 * Numeric value of a literal, numeric-separator literal, unary minus/plus, `Infinity` or `Number.POSITIVE_INFINITY`.
 * `Infinity` is read by syntax: a shadowing local binding is not considered.
 */
export function numericValue(node: NodeRecord): number | undefined {
  switch (node['type']) {
    case 'Literal':
      return typeof node['value'] === 'number' ? node['value'] : undefined;
    case 'Identifier':
      return node['name'] === 'Infinity' ? Infinity : undefined;
    case 'UnaryExpression':
      return signedValue(node);
    case 'MemberExpression':
      return numberConstantValue(node);
    default:
      return undefined;
  }
}

function signedValue(node: NodeRecord): number | undefined {
  const argument = node['argument'];
  const inner = isRecord(argument) ? numericValue(argument) : undefined;
  if (inner === undefined) return undefined;
  if (node['operator'] === '-') return -inner;
  return node['operator'] === '+' ? inner : undefined;
}

/** `Number.POSITIVE_INFINITY` / `Number.NEGATIVE_INFINITY`. */
function numberConstantValue(node: NodeRecord): number | undefined {
  const object = node['object'];
  const property = node['property'];
  if (node['computed'] === true || !isRecord(object) || !isRecord(property)) return undefined;
  if (object['type'] !== 'Identifier' || object['name'] !== 'Number') return undefined;
  if (property['name'] === 'POSITIVE_INFINITY') return Infinity;
  return property['name'] === 'NEGATIVE_INFINITY' ? -Infinity : undefined;
}

/** Name a callee expression stands for: the identifier name or the non-computed member property name. */
export function nameOfCallee(callee: unknown): string | undefined {
  if (!isRecord(callee)) return undefined;
  if (callee['type'] === 'Identifier') return String(callee['name']);
  if (callee['type'] !== 'MemberExpression' || callee['computed'] === true) return undefined;
  const property = callee['property'];
  return isRecord(property) && property['type'] === 'Identifier'
    ? String(property['name'])
    : undefined;
}

/** Callee name of a call: the identifier name or the member property name. */
export function calleeName(call: NodeRecord): string | undefined {
  return nameOfCallee(call['callee']);
}
