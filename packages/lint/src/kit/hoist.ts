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

const EXPORT_WRAPPERS: ReadonlySet<string> = new Set([
  'ExportNamedDeclaration',
  'ExportDefaultDeclaration',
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

/** True when `child` sits where a declaration cannot be inserted before it (checked after the statement-list case). */
function blocksHoist(parent: NodeRecord, child: NodeRecord): boolean {
  const parentType = String(parent['type']);
  const childType = String(child['type']);
  if (NO_SPLIT_PARENTS.has(parentType)) return true;
  if (parentType === 'ForStatement' && parent['init'] !== child) return true;
  if (isFunction(parentType)) return parent['body'] !== child || !isStatement(childType);
  return isUnbracedBranch(parent, child);
}

/** A statement under a statement that is neither a list nor an export wrapper, and not that statement's `test` / `discriminant`. */
function isUnbracedBranch(parent: NodeRecord, child: NodeRecord): boolean {
  const parentType = String(parent['type']);
  if (!isStatement(String(child['type'])) || !isStatement(parentType)) return false;
  if (STATEMENT_LISTS.has(parentType) || EXPORT_WRAPPERS.has(parentType)) return false;
  return parent['test'] !== child && parent['discriminant'] !== child;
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
    if (blocksHoist(parent, child)) return undefined;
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
