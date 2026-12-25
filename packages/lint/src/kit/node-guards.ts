import type { ESTree, Reference, Scope, SourceCode, Variable } from '@oxlint/plugins';
import { isArray } from '@better-effect/kernel/guards';
import { isHostNode, isNode } from './ast.ts';
import type { NodeRecord } from './ast.ts';

type TypedNode = NodeRecord & { readonly type: string };

export interface CallNode extends NodeRecord {
  readonly type: 'CallExpression';
  readonly callee: TypedNode;
  readonly arguments: readonly TypedNode[];
}

const NO_ITEMS: readonly unknown[] = Object.freeze([]);

const NO_VARIABLES: readonly Variable[] = Object.freeze([]);

export function listOf(value: unknown): readonly unknown[] {
  return isArray(value) ? value : NO_ITEMS;
}

export function childOf(node: NodeRecord, key: string): NodeRecord | undefined {
  const child = node[key];
  return isNode(child) ? child : undefined;
}

export function isProgramNode(value: unknown): value is ESTree.Program {
  return isHostNode(value) && value.type === 'Program' && isArray(Reflect.get(value, 'body'));
}

export function isCallNode(value: unknown): value is CallNode {
  return (
    isNode(value) &&
    value.type === 'CallExpression' &&
    isNode(value['callee']) &&
    isArray(value['arguments']) &&
    value['arguments'].every(isNode)
  );
}

export function scopeAt(sourceCode: SourceCode, node: unknown): Scope | null {
  return isHostNode(node) ? sourceCode.getScope(node) : null;
}

export function visibleVariable(
  scope: Scope | null,
  name: string,
): Scope['variables'][number] | undefined {
  let current = scope;
  while (current !== null) {
    const variable = current.set.get(name);
    if (variable !== undefined) return variable;
    current = current.upper;
  }
  return undefined;
}

export function referenceTo(identifier: unknown, innermost: Scope | null): Reference | undefined {
  for (let scope: Scope | null = innermost; scope !== null; scope = scope.upper) {
    const found = scope.references.find(
      (candidate: Reference) => candidate.identifier === identifier,
    );
    if (found !== undefined) return found;
  }
  return undefined;
}

export function declaredVariablesAt(sourceCode: SourceCode, node: unknown): readonly Variable[] {
  return isHostNode(node) ? sourceCode.getDeclaredVariables(node) : NO_VARIABLES;
}
