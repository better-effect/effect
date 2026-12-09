import { isRecord, parentOf } from './ast.ts';
import type { NodeRecord } from './ast.ts';
import { isFunctionNode } from './core-ops.ts';

/** Node types that wrap an expression without changing its value (`x satisfies T`, `x as T`, `(x)`). */
const TRANSPARENT: ReadonlySet<string> = new Set([
  'TSSatisfiesExpression',
  'TSAsExpression',
  'ParenthesizedExpression',
]);

/** True for an object literal whose members are all functions or spreads (a factory map). */
function isFactoryMap(object: NodeRecord): boolean {
  const properties = object['properties'] as readonly NodeRecord[];
  const entries = properties.filter((property) => property['type'] !== 'SpreadElement');
  return (
    entries.length > 0 &&
    entries.every((property) => {
      const value = property['value'];
      return property['type'] === 'Property' && isRecord(value) && isFunctionNode(value);
    })
  );
}

/** The function whose value is `build`: an arrow with that expression body, or a function that returns it at the top of its block. */
function returningFunction(build: NodeRecord): NodeRecord | undefined {
  const parent = parentOf(build);
  if (parent === undefined) return undefined;
  if (parent['type'] === 'ArrowFunctionExpression' && parent['body'] === build) return parent;
  if (parent['type'] !== 'ReturnStatement') return undefined;
  const block = parentOf(parent);
  const fn = block === undefined ? undefined : parentOf(block);
  return block?.['type'] === 'BlockStatement' && fn !== undefined && fn['body'] === block
    ? fn
    : undefined;
}

/** True when the factory map `object` is what `wire` is given, a variable holds, or a function returns. */
function isHeldAsMap(object: NodeRecord, isWireCall: (call: NodeRecord) => boolean): boolean {
  let current: NodeRecord = object;
  let parent = parentOf(current);
  while (parent !== undefined && TRANSPARENT.has(String(parent['type']))) {
    current = parent;
    parent = parentOf(current);
  }
  if (parent === undefined) return false;
  switch (parent['type']) {
    case 'CallExpression': {
      const args = parent['arguments'] as readonly unknown[];
      return args[0] === current && isWireCall(parent);
    }
    case 'VariableDeclarator':
      return parent['init'] === current;
    case 'ReturnStatement':
      return true;
    case 'ArrowFunctionExpression':
      return parent['body'] === current;
    default:
      return false;
  }
}

/**
 * True when the op built by `build` (`op(...)(body)`) is what a factory of a factory map returns. `wire` runs such an
 * op once per build, so its body is the factory body: a handle made there is made once per wiring.
 */
export function isFactoryOpBuild(
  build: NodeRecord,
  isWireCall: (call: NodeRecord) => boolean,
): boolean {
  const fn = returningFunction(build);
  const entry = fn === undefined ? undefined : parentOf(fn);
  if (entry?.['type'] !== 'Property' || entry['value'] !== fn) return false;
  const object = parentOf(entry);
  return (
    object?.['type'] === 'ObjectExpression' &&
    isFactoryMap(object) &&
    isHeldAsMap(object, isWireCall)
  );
}
