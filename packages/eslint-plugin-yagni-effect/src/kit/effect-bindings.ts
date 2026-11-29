import type { ESTree, Node } from '@oxlint/plugins';

type Program = ESTree.Program;
import { notImplemented } from './not-implemented.ts';

/** One local name bound to an `effect` import. */
export interface EffectBinding {
  /** Local identifier in the file. */
  readonly local: string;
  /** Effect module (`Effect`, `Data`, ...), or `*` for the root namespace import. */
  readonly module: string;
  /** Import source, e.g. `effect` or `effect/Effect`. */
  readonly source: string;
  /** Import shape. */
  readonly shape: 'named' | 'namespace' | 'default';
}

/** A resolved `<module>.<member>` use. */
export interface EffectMember {
  readonly module: string;
  readonly member: string;
}

/** Collects the local names bound to `effect` imports, keyed by local name. */
export function collectEffectBindings(program: Program): ReadonlyMap<string, EffectBinding> {
  return notImplemented(program);
}

/**
 * Resolves `Effect.gen` (member expression), `Effect.Effect` (qualified name) and identifiers imported from
 * `effect/<Module>` to their module and member. Shadowed locals do not resolve.
 */
export function resolveEffectMember(
  node: Node,
  bindings: ReadonlyMap<string, EffectBinding>,
): EffectMember | undefined {
  return notImplemented(node, bindings);
}

/** True when `node` sits inside the generator function passed to `Effect.gen` or `Effect.fn`. */
export function isInsideEffectGenerator(
  node: Node,
  bindings: ReadonlyMap<string, EffectBinding>,
): boolean {
  return notImplemented(node, bindings);
}
