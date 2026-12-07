import type { ESTree, Node, SourceCode } from '@oxlint/plugins';
import { BARE_IMPORT_MODULES, MAPPING, MODULE_FATES } from '../mapping.ts';
import { collectEffectBindings } from './effect-bindings.ts';
import type { EffectBinding } from './effect-bindings.ts';

const EFFECT_MODULES: ReadonlySet<string> = new Set([
  ...MAPPING.map((entry) => entry.module).filter((module) => !BARE_IMPORT_MODULES.has(module)),
  ...MODULE_FATES.map((fate) => fate.module),
]);

/** The bindings of `collectBindingsWithGlobals` for the node that a `Program` visitor receives. */
export function bindingsOfProgram(
  sourceCode: SourceCode,
  root: Node,
): ReadonlyMap<string, EffectBinding> {
  return collectBindingsWithGlobals(sourceCode, root as unknown as ESTree.Program);
}

/**
 * Bindings of `effect` imports plus a synthetic namespace binding for every unresolved identifier that is the name
 * of an Effect module (`Data`, `Schema`, ...) and not a JavaScript global. Fixers use it so a rewrite also works
 * on a snippet whose imports are handled by another pass.
 */
export function collectBindingsWithGlobals(
  sourceCode: SourceCode,
  program: ESTree.Program,
): ReadonlyMap<string, EffectBinding> {
  const bindings = new Map(collectEffectBindings(program));
  for (const reference of sourceCode.scopeManager.globalScope?.through ?? []) {
    const name = reference.identifier.name;
    if (bindings.has(name) || name in globalThis || !EFFECT_MODULES.has(name)) continue;
    bindings.set(name, { local: name, module: name, source: 'effect', shape: 'named' });
  }
  return bindings;
}
