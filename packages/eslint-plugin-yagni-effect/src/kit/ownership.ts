import type { Node } from '@oxlint/plugins';
import type { EffectBinding } from './effect-bindings.ts';
import { notImplemented } from './not-implemented.ts';

/**
 * True when any descendant of `node` resolves to a mapping entry with fix `auto` (inner-first ownership).
 * Nested function bodies are skipped only when the owning rule says so.
 */
export function hasPendingAutoDescendant(
  node: Node,
  bindings: ReadonlyMap<string, EffectBinding>,
): boolean {
  return notImplemented(node, bindings);
}

/** True when `node` is the returned expression of a callback argument of a call whose entry has `ownsCallbackReturns`. */
export function isOwnedCallbackReturn(
  node: Node,
  bindings: ReadonlyMap<string, EffectBinding>,
): boolean {
  return notImplemented(node, bindings);
}
