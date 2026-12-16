import { entityPath } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';

export function lookupKeyType(lookup: NodeRecord, param: string): string | undefined {
  const path = entityPath(lookup);
  return path === undefined || path.split('.')[0] === param
    ? undefined
    : `Parameters<typeof ${path}>[0]`;
}
