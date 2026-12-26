import type { Context } from '@oxlint/plugins';
import {
  childNodes,
  descendantsInOrder,
  entityPath,
  identifierName,
  isMemberPropertyName,
  isPlainPropertyKey,
  isRecord,
  nodesOf,
  parentOf,
  rangeOf,
  rootIdentifier,
  stringTextOf,
} from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { isFunctionNode } from '../../kit/core-ops.ts';
import { scopeOf } from '../../kit/imports.ts';
import { visibleVariable } from '../../kit/node-guards.ts';

export interface KindFilter {
  readonly literals: readonly string[];
  readonly keeps: boolean;
}

export interface GuardedResult {
  readonly result: NodeRecord;
  readonly filter: KindFilter;
}

interface Guard {
  readonly result: NodeRecord;
  readonly filter: KindFilter | undefined;
  readonly body: readonly NodeRecord[];
}

const EVERY_KIND: KindFilter = Object.freeze({ literals: Object.freeze([]), keeps: false });

const BOUNDARY_TYPES: ReadonlySet<string> = new Set([
  'DoWhileStatement',
  'ForInStatement',
  'ForOfStatement',
  'ForStatement',
  'PropertyDefinition',
  'StaticBlock',
  'WhileStatement',
]);

const EXIT_TYPES: ReadonlySet<string> = new Set([
  'BreakStatement',
  'ContinueStatement',
  'ReturnStatement',
  'ThrowStatement',
]);

const EQUALITY_OPERATORS: ReadonlySet<string> = new Set(['===', '!==']);

function isKindRead(node: NodeRecord): boolean {
  return (
    node['type'] === 'MemberExpression' &&
    node['computed'] !== true &&
    identifierName(node['property']) === 'kind'
  );
}

function chainOf(node: unknown): NodeRecord | undefined {
  return isRecord(node) && entityPath(node) !== undefined ? node : undefined;
}

function kindObjectOf(node: unknown): NodeRecord | undefined {
  return isRecord(node) && isKindRead(node) ? chainOf(node['object']) : undefined;
}

function kindReadsIn(node: NodeRecord): readonly NodeRecord[] {
  if (isFunctionNode(node)) return [];
  const own = isKindRead(node) ? [node] : [];
  return [...own, ...childNodes(node).flatMap(kindReadsIn)];
}

function branchGuard(parent: NodeRecord, child: NodeRecord): Guard | undefined {
  const test = parent['test'];
  if (child !== parent['consequent'] && child !== parent['alternate']) return undefined;
  if (!isRecord(test) || !EQUALITY_OPERATORS.has(String(test['operator']))) return undefined;
  const result = kindObjectOf(test['left']);
  const literal = stringTextOf(test['right']);
  if (result === undefined || literal === undefined) return undefined;
  const keeps = (test['operator'] === '===') === (child === parent['consequent']);
  return { result, filter: { literals: [literal], keeps }, body: [child] };
}

function statementsOf(clause: NodeRecord | undefined): readonly NodeRecord[] {
  return nodesOf(clause?.['consequent']);
}

function canFallThrough(clause: NodeRecord | undefined): boolean {
  const last = statementsOf(clause).at(-1);
  return last !== undefined && !EXIT_TYPES.has(String(last['type']));
}

function groupFilter(cases: readonly NodeRecord[], clause: NodeRecord): KindFilter | undefined {
  const at = cases.indexOf(clause);
  let first = at;
  while (first > 0 && statementsOf(cases[first - 1]).length === 0) first -= 1;
  if (canFallThrough(cases[first - 1])) return undefined;
  const group = cases.slice(first, at + 1);
  const literals = group.flatMap((member) => {
    const literal = stringTextOf(member['test']);
    return literal === undefined || literal === 'ok' ? [] : [literal];
  });
  return literals.length === group.length ? { literals, keeps: true } : undefined;
}

function caseGuard(clause: NodeRecord, child: NodeRecord): Guard | undefined {
  const statement = parentOf(clause);
  const result = kindObjectOf(statement?.['discriminant']);
  const body = statementsOf(clause);
  if (result === undefined || !body.includes(child)) return undefined;
  return { result, filter: groupFilter(nodesOf(statement?.['cases']), clause), body };
}

function guardAt(parent: NodeRecord, child: NodeRecord): Guard | undefined {
  if (parent['type'] === 'SwitchCase') return caseGuard(parent, child);
  const branches = parent['type'] === 'IfStatement' || parent['type'] === 'ConditionalExpression';
  return branches ? branchGuard(parent, child) : undefined;
}

function isBindingUse(node: NodeRecord): boolean {
  const parent = parentOf(node);
  if (isMemberPropertyName(node, parent)) return false;
  return parent?.['shorthand'] === true || !isPlainPropertyKey(node, parent);
}

function namesRoot(context: Context, guard: Guard, call: NodeRecord): boolean {
  const root = rootIdentifier(guard.result);
  const name = identifierName(root);
  if (root === undefined || name === undefined) return true;
  const variable = visibleVariable(scopeOf(context, root), name);
  const [callStart] = rangeOf(call);
  return guard.body
    .flatMap((node) => [node, ...descendantsInOrder(node)])
    .some(
      (node) =>
        identifierName(node) === name &&
        rangeOf(node)[0] < callStart &&
        isBindingUse(node) &&
        visibleVariable(scopeOf(context, node), name) === variable,
    );
}

function judged(context: Context, guard: Guard, call: NodeRecord): GuardedResult | undefined {
  const { result, filter } = guard;
  if (filter === undefined || namesRoot(context, guard, call)) return undefined;
  return { result, filter };
}

function isBoundary(node: NodeRecord): boolean {
  return isFunctionNode(node) || BOUNDARY_TYPES.has(String(node['type']));
}

function fromGuard(context: Context, call: NodeRecord): GuardedResult | undefined {
  let current = call;
  let parent = parentOf(current);
  while (parent !== undefined && !isBoundary(parent)) {
    const guard = guardAt(parent, current);
    if (guard !== undefined) return judged(context, guard, call);
    current = parent;
    parent = parentOf(current);
  }
  return undefined;
}

export function guardedResultOf(context: Context, call: NodeRecord): GuardedResult | undefined {
  const reads = nodesOf(call['arguments']).flatMap(kindReadsIn);
  const [first] = reads.toSorted((left, right) => rangeOf(left)[0] - rangeOf(right)[0]);
  if (first === undefined) return fromGuard(context, call);
  const result = chainOf(first['object']);
  return result === undefined ? undefined : { result, filter: EVERY_KIND };
}
