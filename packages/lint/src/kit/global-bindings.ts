import type { ESTree, Node, SourceCode } from '@oxlint/plugins';
import { BARE_IMPORT_MODULES, MAPPING, MODULE_FATES } from '../mapping.ts';
import { collectEffectBindings } from './effect-bindings.ts';
import type { EffectBinding } from './effect-bindings.ts';
import { isProgramNode } from './node-guards.ts';

const EFFECT_MODULES: ReadonlySet<string> = new Set([
  ...MAPPING.map((entry) => entry.module).filter((module) => !BARE_IMPORT_MODULES.has(module)),
  ...MODULE_FATES.map((fate) => fate.module),
]);

export function bindingsOfProgram(
  sourceCode: SourceCode,
  root: Node,
): ReadonlyMap<string, EffectBinding> {
  return isProgramNode(root) ? collectBindingsWithGlobals(sourceCode, root) : new Map();
}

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
