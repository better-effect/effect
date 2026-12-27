import type { Context } from '@oxlint/plugins';
import {
  childNodes,
  descendantsInOrder,
  entityPath,
  identifierName,
  isRecord,
  nodesOf,
  parentOf,
  rangeOf,
  stringTextOf,
} from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { isFunctionNode } from '../../kit/core-ops.ts';
import { scopeOf } from '../../kit/imports.ts';
import { visibleVariable } from '../../kit/node-guards.ts';
import { rootVariableOf, touchesBefore } from './related-names.ts';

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

const BRANCH_TYPES: ReadonlySet<string> = new Set(['ConditionalExpression', 'IfStatement']);

function isKindRead(node: NodeRecord): boolean {
  return (
    node['type'] === 'MemberExpression' &&
    node['computed'] !== true &&
    identifierName(node['property']) === 'kind'
  );
}

function isPlainChain(node: NodeRecord): boolean {
  return [node, ...descendantsInOrder(node)].every((part) => part['optional'] !== true);
}

function chainOf(node: unknown): NodeRecord | undefined {
  return isRecord(node) && entityPath(node) !== undefined && isPlainChain(node) ? node : undefined;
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

function groupOf(cases: readonly NodeRecord[], clause: NodeRecord): readonly NodeRecord[] {
  const at = cases.indexOf(clause);
  let first = at;
  while (first > 0 && statementsOf(cases[first - 1]).length === 0) first -= 1;
  return cases.slice(first, at + 1);
}

function groupFilter(cases: readonly NodeRecord[], clause: NodeRecord): KindFilter | undefined {
  const group = groupOf(cases, clause);
  if (canFallThrough(cases[cases.indexOf(clause) - group.length])) return undefined;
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

function canDiffer(context: Context, guard: Guard, call: NodeRecord): boolean {
  const variable = rootVariableOf(context, guard.result);
  if (variable === undefined) return true;
  if (visibleVariable(scopeOf(context, call), variable.name) !== variable) return true;
  return touchesBefore(context, guard.body, variable, rangeOf(call)[0]);
}

function judged(context: Context, guard: Guard, call: NodeRecord): GuardedResult | undefined {
  const { result, filter } = guard;
  if (filter === undefined || canDiffer(context, guard, call)) return undefined;
  return { result, filter };
}

function isBoundary(node: NodeRecord): boolean {
  return isFunctionNode(node) || BOUNDARY_TYPES.has(String(node['type']));
}

function isDefaultGroup(clause: NodeRecord, child: NodeRecord): boolean {
  if (!statementsOf(clause).includes(child)) return false;
  const cases = nodesOf(parentOf(clause)?.['cases']);
  return groupOf(cases, clause).some((member) => !isRecord(member['test']));
}

function holdsLogical(test: unknown): boolean {
  if (!isRecord(test)) return false;
  return [test, ...descendantsInOrder(test)].some((node) => node['type'] === 'LogicalExpression');
}

function isExcludedBranch(parent: NodeRecord, child: NodeRecord): boolean {
  if (parent['type'] === 'SwitchCase') return isDefaultGroup(parent, child);
  if (!BRANCH_TYPES.has(String(parent['type']))) return false;
  return child !== parent['test'] && holdsLogical(parent['test']);
}

function fromGuard(context: Context, call: NodeRecord): GuardedResult | undefined {
  let current = call;
  let parent = parentOf(current);
  while (parent !== undefined && !isBoundary(parent)) {
    if (isExcludedBranch(parent, current)) return undefined;
    const guard = guardAt(parent, current);
    if (guard !== undefined) return judged(context, guard, call);
    current = parent;
    parent = parentOf(current);
  }
  return undefined;
}

function fromGuardOf(
  context: Context,
  call: NodeRecord,
  reads: readonly NodeRecord[],
): GuardedResult | undefined {
  const guarded = fromGuard(context, call);
  const path = entityPath(guarded?.result);
  return reads.some((read) => entityPath(read['object']) === path) ? guarded : undefined;
}

function isSettled(context: Context, call: NodeRecord, result: NodeRecord): boolean {
  const variable = rootVariableOf(context, result);
  if (variable === undefined) return false;
  return !touchesBefore(context, nodesOf(call['arguments']), variable, rangeOf(result)[0]);
}

export function guardedResultOf(context: Context, call: NodeRecord): GuardedResult | undefined {
  const reads = nodesOf(call['arguments'])
    .flatMap(kindReadsIn)
    .toSorted((left, right) => rangeOf(left)[0] - rangeOf(right)[0]);
  if (reads.length === 0) return fromGuard(context, call);
  const settled = reads
    .flatMap((read) => {
      const result = kindObjectOf(read);
      return result === undefined ? [] : [result];
    })
    .find((result) => isSettled(context, call, result));
  return settled === undefined
    ? fromGuardOf(context, call, reads)
    : { result: settled, filter: EVERY_KIND };
}
