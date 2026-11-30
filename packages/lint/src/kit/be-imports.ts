import type { Node } from '@oxlint/plugins';

/** Better-effect packages whose imports the backlog rules recognise (`@better-effect/<pkg>` and `@better-effect/kit/<pkg>`). */
export const BE_PACKAGES: readonly string[] = [
  'core',
  'schedule',
  'cache',
  'wire',
  'sync',
  'stream',
  'schema',
  'config',
  'otel',
  'test',
];

/** A better-effect export a local name is bound to. */
export interface BeName {
  readonly pkg: string;
  readonly name: string;
}

function notImplemented(...context: readonly unknown[]): never {
  throw new Error(`not implemented (${String(context.length)} arguments)`);
}

/** Local name to the better-effect export it imports: value imports of both specifier styles, alias aware, type-only skipped. */
export function betterEffectNames(program: Node): ReadonlyMap<string, BeName> {
  return notImplemented(program);
}

/** Local namespace name (`import * as be from '@better-effect/core'`) to its package. */
export function betterEffectNamespaces(program: Node): ReadonlyMap<string, string> {
  return notImplemented(program);
}

/** The better-effect export a callee names: an Identifier or `ns.member`. */
export function beCallee(
  callee: unknown,
  names: ReadonlyMap<string, BeName>,
  namespaces: ReadonlyMap<string, string>,
): BeName | undefined {
  return notImplemented(callee, names, namespaces);
}

/** True when `node` is a call expression whose callee is export `exportName` of package `pkg`. */
export function isBeCall(
  node: unknown,
  names: ReadonlyMap<string, BeName>,
  namespaces: ReadonlyMap<string, string>,
  pkg: string,
  exportName: string,
): boolean {
  return notImplemented(node, names, namespaces, pkg, exportName);
}

/** True when the file imports `effect`, `effect/*` or `@effect/*`. */
export function importsEffect(program: Node): boolean {
  return notImplemented(program);
}
