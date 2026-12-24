import type { Node } from '@oxlint/plugins';
import { lookup } from '../mapping.ts';
import {
  asNode,
  asRecord,
  childNodes,
  isRecord,
  nodesOf,
  parentOf,
  pushChildNodes,
} from './ast.ts';
import type { NodeRecord } from './ast.ts';
import { enclosingFunction } from './core-ops.ts';
import { resolveEffectMember } from './effect-bindings.ts';
import type { EffectBinding } from './effect-bindings.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

export function hasPendingAutoDescendant(node: Node, bindings: Bindings): boolean {
  return hasPendingInnerUse(node, bindings);
}

export function isOwnedCallbackReturn(node: Node, bindings: Bindings): boolean {
  const record = asRecord(node);
  const parent = parentOf(record);
  if (parent === undefined) return false;
  let callback: NodeRecord | undefined;
  if (parent['type'] === 'ArrowFunctionExpression' && parent['body'] === record) callback = parent;
  else if (parent['type'] === 'ReturnStatement') callback = enclosingFunction(parent);
  if (callback === undefined) return false;
  const callee = callbackCalleeOf(callback);
  if (callee === undefined) return false;
  const resolved = resolveEffectMember(asNode(callee), bindings);
  return (
    resolved !== undefined && lookup(resolved.module, resolved.member)?.ownsCallbackReturns === true
  );
}

function callbackCalleeOf(callback: NodeRecord): NodeRecord | undefined {
  const call = parentOf(callback);
  if (call === undefined || call['type'] !== 'CallExpression') return undefined;
  if (!nodesOf(call['arguments']).includes(callback)) return undefined;
  const callee = call['callee'];
  return isRecord(callee) ? callee : undefined;
}

function isOwnedElsewhere(node: NodeRecord, bindings: Bindings): boolean {
  const type = node['type'];
  if (type !== 'MemberExpression' && type !== 'TSQualifiedName' && type !== 'Identifier') {
    return false;
  }
  const resolved = resolveEffectMember(asNode(node), bindings);
  return resolved !== undefined && lookup(resolved.module, resolved.member)?.fix === 'auto';
}

export function hasPendingInnerUse(node: Node, bindings: Bindings, includeCallee = false): boolean {
  const root = asRecord(node);
  return (
    (includeCallee && isOwnedElsewhere(root, bindings)) ||
    scanDescendants(root, bindings, includeCallee)
  );
}

function scanDescendants(root: NodeRecord, bindings: Bindings, includeCallee: boolean): boolean {
  const callee = root['type'] === 'CallExpression' && !includeCallee ? root['callee'] : undefined;
  const stack: NodeRecord[] = childNodes(root).filter((child) => child !== callee);
  while (stack.length > 0) {
    const current = stack.pop();
    if (current === undefined) return false;
    if (isOwnedElsewhere(current, bindings)) return true;
    pushChildNodes(stack, current);
  }
  return false;
}
