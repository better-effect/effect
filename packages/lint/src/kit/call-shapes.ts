import { asNode, isRecord } from './ast.ts';
import type { NodeRecord } from './ast.ts';
import { resolveEffectMember } from './effect-bindings.ts';
import type { EffectBinding, EffectMember } from './effect-bindings.ts';

/** A `const <name> = <callee>(...)` declarator: the bound name and the callee. */
export interface CalledDeclarator {
  readonly name: string;
  readonly callee: NodeRecord;
}

/** The bound name and callee of a declarator that binds a plain identifier to a call, or undefined for any other node. */
export function calledDeclarator(node: NodeRecord): CalledDeclarator | undefined {
  if (node['type'] !== 'VariableDeclarator') return undefined;
  const init = node['init'];
  const id = node['id'];
  if (!isRecord(init) || init['type'] !== 'CallExpression') return undefined;
  if (!isRecord(id) || id['type'] !== 'Identifier') return undefined;
  const callee = init['callee'];
  return isRecord(callee) ? { name: String(id['name']), callee } : undefined;
}

/** The Effect module member `node` (a callee or an operand) resolves to, or undefined when it is not a node or does not resolve. */
export function effectMemberOf(
  node: unknown,
  bindings: ReadonlyMap<string, EffectBinding>,
): EffectMember | undefined {
  return isRecord(node) ? resolveEffectMember(asNode(node), bindings) : undefined;
}

/** The callee node of a call, or undefined for anything that is not a call. */
export function calleeOfCall(node: unknown): NodeRecord | undefined {
  if (!isRecord(node) || node['type'] !== 'CallExpression') return undefined;
  const callee = node['callee'];
  return isRecord(callee) ? callee : undefined;
}

/** The argument of a call that passes exactly one, or undefined. */
export function soleArgument(call: NodeRecord): NodeRecord | undefined {
  const args = call['arguments'];
  if (!Array.isArray(args) || args.length !== 1) return undefined;
  const first: unknown = args[0];
  return isRecord(first) ? first : undefined;
}

/** The name of the member of the `Effect` module that `node` calls, or undefined for any other node. */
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

/** True when `used` is the member `member` of the `effect` module `module`. */
export function isMember(used: EffectMember | undefined, module: string, member: string): boolean {
  return used?.module === module && used.member === member;
}

/** A call whose result a statement throws away: the statement's expression and the call in it. */
export interface DroppedCall {
  readonly expression: NodeRecord;
  readonly call: NodeRecord;
}

/** The call an expression statement drops, looking through `void`, or undefined when it drops none. */
export function droppedCallOf(statement: NodeRecord): DroppedCall | undefined {
  const expression = statement['expression'];
  if (!isRecord(expression)) return undefined;
  const voided = expression['type'] === 'UnaryExpression' && expression['operator'] === 'void';
  const call = voided ? expression['argument'] : expression;
  return isRecord(call) && call['type'] === 'CallExpression' ? { expression, call } : undefined;
}
