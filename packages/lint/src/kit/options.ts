import type { NodeRecord } from './ast.ts';

function notImplemented(...context: readonly unknown[]): never {
  throw new Error(`not implemented (${String(context.length)} arguments)`);
}

/** The last argument of a call when it is an object literal. */
export function lastObjectArgument(call: NodeRecord): NodeRecord | undefined {
  return notImplemented(call);
}

/** The options argument at `index`: the object literal, `'missing'` when absent, `'opaque'` for an identifier, call or spread. */
export function optionsArgument(
  call: NodeRecord,
  index: number,
): NodeRecord | 'missing' | 'opaque' {
  return notImplemented(call, index);
}

/** The property named `key` (non-computed identifier or string-literal key) of an object literal. */
export function objectProperty(object: NodeRecord, key: string): NodeRecord | undefined {
  return notImplemented(object, key);
}

/** True when the object literal contains a spread element. */
export function hasSpread(object: NodeRecord): boolean {
  return notImplemented(object);
}

/** Static key name of a property, or undefined when computed (non-string) or not a property. */
export function propertyKeyName(property: NodeRecord): string | undefined {
  return notImplemented(property);
}

/** Numeric value of a literal, numeric-separator literal, unary minus, `Infinity` or `Number.POSITIVE_INFINITY`. */
export function numericValue(node: NodeRecord): number | undefined {
  return notImplemented(node);
}

/** Callee name of a call: the identifier name or the member property name. */
export function calleeName(call: NodeRecord): string | undefined {
  return notImplemented(call);
}
