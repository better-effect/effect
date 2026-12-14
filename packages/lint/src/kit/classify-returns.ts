import type { Context } from '@oxlint/plugins';
import { isRecord, nameOrValueOf, nodesOf, stringTextOf } from './ast.ts';
import type { NodeRecord } from './ast.ts';
import { isFunctionNode } from './core-ops.ts';
import { localBindingOf, nodeKey, unwrapped } from './local-binding.ts';
import { returnedExpressions } from './scan.ts';

const CLASSIFY = 'classify';

interface Walk {
  readonly context: Context;
  readonly seen: Set<string>;
  readonly found: NodeRecord[];
}

function keyTextOf(property: NodeRecord): string | undefined {
  const key = property['key'];
  return property['computed'] === true ? stringTextOf(key) : nameOrValueOf(key);
}

function winningClassify(options: NodeRecord): NodeRecord | undefined {
  for (const property of nodesOf(options['properties']).toReversed()) {
    if (property['type'] !== 'Property') return undefined;
    const text = keyTextOf(property);
    if (text === undefined) return undefined;
    if (text === CLASSIFY) return property['kind'] === 'init' ? property : undefined;
  }
  return undefined;
}

function optionsOf(call: NodeRecord): NodeRecord | undefined {
  const [first] = nodesOf(call['arguments']);
  const options = unwrapped(first);
  return options?.['type'] === 'ObjectExpression' ? options : undefined;
}

function functionOf(context: Context, node: NodeRecord | undefined): NodeRecord | undefined {
  if (node === undefined) return undefined;
  if (isFunctionNode(node)) return node;
  const binding = localBindingOf(context, node);
  return binding !== undefined && isFunctionNode(binding.value) ? binding.value : undefined;
}

function classifyFunctionOf(context: Context, call: NodeRecord): NodeRecord | undefined {
  const options = optionsOf(call);
  const property = options === undefined ? undefined : winningClassify(options);
  return functionOf(context, unwrapped(property?.['value']));
}

function walkFunction(walk: Walk, fn: NodeRecord): void {
  const key = nodeKey(fn);
  if (walk.seen.has(key)) return;
  walk.seen.add(key);
  for (const expression of returnedExpressions(fn)) walkValue(walk, expression);
}

function walkBinding(walk: Walk, node: NodeRecord): void {
  const binding = localBindingOf(walk.context, node);
  if (binding?.owner['type'] !== 'VariableDeclarator') return;
  const key = nodeKey(binding.owner);
  if (walk.seen.has(key)) return;
  walk.seen.add(key);
  walkValue(walk, binding.value);
}

function walkCall(walk: Walk, call: NodeRecord): void {
  const binding = localBindingOf(walk.context, call['callee']);
  if (binding !== undefined && isFunctionNode(binding.value)) walkFunction(walk, binding.value);
}

function walkLogical(walk: Walk, node: NodeRecord): void {
  if (node['operator'] !== '&&') walkValue(walk, node['left']);
  walkValue(walk, node['right']);
}

function walkSequence(walk: Walk, node: NodeRecord): void {
  walkValue(walk, nodesOf(node['expressions']).at(-1));
}

function walkConditional(walk: Walk, node: NodeRecord): void {
  walkValue(walk, node['consequent']);
  walkValue(walk, node['alternate']);
}

function walkNew(walk: Walk, node: NodeRecord): void {
  const callee = unwrapped(node['callee']);
  if (callee !== undefined) walk.found.push(callee);
}

const WALKERS: ReadonlyMap<string, (walk: Walk, node: NodeRecord) => void> = new Map([
  ['NewExpression', walkNew],
  ['ConditionalExpression', walkConditional],
  ['LogicalExpression', walkLogical],
  ['SequenceExpression', walkSequence],
  ['Identifier', walkBinding],
  ['CallExpression', walkCall],
]);

function walkValue(walk: Walk, expression: unknown): void {
  const node = unwrapped(expression);
  if (!isRecord(node)) return;
  WALKERS.get(String(node['type']))?.(walk, node);
}

export function returnedClassCallees(context: Context, call: NodeRecord): readonly NodeRecord[] {
  const fn = classifyFunctionOf(context, call);
  if (fn === undefined) return [];
  const walk: Walk = { context, seen: new Set(), found: [] };
  walkFunction(walk, fn);
  return walk.found;
}
