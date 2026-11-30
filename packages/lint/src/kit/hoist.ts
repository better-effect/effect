import type { Node, Scope } from '@oxlint/plugins';

/** Where a declaration can be inserted: before this statement. */
export interface HoistTarget {
  readonly statement: Node;
  readonly position: 'before';
}

/** Nearest statement in a block or program that a declaration can be inserted before; undefined inside expressions that cannot be split (conditional or logical operands, unbraced branches, arrow expression bodies, class field initialisers). */
export function hoistableStatement(node: Node): HoistTarget | undefined {
  throw new Error(`not implemented: hoistableStatement(${String(node.range[0])})`);
}

/** Collision-free identifier built from `base` (`r`, `r1`, `r2` ...) that no binding visible from `scope` uses. */
export function freshName(scope: Scope, base: string): string {
  throw new Error(`not implemented: freshName(${scope.type}, ${base})`);
}
