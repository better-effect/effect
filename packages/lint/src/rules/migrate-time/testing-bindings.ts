import type { ESTree } from '@oxlint/plugins';
import { isRecord } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';

/** Import source that holds the test modules of Effect 4 (`TestClock`, ...) as named exports. */
export const TESTING_SOURCE = 'effect/testing';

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
    const source = statement['source'];
    if (
      statement['type'] !== 'ImportDeclaration' ||
      !isRecord(source) ||
      source['value'] !== TESTING_SOURCE
    ) {
      continue;
    }
    for (const specifier of statement['specifiers'] as readonly NodeRecord[]) {
      const local = specifier['local'];
      const imported = specifier['imported'];
      if (specifier['type'] !== 'ImportSpecifier' || !isRecord(local) || !isRecord(imported)) {
        continue;
      }
      const name = imported['name'] ?? imported['value'];
      if (typeof name === 'string' && typeof local['name'] === 'string') {
        out.set(local['name'], {
          local: local['name'],
          module: name,
          source: 'effect',
          shape: 'named',
        });
      }
    }
  }
  return out;
}
