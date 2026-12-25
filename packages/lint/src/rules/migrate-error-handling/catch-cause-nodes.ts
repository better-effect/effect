import {
  asNode,
  childNodes,
  entityPath,
  identifierName,
  isRecord,
  pushChildNodes,
} from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { isFunctionNode } from '../../kit/core-ops.ts';
import { resolveEffectMember } from '../../kit/effect-bindings.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';

export type Bindings = ReadonlyMap<string, EffectBinding>;

export interface Edit {
  readonly range: readonly [number, number];
  readonly text: string;
}

export function queryOf(node: NodeRecord): string | undefined {
  if (node['type'] === 'CallExpression') {
    const path = entityPath(node['callee']);
    return path === undefined ? undefined : `ReturnType<typeof ${path}>`;
  }
  const path = entityPath(node);
  return path === undefined ? undefined : `typeof ${path}`;
}

export function returnQueryOf(node: NodeRecord): string | undefined {
  const path = entityPath(node);
  return path === undefined ? undefined : `ReturnType<typeof ${path}>`;
}

export function memberOf(call: unknown, bindings: Bindings): string | undefined {
  if (!isRecord(call) || call['type'] !== 'CallExpression' || !isRecord(call['callee'])) {
    return undefined;
  }
  const callee = call['callee'];
  if (callee['type'] !== 'MemberExpression' && callee['type'] !== 'Identifier') return undefined;
  const used = resolveEffectMember(asNode(callee), bindings);
  return used === undefined ? undefined : `${used.module}.${used.member}`;
}

export function ownNodes(root: NodeRecord): readonly NodeRecord[] {
  const out: NodeRecord[] = [];
  const stack = [...childNodes(root)];
  while (stack.length > 0) {
    const current = stack.pop();
    if (current === undefined) break;
    out.push(current);
    if (!isFunctionNode(current)) pushChildNodes(stack, current);
  }
  return out;
}

export function allIdentifierNames(root: NodeRecord, into: Set<string>): void {
  const stack: NodeRecord[] = [root];
  while (stack.length > 0) {
    const current = stack.pop();
    if (current === undefined) break;
    const name = identifierName(current);
    if (name !== undefined) into.add(name);
    pushChildNodes(stack, current);
  }
}
