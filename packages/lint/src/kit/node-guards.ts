import type { ESTree, Scope, SourceCode, Variable } from '@oxlint/plugins';
import type { NodeRecord } from './ast.ts';

type TypedNode = NodeRecord & { readonly type: string };

export interface CallNode extends NodeRecord {
  readonly type: 'CallExpression';
  readonly callee: TypedNode;
  readonly arguments: readonly TypedNode[];
}

export function listOf(value: unknown): readonly unknown[] {
  throw notImplemented(value);
}

export function childOf(node: NodeRecord, key: string): NodeRecord | undefined {
  throw notImplemented(node, key);
}

export function isProgramNode(value: unknown): value is ESTree.Program {
  throw notImplemented(value);
}

export function isCallNode(value: unknown): value is CallNode {
  throw notImplemented(value);
}

export function scopeAt(sourceCode: SourceCode, node: unknown): Scope | null {
  throw notImplemented(sourceCode, node);
}

export function declaredVariablesAt(sourceCode: SourceCode, node: unknown): readonly Variable[] {
  throw notImplemented(sourceCode, node);
}
