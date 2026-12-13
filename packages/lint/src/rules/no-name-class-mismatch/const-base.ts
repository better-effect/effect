import type { Context } from '@oxlint/plugins';
import { identifierName, isRecord, nodesOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import type { BeName } from '../../kit/better-effect-imports.ts';
import { visibleVariable } from '../../kit/core-callee.ts';
import type { ScopeVariable } from '../../kit/core-callee.ts';
import { isNamedErrorCall } from '../../kit/failure-tag.ts';
import { scopeOf } from '../../kit/imports.ts';

export interface BetterEffectImports {
  readonly names: ReadonlyMap<string, BeName>;
  readonly namespaces: ReadonlyMap<string, string>;
}

export interface ConstBase {
  readonly call: NodeRecord;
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
  return { call, shared: reads.length > 1 };
}
