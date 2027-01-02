import { enclosing, isRecord, nodesOf, parentOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { isFunctionNode } from '../../kit/core-ops.ts';
import { awaitedUseOf } from './gate.ts';
import { memberOf, WRITES } from './observable-shared.ts';
import type { ObservableEnv } from './observable-shared.ts';

const COMPARISONS: ReadonlySet<string> = new Set(['===', '!==', '==', '!=', 'instanceof', 'in']);
const READ_PARTS: ReadonlySet<string> = new Set([
  'ChainExpression',
  'LogicalExpression',
  'MemberExpression',
  'TSNonNullExpression',
  'UnaryExpression',
]);

interface Use {
  readonly within: NodeRecord | undefined;
  readonly isRead: boolean;
  readonly isReadAfter: boolean;
  readonly isTested: boolean;
}

function isRunLater(node: NodeRecord): boolean {
  return isFunctionNode(node) && parentOf(node)?.['callee'] !== node;
}

function isTest(node: NodeRecord, parent: NodeRecord): boolean {
  if (parent['type'] === 'BinaryExpression') return COMPARISONS.has(String(parent['operator']));
  return parent['type'] === 'SwitchStatement' || parent['test'] === node;
}

function isReadPart(node: NodeRecord, parent: NodeRecord): boolean {
  if (parent['type'] === 'CallExpression') return nodesOf(parent['arguments']).includes(node);
  return READ_PARTS.has(String(parent['type']));
}

function isTested(read: NodeRecord): boolean {
  let current = read;
  let parent = parentOf(read);
  while (parent !== undefined && isReadPart(current, parent)) {
    current = parent;
    parent = parentOf(parent);
  }
  return parent !== undefined && isTest(current, parent);
}

function useAt(env: ObservableEnv, call: NodeRecord, member: string): Use {
  const write = WRITES.get(member);
  return {
    within: enclosing(call, isRunLater),
    isRead: write === undefined || write.applies || write.reads !== undefined,
    isReadAfter: write?.reads === 'after',
    isTested: write === undefined && isTested(awaitedUseOf(env, call)?.awaited ?? call),
  };
}

function useOf(env: ObservableEnv, identifier: unknown): Use | undefined {
  const call = isRecord(identifier) ? parentOf(identifier) : undefined;
  const member = call === undefined ? undefined : memberOf(env, call);
  return call === undefined || member === undefined || member === 'changes'
    ? undefined
    : useAt(env, call, member);
}

function narrows(use: Use, other: Use, isUnion: boolean): boolean {
  if (use === other || use.within !== other.within || !use.isRead) return false;
  return isUnion || (use.isTested && other.isRead);
}

export function isNarrowed(
  env: ObservableEnv,
  identifiers: readonly unknown[],
  isUnion: boolean,
): boolean {
  const uses = identifiers.flatMap((identifier) => useOf(env, identifier) ?? []);
  return uses.some(
    (use) => (isUnion && use.isReadAfter) || uses.some((other) => narrows(use, other, isUnion)),
  );
}
