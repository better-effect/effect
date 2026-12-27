import { isRecord, nodesOf, parentOf } from './ast.ts';
import type { NodeRecord } from './ast.ts';
import { isFunctionNode } from './core-ops.ts';
import { listOf } from './node-guards.ts';

const TRANSPARENT: ReadonlySet<string> = new Set([
  'TSSatisfiesExpression',
  'TSAsExpression',
  'ParenthesizedExpression',
]);

function isFactoryMap(object: NodeRecord): boolean {
  const properties = nodesOf(object['properties']);
  const entries = properties.filter((property) => property['type'] !== 'SpreadElement');
  return (
    entries.length > 0 &&
    entries.every((property) => {
      const value = property['value'];
      return property['type'] === 'Property' && isRecord(value) && isFunctionNode(value);
    })
  );
}

function returningFunction(build: NodeRecord): NodeRecord | undefined {
  const parent = parentOf(build);
  if (parent === undefined) return undefined;
  if (parent['type'] === 'ArrowFunctionExpression' && parent['body'] === build) return parent;
  if (parent['type'] !== 'ReturnStatement') return undefined;
  const block = parentOf(parent);
  const fn = block === undefined ? undefined : parentOf(block);
  return block?.['type'] === 'BlockStatement' && fn?.['body'] === block ? fn : undefined;
}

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
      const args = listOf(parent['arguments']);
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
