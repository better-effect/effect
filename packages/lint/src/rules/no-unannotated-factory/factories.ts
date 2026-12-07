import type { Context } from '@oxlint/plugins';
import { isRecord } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';

/** The object-literal map of a `wire(map)` call with no type arguments, or undefined for any other node. */
export function wireMapOf(
  node: NodeRecord,
  isWire: (callee: unknown) => boolean,
): NodeRecord | undefined {
  if (node['type'] !== 'CallExpression' || !isWire(node['callee'])) return undefined;
  if (isRecord(node['typeArguments']) || isRecord(node['typeParameters'])) return undefined;
  const args = node['arguments'];
  const first: unknown = Array.isArray(args) ? args[0] : undefined;
  return isRecord(first) && first['type'] === 'ObjectExpression' ? first : undefined;
}

function factoryOf(property: NodeRecord): NodeRecord | undefined {
  if (property['type'] !== 'Property') return undefined;
  const value = property['value'];
  if (!isRecord(value)) return undefined;
  return value['type'] === 'ArrowFunctionExpression' || value['type'] === 'FunctionExpression'
    ? value
    : undefined;
}

function isUsed(context: Context, factory: NodeRecord, param: NodeRecord): boolean {
  const variables = context.sourceCode.getDeclaredVariables(
    factory as unknown as Parameters<typeof context.sourceCode.getDeclaredVariables>[0],
  );
  return variables.some(
    (variable) =>
      variable.name === String(param['name']) &&
      variable.references.some((reference) => (reference.identifier as unknown) !== param),
  );
}

/** True when the first parameter is an unannotated destructure or a used unannotated identifier. */
function needsAnnotation(context: Context, factory: NodeRecord, first: NodeRecord): boolean {
  if (isRecord(first['typeAnnotation'])) return false;
  if (first['type'] === 'ObjectPattern') {
    return Array.isArray(first['properties']) && first['properties'].length > 0;
  }
  return first['type'] === 'Identifier' && isUsed(context, factory, first);
}

/** First parameters of the factories of `map` that have no annotation and are used. */
export function unannotatedParams(map: NodeRecord, context: Context): readonly NodeRecord[] {
  const found: NodeRecord[] = [];
  const properties = map['properties'];
  if (!Array.isArray(properties)) return found;
  for (const property of properties as readonly unknown[]) {
    if (!isRecord(property)) continue;
    const factory = factoryOf(property);
    const params = factory?.['params'];
    const first: unknown = Array.isArray(params) ? params[0] : undefined;
    if (factory === undefined || !isRecord(first)) continue;
    if (needsAnnotation(context, factory, first)) found.push(first);
  }
  return found;
}
