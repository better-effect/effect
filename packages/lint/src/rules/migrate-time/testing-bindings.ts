import type { ESTree } from '@oxlint/plugins';
import { isRecord } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';

/** Import source that holds the test modules of Effect 4 (`TestClock`, ...) as named exports. */
export const TESTING_SOURCE = 'effect/testing';

/** True for `import ... from 'effect/testing'`. */
function isTestingImport(statement: NodeRecord): boolean {
  const source = statement['source'];
  return (
    statement['type'] === 'ImportDeclaration' &&
    isRecord(source) &&
    source['value'] === TESTING_SOURCE
  );
}

/** The binding of one named import specifier of `effect/testing`; undefined for any other specifier shape. */
function testingBinding(specifier: NodeRecord): EffectBinding | undefined {
  const local = specifier['local'];
  const imported = specifier['imported'];
  if (specifier['type'] !== 'ImportSpecifier' || !isRecord(local) || !isRecord(imported)) {
    return undefined;
  }
  const name = imported['name'] ?? imported['value'];
  if (typeof name !== 'string' || typeof local['name'] !== 'string') return undefined;
  return { local: local['name'], module: name, source: 'effect', shape: 'named' };
}

/**
 * Bindings with the named imports of `effect/testing` resolved to the module they export (`import { TestClock } from
 * 'effect/testing'` is the `TestClock` module, like the same name imported from `effect`).
 */
export function withTestingBindings(
  bindings: ReadonlyMap<string, EffectBinding>,
  program: ESTree.Program,
): ReadonlyMap<string, EffectBinding> {
  const out = new Map(bindings);
  for (const statement of program.body as unknown as readonly NodeRecord[]) {
    if (!isTestingImport(statement)) continue;
    for (const specifier of statement['specifiers'] as readonly NodeRecord[]) {
      const binding = testingBinding(specifier);
      if (binding !== undefined) out.set(binding.local, binding);
    }
  }
  return out;
}
