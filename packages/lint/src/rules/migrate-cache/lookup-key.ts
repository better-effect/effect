import { entityPath } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';

/**
 * The type of the key parameter of the arrow written for a lookup that is a function reference (T-1414): the first
 * parameter of the referenced function, named as `Parameters<typeof lookup>[0]`. The reference stands where the arrow
 * does, so every name it uses is in scope. Undefined (the caller falls back) when the reference is not a path a
 * `typeof` can name (`this.load`, `loads[i]`), or when its first name is the key parameter `param`, which the arrow
 * would shadow.
 */
export function lookupKeyType(lookup: NodeRecord, param: string): string | undefined {
  const path = entityPath(lookup);
  return path === undefined || path.split('.')[0] === param
    ? undefined
    : `Parameters<typeof ${path}>[0]`;
}
