import { asNode, isRecord } from './ast.ts';
import type { NodeRecord } from './ast.ts';
import { resolveEffectMember } from './effect-bindings.ts';
import type { EffectBinding, EffectMember } from './effect-bindings.ts';

export interface CalledDeclarator {
  readonly name: string;
  readonly callee: NodeRecord;
}

export function calledDeclarator(node: NodeRecord): CalledDeclarator | undefined {
  if (node['type'] !== 'VariableDeclarator') return undefined;
  const init = node['init'];
  const id = node['id'];
  if (!isRecord(init) || init['type'] !== 'CallExpression') return undefined;
  if (!isRecord(id) || id['type'] !== 'Identifier') return undefined;
  const callee = init['callee'];
  return isRecord(callee) ? { name: String(id['name']), callee } : undefined;
}

export function effectMemberOf(
  node: unknown,
  bindings: ReadonlyMap<string, EffectBinding>,
): EffectMember | undefined {
  return isRecord(node) ? resolveEffectMember(asNode(node), bindings) : undefined;
}

export function calleeOfCall(node: unknown): NodeRecord | undefined {
  if (!isRecord(node) || node['type'] !== 'CallExpression') return undefined;
  const callee = node['callee'];
  return isRecord(callee) ? callee : undefined;
}

export function soleArgument(call: NodeRecord): NodeRecord | undefined {
  const args = call['arguments'];
  if (!Array.isArray(args) || args.length !== 1) return undefined;
  const first: unknown = args[0];
  return isRecord(first) ? first : undefined;
}

export function calledEffectMember(
  node: unknown,
  bindings: ReadonlyMap<string, EffectBinding>,
): string | undefined {
  const callee = calleeOfCall(node);
  if (callee?.['type'] !== 'MemberExpression' && callee?.['type'] !== 'Identifier')
    return undefined;
  const used = effectMemberOf(callee, bindings);
  return used?.module === 'Effect' ? used.member : undefined;
}

export function isMember(used: EffectMember | undefined, module: string, member: string): boolean {
  return used?.module === module && used.member === member;
}

export interface DroppedCall {
  readonly expression: NodeRecord;
  readonly call: NodeRecord;
}

export function droppedCallOf(statement: NodeRecord): DroppedCall | undefined {
  const expression = statement['expression'];
  if (!isRecord(expression)) return undefined;
  const voided = expression['type'] === 'UnaryExpression' && expression['operator'] === 'void';
  const call = voided ? expression['argument'] : expression;
  return isRecord(call) && call['type'] === 'CallExpression' ? { expression, call } : undefined;
}
