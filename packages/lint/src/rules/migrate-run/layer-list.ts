import type { Context } from '@oxlint/plugins';
import { childNodes, nodesOf, pushChildNodes } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { calledEffectMember } from '../../kit/call-shapes.ts';
import { localBindingOf, unwrapped } from '../../kit/local-binding.ts';
import type { Bindings } from './run-env.ts';

const FUNCTION_EXPRESSIONS: ReadonlySet<string> = new Set([
  'ArrowFunctionExpression',
  'FunctionExpression',
]);

function resultsOf(node: NodeRecord): readonly unknown[] {
  switch (node['type']) {
    case 'ConditionalExpression':
      return [node['consequent'], node['alternate']];
    case 'LogicalExpression':
      return [node['left'], node['right']];
    case 'SequenceExpression':
      return nodesOf(node['expressions']).slice(-1);
    default:
      return [];
  }
}

function isLayerList(context: Context, value: unknown): boolean {
  const stack: unknown[] = [value];
  const visited = new Set<NodeRecord>();
  while (stack.length > 0) {
    const current = unwrapped(stack.pop());
    if (current === undefined) continue;
    if (current['type'] === 'ArrayExpression') return true;
    const binding = localBindingOf(context, current);
    if (binding === undefined) {
      for (const result of resultsOf(current)) stack.push(result);
    } else if (!visited.has(binding.owner)) {
      visited.add(binding.owner);
      stack.push(binding.value);
    }
  }
  return false;
}

export function isLayerListProvide(
  context: Context,
  call: NodeRecord,
  bindings: Bindings,
): boolean {
  if (calledEffectMember(call, bindings) !== 'provide') return false;
  const args = nodesOf(call['arguments']);
  return args.length <= 3 && args.slice(0, 2).some((argument) => isLayerList(context, argument));
}

export function containsLayerListProvide(
  context: Context,
  node: NodeRecord,
  bindings: Bindings,
): boolean {
  const stack: NodeRecord[] = [...childNodes(node)];
  while (stack.length > 0) {
    const current = stack.pop();
    if (current === undefined) break;
    if (FUNCTION_EXPRESSIONS.has(String(current['type']))) continue;
    if (current['type'] === 'CallExpression' && isLayerListProvide(context, current, bindings)) {
      return true;
    }
    pushChildNodes(stack, current);
  }
  return false;
}
