import type { Node } from '@oxlint/plugins';
import { lookup } from '../mapping.ts';
import { asNode, asRecord, childNodes, isRecord, parentOf } from './ast.ts';
import type { NodeRecord } from './ast.ts';
import { resolveEffectMember } from './effect-bindings.ts';
import type { EffectBinding } from './effect-bindings.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

/**
 * True when any descendant of `node` resolves to a mapping entry with fix `auto` (inner-first ownership); the callee
 * of a call node is the node's own use and is not counted. Same check as `hasPendingInnerUse` without `includeCallee`.
 */
export function hasPendingAutoDescendant(node: Node, bindings: Bindings): boolean {
  return hasPendingInnerUse(node, bindings);
}

function isFunction(node: NodeRecord): boolean {
  return (
    node['type'] === 'ArrowFunctionExpression' ||
    node['type'] === 'FunctionExpression' ||
    node['type'] === 'FunctionDeclaration'
  );
}

function enclosingFunction(from: NodeRecord): NodeRecord | undefined {
  let current = parentOf(from);
  while (current !== undefined && !isFunction(current)) current = parentOf(current);
  return current;
}

/** True when `node` is the returned expression of a callback argument of a call whose entry has `ownsCallbackReturns`. */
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

/** The callee of the call that receives `callback` as an argument, when it is a node. */
function callbackCalleeOf(callback: NodeRecord): NodeRecord | undefined {
  const call = parentOf(callback);
  if (call === undefined || call['type'] !== 'CallExpression') return undefined;
  if (!Array.isArray(call['arguments'])) return undefined;
  if (!(call['arguments'] as readonly unknown[]).includes(callback)) return undefined;
  const callee = call['callee'];
  return isRecord(callee) ? callee : undefined;
}

const pendingInnerCache = new WeakMap<object, boolean>();
const pendingInnerWithCalleeCache = new WeakMap<object, boolean>();

function isOwnedElsewhere(node: NodeRecord, bindings: Bindings): boolean {
  const type = node['type'];
  if (type !== 'MemberExpression' && type !== 'TSQualifiedName' && type !== 'Identifier') {
    return false;
  }
  const resolved = resolveEffectMember(node as unknown as Node, bindings);
  return resolved !== undefined && lookup(resolved.module, resolved.member)?.fix === 'auto';
}

/**
 * Phase 3 ownership check: true when any descendant of `node` still resolves to a mapping entry with fix `auto`
 * (an inner rule has not rewritten it yet). The callee of a call node is the node's own use and is not counted,
 * unless `includeCallee` is set (the node is an operand of the caller, so its callee is an inner use).
 */
export function hasPendingInnerUse(node: Node, bindings: Bindings, includeCallee = false): boolean {
  const root = asRecord(node);
  const cache = includeCallee ? pendingInnerWithCalleeCache : pendingInnerCache;
  const cached = cache.get(root);
  if (cached !== undefined) return cached;
  const found =
    (includeCallee && isOwnedElsewhere(root, bindings)) ||
    scanDescendants(root, bindings, includeCallee);
  cache.set(root, found);
  return found;
}

/** Depth-first search of the descendants of `root` for a node that is still owned by an inner rule. */
function scanDescendants(root: NodeRecord, bindings: Bindings, includeCallee: boolean): boolean {
  const callee = root['type'] === 'CallExpression' && !includeCallee ? root['callee'] : undefined;
  const stack: NodeRecord[] = childNodes(root).filter((child) => child !== callee);
  while (stack.length > 0) {
    const current = stack.pop();
    if (current === undefined) return false;
    if (isOwnedElsewhere(current, bindings)) return true;
    stack.push(...childNodes(current));
  }
  return false;
}
