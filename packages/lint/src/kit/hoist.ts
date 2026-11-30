import type { Node, Scope } from '@oxlint/plugins';
import { asNode, asRecord, parentOf } from './ast.ts';
import type { NodeRecord } from './ast.ts';

/** Where a declaration can be inserted: before this statement. */
export interface HoistTarget {
  readonly statement: Node;
  readonly position: 'before';
}

/** Parents whose list children are statements that a declaration can be inserted next to. */
const STATEMENT_LISTS: ReadonlySet<string> = new Set([
  'BlockStatement',
  'Program',
  'SwitchCase',
  'StaticBlock',
  'TSModuleBlock',
]);

/** Parents whose child expressions run on every iteration or only conditionally, so code cannot be moved before them. */
const NO_SPLIT_PARENTS: ReadonlySet<string> = new Set([
  'ConditionalExpression',
  'LogicalExpression',
  'WhileStatement',
  'DoWhileStatement',
  'PropertyDefinition',
  'AccessorProperty',
]);

function isStatement(type: string): boolean {
  return type.endsWith('Statement') || type.endsWith('Declaration');
}

function isFunction(type: string): boolean {
  return (
    type === 'FunctionDeclaration' ||
    type === 'FunctionExpression' ||
    type === 'ArrowFunctionExpression'
  );
}

/** Nearest statement in a block or program that a declaration can be inserted before; undefined inside expressions that cannot be split (conditional or logical operands, unbraced branches, arrow expression bodies, class field initialisers). */
export function hoistableStatement(node: Node): HoistTarget | undefined {
  let child: NodeRecord = asRecord(node);
  let parent = parentOf(child);
  while (parent !== undefined) {
    const parentType = String(parent['type']);
    const childType = String(child['type']);
    if (isStatement(childType) && STATEMENT_LISTS.has(parentType)) {
      return { statement: asNode(child), position: 'before' };
    }
    if (NO_SPLIT_PARENTS.has(parentType)) return undefined;
    if (parentType === 'ForStatement' && parent['init'] !== child) return undefined;
    if (isFunction(parentType) && parent['body'] === child && !isStatement(childType)) {
      return undefined;
    }
    if (isFunction(parentType) && parent['body'] !== child) return undefined;
    if (isStatement(childType) && isStatement(parentType) && !STATEMENT_LISTS.has(parentType)) {
      if (parentType !== 'ExportNamedDeclaration' && parentType !== 'ExportDefaultDeclaration') {
        if (parent['test'] !== child && parent['discriminant'] !== child) return undefined;
      }
    }
    child = parent;
    parent = parentOf(child);
  }
  return undefined;
}

/** Collision-free identifier built from `base` (`r`, `r1`, `r2` ...) that no binding visible from `scope` uses. */
export function freshName(scope: Scope, base: string): string {
  const taken = new Set<string>();
  for (let current: Scope | null = scope; current !== null; current = current.upper) {
    for (const variable of current.variables) taken.add(variable.name);
  }
  if (!taken.has(base)) return base;
  for (let counter = 1; ; counter += 1) {
    const candidate = `${base}${String(counter)}`;
    if (!taken.has(candidate)) return candidate;
  }
}
