import type { Context, Variable } from '@oxlint/plugins';
import { childNodes, isRecord, nodesOf, pushChildNodes } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { calledEffectMember } from '../../kit/call-shapes.ts';
import { unwrapped } from '../../kit/local-binding.ts';
import { valueAt } from '../migrate-time/clock-binding.ts';
import type { Bindings } from './run-env.ts';

const FUNCTION_EXPRESSIONS: ReadonlySet<string> = new Set([
  'ArrowFunctionExpression',
  'FunctionExpression',
]);

const VALUE_DEFINITIONS: ReadonlySet<string> = new Set(['ClassName', 'FunctionName', 'Variable']);

interface LocalBinding {
  readonly owner: NodeRecord;
  readonly value: NodeRecord;
}

function valueDefinitionsOf(variable: Variable): readonly NodeRecord[] {
  return variable.defs.flatMap((definition) => {
    const node: unknown = definition.node;
    return VALUE_DEFINITIONS.has(definition.type) && isRecord(node) ? [node] : [];
  });
}

function constBindingOf(definition: NodeRecord): LocalBinding | undefined {
  const declaration = definition['parent'];
  const id = definition['id'];
  const value = unwrapped(definition['init']);
  if (
    definition['type'] !== 'VariableDeclarator' ||
    !isRecord(declaration) ||
    declaration['kind'] !== 'const' ||
    !isRecord(id) ||
    id['type'] !== 'Identifier' ||
    value === undefined
  ) {
    return undefined;
  }
  return { owner: definition, value };
}

function bindingOfDefinition(definition: NodeRecord): LocalBinding | undefined {
  if (definition['type'] === 'VariableDeclarator') return constBindingOf(definition);
  if (definition['type'] === 'ClassDeclaration' && definition['declare'] !== true) {
    return { owner: definition, value: definition };
  }
  if (definition['type'] === 'FunctionDeclaration' && isRecord(definition['body'])) {
    return { owner: definition, value: definition };
  }
  return undefined;
}

function localBindingOf(variable: Variable): LocalBinding | undefined {
  const definitions = valueDefinitionsOf(variable);
  if (definitions.length !== 1) return undefined;
  const [definition] = definitions;
  if (definition === undefined) return undefined;
  return bindingOfDefinition(definition);
}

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
    const name = current['type'] === 'Identifier' ? String(current['name']) : undefined;
    const variable = name === undefined ? undefined : valueAt(context.sourceCode, current, name);
    const binding = variable === undefined ? undefined : localBindingOf(variable);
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
  for (let current = stack.pop(); current !== undefined; current = stack.pop()) {
    if (FUNCTION_EXPRESSIONS.has(String(current['type']))) continue;
    if (isLayerListProvide(context, current, bindings)) return true;
    pushChildNodes(stack, current);
  }
  return false;
}
