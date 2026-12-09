import type { Node, Scope } from '@oxlint/plugins';
import { asNode, asRecord, parentOf } from './ast.ts';
import type { NodeRecord } from './ast.ts';

export interface HoistTarget {
  readonly statement: Node;
  readonly position: 'before';
}

const STATEMENT_LISTS: ReadonlySet<string> = new Set([
  'BlockStatement',
  'Program',
  'SwitchCase',
  'StaticBlock',
  'TSModuleBlock',
]);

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

function isFunctionType(type: string): boolean {
  return (
    type === 'FunctionDeclaration' ||
    type === 'FunctionExpression' ||
    type === 'ArrowFunctionExpression'
  );
}

function blocksHoist(parent: NodeRecord, child: NodeRecord): boolean {
  const parentType = String(parent['type']);
  const childType = String(child['type']);
  if (NO_SPLIT_PARENTS.has(parentType)) return true;
  if (parentType === 'ForStatement' && parent['init'] !== child) return true;
  if (isFunctionType(parentType)) return parent['body'] !== child || !isStatement(childType);
  return isUnbracedBranch(parent, child);
}

function isUnbracedBranch(parent: NodeRecord, child: NodeRecord): boolean {
  const parentType = String(parent['type']);
  if (!isStatement(String(child['type'])) || !isStatement(parentType)) return false;
  if (STATEMENT_LISTS.has(parentType) || EXPORT_WRAPPERS.has(parentType)) return false;
  return parent['test'] !== child && parent['discriminant'] !== child;
}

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
