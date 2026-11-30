import type { Node } from '@oxlint/plugins';
import { asRecord, isRecord } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';

const BETTER_EFFECT_SCOPE = '@better-effect/';

/** Local import name to the module specifier it comes from (every specifier style). */
export function importSources(program: Node): ReadonlyMap<string, string> {
  const found = new Map<string, string>();
  const body = asRecord(program)['body'];
  if (!Array.isArray(body)) return found;
  for (const statement of body as readonly unknown[]) {
    if (!isRecord(statement) || statement['type'] !== 'ImportDeclaration') continue;
    const source = statement['source'];
    if (!isRecord(source) || typeof source['value'] !== 'string') continue;
    if (!Array.isArray(statement['specifiers'])) continue;
    for (const specifier of statement['specifiers'] as readonly unknown[]) {
      if (!isRecord(specifier)) continue;
      const local = specifier['local'];
      if (isRecord(local) && typeof local['name'] === 'string')
        found.set(local['name'], source['value']);
    }
  }
  return found;
}

function rootName(node: unknown): string | undefined {
  let current: unknown = node;
  while (isRecord(current) && current['type'] === 'MemberExpression') current = current['object'];
  return isRecord(current) && current['type'] === 'Identifier'
    ? String(current['name'])
    : undefined;
}

/**
 * True when a module-level initialiser builds a singleton: `new X(...)` of a declared or imported class
 * (`isDeclared` tells a resolved name from an unresolved global), or a call of an import that is not
 * from a better-effect package, directly or through a member of an imported binding.
 */
export function isSingletonInit(
  init: unknown,
  imports: ReadonlyMap<string, string>,
  isDeclared: (name: string) => boolean,
): boolean {
  if (!isRecord(init)) return false;
  if (init['type'] === 'NewExpression') {
    const callee = init['callee'];
    return (
      isRecord(callee) && callee['type'] === 'Identifier' && isDeclared(String(callee['name']))
    );
  }
  if (init['type'] !== 'CallExpression') return false;
  const root = rootName((init as NodeRecord)['callee']);
  const source = root === undefined ? undefined : imports.get(root);
  return source !== undefined && !source.startsWith(BETTER_EFFECT_SCOPE);
}
