import type { Context, Variable } from '@oxlint/plugins';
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
  readonly initializer?: true;
}

interface Guard {
  readonly result: NodeRecord;
  readonly filter: KindFilter | undefined;
  readonly body: readonly NodeRecord[];
}

const EVERY_KIND: KindFilter = Object.freeze({ literals: Object.freeze([]), keeps: false });

const BOUNDARY_TYPES: ReadonlySet<string> = new Set([
  'DoWhileStatement',
  'AccessorProperty',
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

const INITIALIZER_TYPES: ReadonlySet<string> = new Set(['AccessorProperty', 'PropertyDefinition']);

const EQUALITY_OPERATORS: ReadonlySet<string> = new Set(['===', '!==']);

const BRANCH_TYPES: ReadonlySet<string> = new Set(['ConditionalExpression', 'IfStatement']);

const BREAK_BOUNDARIES: ReadonlySet<string> = new Set([
  'DoWhileStatement',
  'ForInStatement',
  'ForOfStatement',
  'ForStatement',
  'SwitchStatement',
  'WhileStatement',
]);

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

export function kindObjectOf(node: unknown): NodeRecord | undefined {
  return isRecord(node) && isKindRead(node) ? chainOf(node['object']) : undefined;
}

export function isExitStatement(node: NodeRecord | undefined): boolean {
  return node !== undefined && EXIT_TYPES.has(String(node['type']));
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

export function canFallThrough(clause: NodeRecord | undefined): boolean {
  const last = statementsOf(clause).at(-1);
  return last === undefined || !EXIT_TYPES.has(String(last['type']));
}

export function hasSwitchBreak(clause: NodeRecord | undefined): boolean {
  return statementsOf(clause).some(containsSwitchBreak);
}

function containsSwitchBreak(node: NodeRecord): boolean {
  if (node['type'] === 'BreakStatement') return true;
  if (isFunctionNode(node) || BREAK_BOUNDARIES.has(String(node['type']))) return false;
  return childNodes(node).some(containsSwitchBreak);
}

export function groupOf(cases: readonly NodeRecord[], clause: NodeRecord): readonly NodeRecord[] {
  const at = cases.indexOf(clause);
  let first = at;
  while (first > 0 && statementsOf(cases[first - 1]).length === 0) first -= 1;
  return cases.slice(first, at + 1);
}

function groupFilter(cases: readonly NodeRecord[], clause: NodeRecord): KindFilter | undefined {
  const group = groupOf(cases, clause);
  const first = group[0];
  const before = first === undefined ? undefined : cases[cases.indexOf(first) - 1];
  if (before !== undefined && (canFallThrough(before) || hasSwitchBreak(before))) return undefined;
  const literals = group.flatMap((member) => {
    const literal = stringTextOf(member['test']);
    return literal === undefined || literal === 'ok' ? [] : [literal];
  });
  return literals.length === group.length ? { literals, keeps: true } : undefined;
}

function caseGuard(clause: NodeRecord, child: NodeRecord): Guard | undefined {
  const statement = parentOf(clause);
  const result = kindObjectOf(statement?.['discriminant']);
  const statements = statementsOf(clause);
  if (result === undefined || !statements.includes(child)) return undefined;
  const cases = nodesOf(statement?.['cases']);
  const earlierTests = nodesOf(cases.slice(0, cases.indexOf(clause)).map((one) => one['test']));
  const body = [...earlierTests, ...statements];
  return { result, filter: groupFilter(cases, clause), body };
}

function guardAt(parent: NodeRecord, child: NodeRecord): Guard | undefined {
  if (parent['type'] === 'SwitchCase') return caseGuard(parent, child);
  const branches = parent['type'] === 'IfStatement' || parent['type'] === 'ConditionalExpression';
  return branches ? branchGuard(parent, child) : undefined;
}

function visibleRootOf(
  context: Context,
  result: NodeRecord,
  call: NodeRecord,
): Variable | undefined {
  const variable = rootVariableOf(context, result);
  if (variable === undefined) return undefined;
  return visibleVariable(scopeOf(context, call), variable.name) === variable ? variable : undefined;
}

function canDiffer(context: Context, guard: Guard, call: NodeRecord): boolean {
  const variable = visibleRootOf(context, guard.result, call);
  if (variable === undefined) return true;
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
  if (guarded === undefined) return undefined;
  const path = entityPath(guarded.result);
  const variable = rootVariableOf(context, guarded.result);
  const isSame = reads.some((read) => {
    const object = read['object'];
    if (!isRecord(object) || entityPath(object) !== path) return false;
    return rootVariableOf(context, object) === variable;
  });
  return isSame ? guarded : undefined;
}

function isSettled(context: Context, call: NodeRecord, result: NodeRecord): boolean {
  const variable = visibleRootOf(context, result, call);
  if (variable === undefined) return false;
  return !touchesBefore(context, nodesOf(call['arguments']), variable, rangeOf(result)[0]);
}

function isInInitializer(read: NodeRecord, call: NodeRecord): boolean {
  let current = read;
  let parent = parentOf(current);
  while (current !== call && parent !== undefined) {
    if (INITIALIZER_TYPES.has(String(parent['type'])) && parent['value'] === current) return true;
    current = parent;
    parent = parentOf(current);
  }
  return false;
}

export function guardedResultOf(context: Context, call: NodeRecord): GuardedResult | undefined {
  const reads = nodesOf(call['arguments'])
    .flatMap(kindReadsIn)
    .toSorted((left, right) => rangeOf(left)[0] - rangeOf(right)[0]);
  if (reads.length === 0) return fromGuard(context, call);
  const settled = reads.flatMap((read) => {
    const result = kindObjectOf(read);
    return result !== undefined && isSettled(context, call, result) ? [{ read, result }] : [];
  })[0];
  if (settled === undefined) return fromGuardOf(context, call, reads);
  if (!isInInitializer(settled.read, call)) return { result: settled.result, filter: EVERY_KIND };
  const guarded = fromGuardOf(context, call, [settled.read]);
  return guarded ?? { result: settled.result, filter: EVERY_KIND, initializer: true };
}
