import { entityPath, identifierName, isRecord, nodesOf, stringTextOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { childOf, listOf } from '../../kit/node-guards.ts';

export const PAYLOADS: ReadonlyMap<string, string> = new Map([
  ['failure', 'error'],
  ['defect', 'defect'],
  ['aborted', 'reason'],
]);

export interface CauseRead {
  readonly result: string;
  readonly kinds: readonly string[];
  readonly wrapper: string;
  readonly statement: boolean;
}

interface Arm {
  readonly kind: string;
  readonly wrapper: string;
}

function pathOf(node: unknown): string | undefined {
  if (!isRecord(node) || node['optional'] === true) return undefined;
  return entityPath(node);
}

function subjectOf(member: unknown): string | undefined {
  if (!isRecord(member) || member['type'] !== 'MemberExpression') return undefined;
  if (member['computed'] === true || member['optional'] === true) return undefined;
  return identifierName(member['property']) === 'kind' ? pathOf(member['object']) : undefined;
}

function payload(node: unknown, result: string, wrapper: string): Arm | undefined {
  if (!isRecord(node) || node['type'] !== 'MemberExpression') return undefined;
  if (node['computed'] === true || node['optional'] === true) return undefined;
  if (pathOf(node['object']) !== result) return undefined;
  const property = identifierName(node['property']);
  for (const [kind, name] of PAYLOADS) {
    if (name === property) return { kind, wrapper };
  }
  return undefined;
}

function hasTypeArguments(call: NodeRecord): boolean {
  return isRecord(call['typeArguments']) || isRecord(call['typeParameters']);
}

function armOf(node: unknown, result: string): Arm | undefined {
  if (!isRecord(node) || node['type'] !== 'CallExpression') return payload(node, result, '');
  if (node['optional'] === true || hasTypeArguments(node)) return undefined;
  const args = listOf(node['arguments']);
  const wrapper = pathOf(node['callee']);
  if (args.length !== 1 || wrapper === undefined) return undefined;
  return payload(args[0], result, wrapper);
}

function combine(result: string, arms: readonly Arm[], statement: boolean): CauseRead | undefined {
  const wrapper = arms[0]?.wrapper;
  if (wrapper === undefined || arms.length < 2) return undefined;
  if (arms.some((arm) => arm.wrapper !== wrapper)) return undefined;
  const kinds = arms.map((arm) => arm.kind);
  return new Set(kinds).size === kinds.length ? { result, kinds, wrapper, statement } : undefined;
}

function testedArm(node: NodeRecord, result: string): Arm | undefined {
  const test = childOf(node, 'test');
  if (test?.['operator'] !== '===' || subjectOf(test['left']) !== result) return undefined;
  const arm = armOf(node['consequent'], result);
  return arm?.kind === stringTextOf(test['right']) ? arm : undefined;
}

export function ternaryRead(node: NodeRecord): CauseRead | undefined {
  const result = subjectOf(childOf(node, 'test')?.['left']);
  if (result === undefined) return undefined;
  const arms: Arm[] = [];
  let current: NodeRecord | undefined = node;
  while (current?.['type'] === 'ConditionalExpression') {
    const arm = testedArm(current, result);
    if (arm === undefined) return undefined;
    arms.push(arm);
    if (arms.length >= PAYLOADS.size) return undefined;
    current = childOf(current, 'alternate');
  }
  const last = armOf(current, result);
  return last === undefined ? undefined : combine(result, [...arms, last], false);
}

function returned(clause: NodeRecord): NodeRecord | undefined {
  const body = nodesOf(clause['consequent']);
  if (body.length !== 1) return undefined;
  const first = body[0];
  const content = first?.['type'] === 'BlockStatement' ? nodesOf(first['body']) : body;
  const only = content[0];
  if (content.length !== 1 || only?.['type'] !== 'ReturnStatement') return undefined;
  return childOf(only, 'argument');
}

function isDefault(value: NodeRecord, result: string): boolean {
  return (
    value['type'] === 'TSSatisfiesExpression' &&
    childOf(value, 'typeAnnotation')?.['type'] === 'TSNeverKeyword' &&
    pathOf(value['expression']) === result
  );
}

export function switchRead(node: NodeRecord): CauseRead | undefined {
  const result = subjectOf(node['discriminant']);
  if (result === undefined) return undefined;
  const arms: Arm[] = [];
  let fallback = false;
  for (const clause of nodesOf(node['cases'])) {
    const value = returned(clause);
    if (value === undefined) return undefined;
    if (isRecord(clause['test'])) {
      const arm = armOf(value, result);
      if (arm === undefined || arm.kind !== stringTextOf(clause['test'])) return undefined;
      arms.push(arm);
    } else {
      if (fallback || !isDefault(value, result)) return undefined;
      fallback = true;
    }
  }
  return fallback ? combine(result, arms, true) : undefined;
}
