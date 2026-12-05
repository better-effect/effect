import type { ESTree, Scope, SourceCode, Variable } from '@oxlint/plugins';
import type { NodeRecord } from './ast.ts';

export interface CallNode extends NodeRecord {
  readonly type: 'CallExpression';
  readonly callee: NodeRecord;
  readonly arguments: readonly NodeRecord[];
}

export function listOf(value: unknown): readonly unknown[] {
  throw new Error('not implemented');
}

export function childOf(node: NodeRecord, key: string): NodeRecord | undefined {
  throw new Error('not implemented');
}

export function isProgramNode(value: unknown): value is ESTree.Program {
  throw new Error('not implemented');
}

export function isCallNode(value: unknown): value is CallNode {
  throw new Error('not implemented');
}

export function scopeAt(sourceCode: SourceCode, node: unknown): Scope | null {
  throw new Error('not implemented');
}

export function declaredVariablesAt(sourceCode: SourceCode, node: unknown): readonly Variable[] {
  throw new Error('not implemented');
}
