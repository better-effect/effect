import type { Node, SourceCode } from '@oxlint/plugins';
import { notImplemented } from './not-implemented.ts';

/** Context members a generated op body may destructure. */
export type ContextMember = 'use' | 'fail' | 'deps' | 'signal' | 'now' | 'sleep' | 'random';

/** Source text of `node`. */
export function textOf(sourceCode: SourceCode, node: Node): string {
  return notImplemented(sourceCode, node);
}

/** Destructuring pattern of the used members in fixed order: use, fail, deps, signal, now, sleep, random. */
export function contextDestructuring(used: ReadonlySet<ContextMember>): string {
  return notImplemented(used);
}

/** Type arguments of a class `extends` clause, under typescript-eslint (`superTypeArguments`) or oxc naming. */
export function superTypeArgs(node: Node): readonly Node[] {
  return notImplemented(node);
}
