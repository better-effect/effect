import type { Node } from '@oxlint/plugins';
import { lookup } from '../mapping.ts';
import { asRecord, childNodes, isRecord, parentOf } from './ast.ts';
import type { NodeRecord } from './ast.ts';
import { resolveEffectMember } from './effect-bindings.ts';
import type { EffectBinding } from './effect-bindings.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

const pendingCache = new WeakMap<object, boolean>();

function isAutoUse(node: NodeRecord, bindings: Bindings): boolean {
  const type = node['type'];
  if (type !== 'MemberExpression' && type !== 'TSQualifiedName' && type !== 'Identifier') {
    return false;
  }
  const resolved = resolveEffectMember(node as unknown as Node, bindings);
  return resolved !== undefined && lookup(resolved.module, resolved.member)?.legacyFix === 'auto';
}

/**
 * True when any descendant of `node` resolves to a mapping entry with fix `auto` (inner-first ownership).
 * The callee of a call node is the node's own use and is not counted. The scan uses an explicit stack and
 * the result is memoised per node.
 */
export function hasPendingAutoDescendant(node: Node, bindings: Bindings): boolean {
  const root = asRecord(node);
  const cached = pendingCache.get(root);
  if (cached !== undefined) return cached;
  const stack: NodeRecord[] = [];
  const callee = root['type'] === 'CallExpression' ? root['callee'] : undefined;
  for (const child of childNodes(root)) if (child !== callee) stack.push(child);
  let found = false;
  while (stack.length > 0 && !found) {
    const current = stack.pop();
    if (current === undefined) break;
    if (isAutoUse(current, bindings)) found = true;
    else stack.push(...childNodes(current));
  }
  pendingCache.set(root, found);
  return found;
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
  const call = parentOf(callback);
  if (
    call === undefined ||
    call['type'] !== 'CallExpression' ||
    !Array.isArray(call['arguments']) ||
    !(call['arguments'] as readonly unknown[]).includes(callback) ||
    !isRecord(call['callee'])
  ) {
    return false;
  }
  const resolved = resolveEffectMember(call['callee'] as unknown as Node, bindings);
  return (
    resolved !== undefined && lookup(resolved.module, resolved.member)?.ownsCallbackReturns === true
  );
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
  const stack: NodeRecord[] = [];
  const callee = root['type'] === 'CallExpression' && !includeCallee ? root['callee'] : undefined;
  if (includeCallee && isOwnedElsewhere(root, bindings)) {
    cache.set(root, true);
    return true;
  }
  for (const child of childNodes(root)) if (child !== callee) stack.push(child);
  let found = false;
  while (stack.length > 0 && !found) {
    const current = stack.pop();
    if (current === undefined) break;
    if (isOwnedElsewhere(current, bindings)) found = true;
    else stack.push(...childNodes(current));
  }
  cache.set(root, found);
  return found;
}
