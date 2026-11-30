import { isRecord } from '../../kit/ast.ts';

const BETTER_EFFECT_SCOPE = '@better-effect/';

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
  const root = rootName(init['callee']);
  const source = root === undefined ? undefined : imports.get(root);
  return source !== undefined && !source.startsWith(BETTER_EFFECT_SCOPE);
}
