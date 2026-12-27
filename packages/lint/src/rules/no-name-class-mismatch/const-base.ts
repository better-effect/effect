import type { Context } from '@oxlint/plugins';
import { descendantNodes, identifierName, isRecord, nodesOf, parentOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import type { BeName } from '../../kit/better-effect-imports.ts';
import type { ScopeVariable } from '../../kit/core-callee.ts';
import { visibleVariable } from '../../kit/node-guards.ts';
import { isNamedErrorCall } from '../../kit/failure-tag.ts';
import { scopeOf } from '../../kit/imports.ts';

export interface BetterEffectImports {
  readonly names: ReadonlyMap<string, BeName>;
  readonly namespaces: ReadonlyMap<string, string>;
}

export interface ConstBase {
  readonly call: NodeRecord;
  readonly literals: readonly NodeRecord[];
  readonly shared: boolean;
}

function isObjectFreeze(callee: unknown): boolean {
  return (
    isRecord(callee) &&
    callee['type'] === 'MemberExpression' &&
    identifierName(callee['object']) === 'Object' &&
    identifierName(callee['property']) === 'freeze'
  );
}

function wrappedBy(node: NodeRecord): NodeRecord | undefined {
  if (node['type'] === 'TSInstantiationExpression') {
    return isRecord(node['expression']) ? node['expression'] : undefined;
  }
  if (node['type'] !== 'CallExpression' || !isObjectFreeze(node['callee'])) return undefined;
  return nodesOf(node['arguments']).at(0);
}

function unwrapped(node: NodeRecord): NodeRecord {
  const inner = wrappedBy(node);
  return inner === undefined ? node : unwrapped(inner);
}

function constInitOf(variable: ScopeVariable): NodeRecord | undefined {
  const [definition] = variable.defs;
  if (definition?.type !== 'Variable') return undefined;
  const declaration: unknown = definition.parent;
  const declarator: unknown = definition.node;
  if (!isRecord(declaration) || declaration['kind'] !== 'const') return undefined;
  if (!isRecord(declarator) || identifierName(declarator['id']) === undefined) return undefined;
  return isRecord(declarator['init']) ? declarator['init'] : undefined;
}

function literalArgumentsOf(variable: ScopeVariable): readonly NodeRecord[] {
  const name: unknown = variable.defs[0]?.name;
  const annotation = isRecord(name) ? name['typeAnnotation'] : undefined;
  if (!isRecord(annotation)) return [];
  return descendantNodes(annotation)
    .filter((node) => node['type'] === 'TSTypeParameterInstantiation')
    .flatMap((node) => nodesOf(node['params']))
    .filter((type) => type['type'] === 'TSLiteralType')
    .flatMap((type) => nodesOf([type['literal']]));
}

function isExported(variable: ScopeVariable): boolean {
  const declaration: unknown = variable.defs[0]?.parent;
  return isRecord(declaration) && parentOf(declaration)?.['type'] === 'ExportNamedDeclaration';
}

export function constBaseOf(
  context: Context,
  base: NodeRecord,
  { names, namespaces }: BetterEffectImports,
): ConstBase | undefined {
  const variable = visibleVariable(scopeOf(context, base), String(base['name']));
  const init = variable === undefined ? undefined : constInitOf(variable);
  if (variable === undefined || init === undefined) return undefined;
  const call = unwrapped(init);
  if (!isNamedErrorCall(call, names, namespaces)) return undefined;
  const reads = variable.references.filter((reference) => reference.isRead());
  return {
    call,
    literals: literalArgumentsOf(variable),
    shared: reads.length > 1 || isExported(variable),
  };
}
