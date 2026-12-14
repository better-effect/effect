import type { ESTree } from '@oxlint/plugins';
import { isRecord, nodesOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';

export const TESTING_SOURCE = 'effect/testing';

function isTestingImport(statement: NodeRecord): boolean {
  const source = statement['source'];
  return (
    statement['type'] === 'ImportDeclaration' &&
    isRecord(source) &&
    source['value'] === TESTING_SOURCE
  );
}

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

export function withTestingBindings(
  bindings: ReadonlyMap<string, EffectBinding>,
  program: ESTree.Program,
): ReadonlyMap<string, EffectBinding> {
  const out = new Map(bindings);
  for (const statement of nodesOf(program.body)) {
    if (!isTestingImport(statement)) continue;
    for (const specifier of nodesOf(statement['specifiers'])) {
      const binding = testingBinding(specifier);
      if (binding !== undefined) out.set(binding.local, binding);
    }
  }
  return out;
}
