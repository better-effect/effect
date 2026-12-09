import type { ESTree, Scope, SourceCode, Variable } from '@oxlint/plugins';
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

function isList(value: unknown): value is readonly unknown[] {
  return Array.isArray(value);
}

export function listOf(value: unknown): readonly unknown[] {
  return isList(value) ? value : NO_ITEMS;
}

export function childOf(node: NodeRecord, key: string): NodeRecord | undefined {
  const child = node[key];
  return isNode(child) ? child : undefined;
}

export function isProgramNode(value: unknown): value is ESTree.Program {
  return isHostNode(value) && value.type === 'Program' && isList(Reflect.get(value, 'body'));
}

export function isCallNode(value: unknown): value is CallNode {
  return (
    isNode(value) &&
    value.type === 'CallExpression' &&
    isNode(value['callee']) &&
    isList(value['arguments']) &&
    value['arguments'].every(isNode)
  );
}

export function scopeAt(sourceCode: SourceCode, node: unknown): Scope | null {
  return isHostNode(node) ? sourceCode.getScope(node) : null;
}

export function declaredVariablesAt(sourceCode: SourceCode, node: unknown): readonly Variable[] {
  return isHostNode(node) ? sourceCode.getDeclaredVariables(node) : NO_VARIABLES;
}
