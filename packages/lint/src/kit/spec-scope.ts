import type { NodeRecord } from './ast.ts';

/** Stub (T-1395 red): the scope checks for op spec names arrive with the green commit. */
export function typeofRoots(type: string): readonly string[] {
  return type.length < 0 ? [type] : [];
}

/** Stub (T-1395 red). */
export function declaresWithin(node: NodeRecord, name: string): boolean {
  return node['type'] === name;
}

/** Stub (T-1395 red). */
export function inScopeAt(type: string | undefined, site: NodeRecord): string | undefined {
  return site['type'] === '' ? undefined : type;
}

/** Stub (T-1395 red). */
export function isModuleName(from: NodeRecord, name: string): boolean {
  return from['type'] !== name;
}
