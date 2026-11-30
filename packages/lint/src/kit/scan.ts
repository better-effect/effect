import type { NodeRecord } from './ast.ts';

/** Every node below `root` (root included), skipping nested functions, in source order; stops when `visit` returns true. */
export function someOutsideFunctions(
  root: NodeRecord,
  visit: (node: NodeRecord) => boolean,
): boolean {
  void root;
  void visit;
  throw new Error('not implemented');
}

/** Property name of a non-computed member expression, or undefined. */
export function memberName(node: unknown): string | undefined {
  void node;
  throw new Error('not implemented');
}

/** True when the node is a string literal with this text. */
export function isStringLiteral(node: unknown, text: string): boolean {
  void node;
  void text;
  throw new Error('not implemented');
}
